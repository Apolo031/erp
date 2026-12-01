import { collection, doc, serverTimestamp, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { ref, uploadBytes, deleteObject } from 'firebase/storage';
import { db, storage } from '@/lib/firebase/client';

/**
 * Facturas de servicios públicos (energía, agua, gas...) por contrato.
 * Colección `facturasServicios`; el archivo original vive en Storage en
 * `servicios-publicos/{facturaId}/{archivo}`. Ambos solo para admin.
 *
 * Adaptado del módulo "Factura servicios públicos" del proyecto
 * zona-centro-inmobiliaria, con estos cambios: el contrato se cruza con los
 * contratos reales del ERP, todo va por país, y el archivo nunca se expone con
 * un enlace público (se abre por /api/servicios-publicos/archivo).
 */

export const COLECCION = 'facturasServicios';

// Servicio "adivinado" del nombre del archivo. Lo extraído por la IA trae su
// propio desglose con el tipo exacto de cada servicio.
export const SERVICIOS = ['Energía', 'Acueducto', 'Alcantarillado', 'Gas', 'Aseo', 'Internet/Telefonía', 'EPM', 'Agua y luz', 'Todas', 'Otro', 'Sin especificar'];

export const CATEGORIA_LABEL = {
  consumo: 'Consumo', cargo_fijo: 'Cargo fijo', contribucion: 'Contribución', subsidio: 'Subsidio',
  alumbrado_publico: 'Alumbrado público', aseo: 'Aseo', tasa_municipal: 'Tasa municipal', iva: 'IVA',
  intereses_mora: 'Intereses de mora', reconexion: 'Reconexión', saldo_anterior: 'Saldo anterior',
  financiacion: 'Financiación', ajuste: 'Ajuste', otro: 'Otro',
};

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** "2026-11" → "Noviembre 2026" */
export function periodoLabel(periodo) {
  if (!periodo) return '—';
  const [y, m] = periodo.split('-');
  return `${MESES[parseInt(m, 10) - 1]} ${y}`;
}

function sinTildes(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Clave de municipio para comparar sin depender de tildes ni mayúsculas: "Apartadó" → "APARTADO". */
export function normalizarMunicipio(s) {
  const t = sinTildes(s).trim().toUpperCase().replace(/\s+/g, ' ');
  return t || null;
}
export const municipioASlug = (key) => (key ? key.toLowerCase().replace(/\s+/g, '-') : '');
export const municipioDeSlug = (slug) => (slug ? decodeURIComponent(slug).replace(/-/g, ' ').toUpperCase().trim() : null);
export const tituloMunicipio = (key) => (key ? key.toLowerCase().split(' ').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ') : '');

/** Contratos del ERP indexados por número de contrato (el del Excel maestro). */
export function indexarContratos(contratos) {
  const map = new Map();
  contratos.forEach((c) => {
    if (c.numeroContratoOrigen === null || c.numeroContratoOrigen === undefined || c.numeroContratoOrigen === '') return;
    map.set(String(c.numeroContratoOrigen), {
      id: c.id,
      inmuebleId: c.inmuebleId || null,
      propietario: c.propietarios?.[0]?.nombre || '',
      arrendatario: c.arrendatarioNombre || '',
      direccion: c.direccion || c.inmuebleLabel || '',
      municipio: c.municipio || '',
    });
  });
  return map;
}

const SERVICIO_KEYWORDS = [
  [/ENER\w{0,2}GIA/, 'Energía'], // tolera errores de tipeo como "ENERFGIA"
  [/ACUEDUCT/, 'Acueducto'],
  [/ALCANTARILL/, 'Alcantarillado'],
  [/ALCANOS|EFIGAS|EFIGAZ|VANTI/, 'Gas'],
  [/\bGAS\b/, 'Gas'],
  [/\bASEO\b/, 'Aseo'],
  [/INTERNET|TELEFON|CLARO|MOVISTAR|\bTIGO\b|\bETB\b/, 'Internet/Telefonía'],
  [/\bEPM\b/, 'EPM'],
  [/AGUA\s*Y\s*LUZ/, 'Agua y luz'],
  [/\bTODAS\b/, 'Todas'],
];
const SUBUNIDAD_RE = /\b(BODEGA|APARTAMENTO|OFICINA|LOCAL)\s*0*(\d+)\b/;

/**
 * Primera adivinanza a partir del nombre del archivo ("CONTRATO 194 EPM.pdf",
 * "contrato 358 apartamento 1 energia.pdf"). Los nombres se escriben a mano y
 * traen errores ("CONTRANTO", "ACUEDUCTOI"), por eso se busca por coincidencia
 * parcial. La pantalla siempre deja revisar y corregir antes de guardar.
 */
export function parseNombreFactura(nombreArchivo) {
  const norm = sinTildes(String(nombreArchivo || '').replace(/\.[a-z0-9]+$/i, '')).toUpperCase();
  let servicio = 'Sin especificar';
  for (const [re, nombre] of SERVICIO_KEYWORDS) {
    if (re.test(norm)) { servicio = nombre; break; }
  }
  const sub = norm.match(SUBUNIDAD_RE);
  const subunidad = sub ? `${sub[1][0] + sub[1].slice(1).toLowerCase()} ${sub[2]}` : '';
  // El número va casi siempre tras "CONTRATO" (con variantes de tipeo); si
  // no, el primer número corto (1 a 3 cifras: los más largos suelen ser la
  // cuenta o el número de factura de la empresa, no el contrato).
  const tras = norm.match(/CON\w*TO\s*(\d{1,3})\b/) || norm.match(/CO\w{2,5}TO\s*(\d{1,3})\b/);
  const numero = tras ? tras[1] : norm.match(/\b(\d{1,3})\b/)?.[1];
  return { contrato: numero ? String(parseInt(numero, 10)) : '', servicio, subunidad };
}

export function esExtraible(archivo) {
  return archivo?.type === 'application/pdf' || archivo?.type?.startsWith('image/');
}

/** Sube el archivo a Storage y crea el registro de la factura (sin extraer todavía). */
export async function crearFactura({ file, contrato, info, servicio, subunidad, municipio, periodo, pais }) {
  const facturaRef = doc(collection(db, COLECCION));
  const limpio = file.name.replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, '_');
  const path = `servicios-publicos/${facturaRef.id}/${Date.now()}-${limpio}`;
  await uploadBytes(ref(storage, path), file, { contentType: file.type || 'application/pdf' });
  try {
    await setDoc(facturaRef, {
      pais,
      contrato,
      contratoId: info?.id || null,
      inmuebleId: info?.inmuebleId || null,
      municipio: municipio || info?.municipio || null,
      servicio,
      subunidad: subunidad || null,
      periodo,
      archivo: { name: file.name, path, type: file.type || 'application/pdf', size: file.size },
      extraido: false,
      creadoEn: serverTimestamp(),
      actualizadoEn: serverTimestamp(),
    });
  } catch (err) {
    await deleteObject(ref(storage, path)).catch(() => {});
    throw err;
  }
  return facturaRef.id;
}

export async function eliminarFactura(f) {
  if (f.archivo?.path) await deleteObject(ref(storage, f.archivo.path)).catch(() => {});
  await deleteDoc(doc(db, COLECCION, f.id));
}

export async function actualizarFactura(id, data) {
  await updateDoc(doc(db, COLECCION, id), { ...data, actualizadoEn: serverTimestamp() });
}

/** Pide al servidor que lea la factura con IA (el servidor guarda el resultado). */
export async function extraerFactura(id, getIdToken) {
  const token = await getIdToken();
  const res = await fetch('/api/servicios-publicos/extraer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ facturaId: id }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo leer la factura.');
  return data;
}

/** Abre el archivo original en una pestaña nueva (descargado con la sesión del admin). */
export async function abrirArchivo(id, getIdToken) {
  const ventana = window.open('', '_blank');
  try {
    const token = await getIdToken();
    const res = await fetch(`/api/servicios-publicos/archivo?id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo abrir el archivo.');
    const url = URL.createObjectURL(await res.blob());
    if (ventana) ventana.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    ventana?.close();
    throw err;
  }
}
