import { arrayUnion, collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { getNextSequence } from '@/lib/firebase/counters';
import { padCode } from '@/lib/format';
import { formatMoneda } from '@/lib/paises';
import { normalizeNombre, normalizeText, PAIS_SHEETS } from './importParser';
import { emptyPropietario } from '@/features/propietarios/service';
import { emptyArrendatario } from '@/features/arrendatarios/service';
import { emptyInmueble } from '@/features/inmuebles/service';

/**
 * Sincroniza el Excel maestro de contratos con Firestore.
 *
 * 1. planImport(): compara las filas del Excel con lo guardado y arma la vista
 *    previa (crear / actualizar / sin cambios / eliminar) y la lista de
 *    propietarios del Excel que no se pudieron empatar automáticamente.
 * 2. applyImport(): con las decisiones del usuario, escribe todo en lotes.
 *
 * Lo que se edita a mano en el ERP y no viene en el Excel (fotos, documentos,
 * fechas, comisión, coordenadas, datos de contacto) NUNCA se sobrescribe:
 * las escrituras son merge y solo tocan los campos que trae el Excel.
 */

const PREFIJO_POR_PAIS = Object.fromEntries(PAIS_SHEETS.map((p) => [p.pais, p.prefijo]));

/** Campos que se comparan para decidir si un contrato cambió. */
const CAMPOS_COMPARADOS = [
  ['arrendatarioNombre', 'Arrendatario'],
  ['direccion', 'Dirección'],
  ['municipio', 'Municipio'],
  ['canon100', 'Canon'],
  ['estado', 'Estado'],
  ['tipoInmueble', 'Tipo de inmueble'],
  ['metros', 'Metros²'],
  ['sociedad', 'Sociedad'],
  ['grupo', 'Grupo'],
  ['usoObservaciones', 'Uso'],
  ['aseguradora', 'Aseguradora'],
  ['valorAsegurado', 'Valor asegurado'],
  ['primaAntesIva', 'Prima'],
  ['incrementoTexto', 'Incremento'],
  ['incrementoMesNombre', 'Mes de incremento'],
];

function claveDeExistente(c) {
  if (c.claveImport) return c.claveImport;
  if (c.numeroContratoOrigen !== undefined && c.numeroContratoOrigen !== null && c.numeroContratoOrigen !== '') {
    const prefijo = PREFIJO_POR_PAIS[c.pais] || 'CO';
    return `${prefijo}-${Number(c.numeroContratoOrigen)}`;
  }
  return null;
}

function nombrePersona(p) {
  return `${p.nombres || ''} ${p.apellidos || ''}`.trim();
}

function firmaPropietarios(list = []) {
  return list.map((p) => `${normalizeNombre(p.nombre)}:${Number(p.porcentaje) || 0}`).join('|');
}

function cambios(existente, reg) {
  const out = [];
  CAMPOS_COMPARADOS.forEach(([key, label]) => {
    const a = existente[key];
    const b = reg[key];
    const iguales = typeof b === 'number' ? Number(a) === b : normalizeText(a) === normalizeText(b);
    if (!iguales) out.push(label);
  });
  if (firmaPropietarios(existente.propietarios) !== firmaPropietarios(reg.propietarios)) out.push('Propietarios');
  return out;
}

/** Índice nombre normalizado → propietario (incluye alias recordados de cargas anteriores). */
function indicePropietarios(propietarios) {
  const idx = new Map();
  propietarios.forEach((p) => {
    const keys = [normalizeNombre(nombrePersona(p)), ...(p.alias || [])];
    keys.filter(Boolean).forEach((k) => { if (!idx.has(k)) idx.set(k, p); });
  });
  return idx;
}

/**
 * Propietario existente que corresponde al nombre corto del Excel, para
 * sugerirlo en la vista previa. Es estricto a propósito: TODAS las palabras
 * del Excel deben estar en el nombre del ERP, y una inicial ("G.", "S.") debe
 * coincidir con el comienzo de una palabra. Así "Juan Gabriel Vasquez S." →
 * "JUAN GABRIEL VASQUEZ SOLORZANO", pero "Maria Teresa Vásquez G." NO se
 * confunde con "ELVIA MARIA VÁSQUEZ GUERRERO". Si hay más de un candidato, no
 * se sugiere ninguno.
 */
function sugerirPropietario(nombre, propietarios) {
  const tokens = normalizeNombre(nombre).split(' ').filter(Boolean);
  if (!tokens.some((t) => t.length > 1)) return null;
  const candidatos = propietarios.filter((p) => {
    const other = normalizeNombre(nombrePersona(p)).split(' ').filter(Boolean);
    return tokens.every((t) => (t.length === 1 ? other.some((o) => o.startsWith(t)) : other.includes(t)));
  });
  return candidatos.length === 1 ? candidatos[0] : null;
}

/**
 * @param registros   filas unificadas del parser
 * @param existentes  { contratos, propietarios, arrendatarios, inmuebles } (arrays con id)
 */
export function planImport(registros, existentes) {
  const { contratos, propietarios, arrendatarios, inmuebles } = existentes;

  const porClave = new Map();
  contratos.forEach((c) => {
    const k = claveDeExistente(c);
    if (k && !porClave.has(k)) porClave.set(k, c);
  });

  const crear = [];
  const actualizar = [];
  const sinCambios = [];
  const usados = new Set();

  registros.forEach((reg) => {
    const existente = porClave.get(reg.claveImport);
    if (!existente) {
      crear.push({ reg });
      return;
    }
    usados.add(existente.id);
    const diff = cambios(existente, reg);
    if (diff.length || !existente.claveImport) actualizar.push({ reg, existente, cambios: diff });
    else sinCambios.push({ reg, existente });
  });

  const eliminar = contratos
    .filter((c) => !usados.has(c.id))
    .map((c) => ({ existente: c, manual: !claveDeExistente(c) }));

  // Propietarios del Excel sin empatar.
  const idxProp = indicePropietarios(propietarios);
  const nombres = new Map();
  registros.forEach((r) => r.propietarios.forEach((p) => {
    const k = normalizeNombre(p.nombre);
    if (!nombres.has(k)) nombres.set(k, { clave: k, nombre: p.nombre, contratos: 0 });
    nombres.get(k).contratos += 1;
  }));
  const propietariosResueltos = {};
  const propietariosPendientes = [];
  nombres.forEach((info, k) => {
    const match = idxProp.get(k);
    if (match) propietariosResueltos[k] = match.id;
    else propietariosPendientes.push({ ...info, sugerido: sugerirPropietario(info.nombre, propietarios)?.id || null });
  });
  propietariosPendientes.sort((a, b) => b.contratos - a.contratos);

  return {
    crear,
    actualizar,
    sinCambios,
    eliminar,
    propietariosResueltos,
    propietariosPendientes,
    totales: {
      registros: registros.length,
      arrendatariosExistentes: arrendatarios.length,
      inmueblesExistentes: inmuebles.length,
    },
  };
}

/** Escribe en lotes de hasta 400 operaciones (límite de Firestore: 500). */
class BatchWriter {
  constructor(onProgress) {
    this.ops = [];
    this.onProgress = onProgress;
  }
  set(ref, data, merge = true) { this.ops.push((b) => b.set(ref, data, merge ? { merge: true } : undefined)); }
  update(ref, data) { this.ops.push((b) => b.update(ref, data)); }
  delete(ref) { this.ops.push((b) => b.delete(ref)); }
  async commit() {
    const total = this.ops.length;
    for (let i = 0; i < total; i += 400) {
      const batch = writeBatch(db);
      this.ops.slice(i, i + 400).forEach((op) => op(batch));
      await batch.commit();
      this.onProgress?.(`Guardando… ${Math.min(i + 400, total)} de ${total} cambios`);
    }
  }
}

/**
 * @param plan        resultado de planImport
 * @param existentes  mismos datos usados para el plan
 * @param decisiones  {
 *   propietarios: { [claveNormalizada]: propietarioId | 'crear' | 'ninguno' },
 *   eliminarIds:  Set<string> de contratos a borrar,
 *   fuente:       texto que describe de dónde vino la carga,
 * }
 */
export async function applyImport(plan, existentes, decisiones, onProgress) {
  const w = new BatchWriter(onProgress);
  const now = serverTimestamp();
  const resumen = { contratosCreados: 0, contratosActualizados: 0, contratosEliminados: 0, propietariosCreados: 0, arrendatariosCreados: 0, inmueblesCreados: 0, inmueblesActualizados: 0 };

  // 1) Propietarios: alias recordados y propietarios nuevos.
  const propId = { ...plan.propietariosResueltos };
  const propNombre = new Map(existentes.propietarios.map((p) => [p.id, nombrePersona(p)]));
  for (const pend of plan.propietariosPendientes) {
    const choice = decisiones.propietarios[pend.clave] || 'ninguno';
    if (choice === 'ninguno' || choice.startsWith('igual:')) continue;
    if (choice === 'crear') {
      const ref = doc(collection(db, 'propietarios'));
      w.set(ref, { ...emptyPropietario(), nombres: pend.nombre, alias: [pend.clave], origen: 'import-contratos', createdAt: now, updatedAt: now }, false);
      propId[pend.clave] = ref.id;
      propNombre.set(ref.id, pend.nombre);
      resumen.propietariosCreados += 1;
    } else {
      w.set(doc(db, 'propietarios', choice), { alias: arrayUnion(pend.clave), updatedAt: now });
      propId[pend.clave] = choice;
    }
  }
  // "igual:<otra clave>": el mismo propietario escrito de otra forma en el Excel
  // (p.ej. "Adriana Dias Lasso" = "Adriana Diaz Lasso"). Se resuelve después,
  // cuando la otra clave ya tiene su propietario (existente o recién creado).
  for (const pend of plan.propietariosPendientes) {
    const choice = decisiones.propietarios[pend.clave] || '';
    if (!choice.startsWith('igual:')) continue;
    const destino = propId[choice.slice(6)];
    if (!destino) continue;
    w.set(doc(db, 'propietarios', destino), { alias: arrayUnion(pend.clave), updatedAt: now });
    propId[pend.clave] = destino;
  }

  // 2) Índices de arrendatarios e inmuebles existentes.
  const idxArr = new Map();
  const arrNombre = new Map(existentes.arrendatarios.map((a) => [a.id, nombrePersona(a) || a.empresa || '']));
  existentes.arrendatarios.forEach((a) => {
    [nombrePersona(a), a.empresa].map(normalizeNombre).filter(Boolean).forEach((k) => { if (!idxArr.has(k)) idxArr.set(k, a.id); });
  });
  const idxInm = new Map();
  existentes.inmuebles.forEach((i) => {
    const k = `${normalizeText(i.ciudad)}|${normalizeText(i.direccion)}`;
    if (!idxInm.has(k)) idxInm.set(k, i.id);
  });
  const inmueblesPorId = new Map(existentes.inmuebles.map((i) => [i.id, i]));

  const fuente = decisiones.fuente || 'Excel';
  const filas = [...plan.crear.map((x) => ({ ...x, nuevo: true })), ...plan.actualizar, ...plan.sinCambios];
  const inmueblesEnExcel = new Set();
  let i = 0;

  for (const fila of filas) {
    i += 1;
    if (i % 25 === 0) onProgress?.(`Preparando ${i} de ${filas.length} contratos…`);
    const { reg, existente } = fila;

    const propietarios = reg.propietarios.map((p) => {
      const id = propId[normalizeNombre(p.nombre)] || '';
      return { ...p, propietarioId: id, propietarioNombreErp: id ? propNombre.get(id) || '' : '' };
    });

    // Arrendatario: se conserva el vínculo si ya existía; si no, se busca por
    // "DESCRIPCION ARRENDATARIO" o por SOCIEDAD (razón social), o se crea.
    let arrendatarioId = existente?.arrendatarioId || '';
    if (!arrendatarioId && reg.arrendatarioNombre) {
      const k = normalizeNombre(reg.arrendatarioNombre);
      arrendatarioId = idxArr.get(k) || (reg.sociedad ? idxArr.get(normalizeNombre(reg.sociedad)) : '') || '';
      if (!arrendatarioId) {
        const ref = doc(collection(db, 'arrendatarios'));
        w.set(ref, { ...emptyArrendatario(), nombres: reg.arrendatarioNombre, empresa: reg.sociedad || '', origen: 'import-contratos', createdAt: now, updatedAt: now }, false);
        arrendatarioId = ref.id;
        idxArr.set(k, ref.id);
        arrNombre.set(ref.id, reg.arrendatarioNombre);
        resumen.arrendatariosCreados += 1;
      }
    }

    // Inmueble: se conserva el vínculo; si no hay, se busca por ciudad+dirección o se crea.
    let inmuebleId = existente?.inmuebleId || '';
    if (!inmuebleId) inmuebleId = idxInm.get(`${normalizeText(reg.municipio)}|${normalizeText(reg.direccion)}`) || '';
    const datosInmueble = {
      ciudad: reg.municipio,
      pais: reg.pais,
      area: reg.metros,
      grupo: reg.grupo,
      estado: reg.estado === 'activo' ? 'arrendado' : 'disponible',
      estadoLabel: reg.estado === 'activo' ? 'Arrendado' : 'Disponible',
      propietarioId: propietarios[0]?.propietarioId || '',
      propietarioNombre: propietarios[0]?.propietarioNombreErp || propietarios[0]?.nombre || '',
      copropietarios: propietarios.map((p) => ({ propietarioId: p.propietarioId, nombre: p.propietarioNombreErp || p.nombre, pct: p.porcentaje })),
      updatedAt: now,
    };
    if (inmuebleId && inmueblesPorId.has(inmuebleId)) {
      w.set(doc(db, 'inmuebles', inmuebleId), datosInmueble);
      resumen.inmueblesActualizados += 1;
    } else if (reg.direccion) {
      const seq = await getNextSequence('inmuebles', { start: 100 });
      const ref = doc(collection(db, 'inmuebles'));
      w.set(ref, { ...emptyInmueble(), ...datosInmueble, codigo: padCode('INM', seq), direccion: reg.direccion, origen: 'import-contratos', createdAt: now }, false);
      inmuebleId = ref.id;
      idxInm.set(`${normalizeText(reg.municipio)}|${normalizeText(reg.direccion)}`, ref.id);
      inmueblesPorId.set(ref.id, { id: ref.id });
      resumen.inmueblesCreados += 1;
    }

    if (inmuebleId) inmueblesEnExcel.add(inmuebleId);

    const { filaExcel, hoja, ...campos } = reg;
    const data = {
      ...campos,
      propietarios,
      canon: formatMoneda(reg.canon100, reg.pais),
      canonValor: reg.canon100,
      inmuebleId,
      inmuebleLabel: reg.direccion,
      arrendatarioId,
      arrendatarioNombreErp: arrendatarioId ? arrNombre.get(arrendatarioId) || '' : '',
      importacion: { fuente, hoja, filaExcel, fecha: now },
      updatedAt: now,
    };

    if (fila.nuevo) {
      const seq = await getNextSequence('contratos', { start: 0 });
      const ref = doc(collection(db, 'contratos'));
      w.set(ref, {
        codigo: `ZC-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`,
        tipo: 'Arriendo', documentos: [], fotos: [],
        ...data,
        createdAt: now,
      }, false);
      resumen.contratosCreados += 1;
    } else {
      w.set(doc(db, 'contratos', existente.id), data);
      if (fila.cambios) resumen.contratosActualizados += 1;
    }
  }

  // 3) Contratos que ya no están en el Excel (solo los que el usuario dejó marcados).
  plan.eliminar.forEach(({ existente }) => {
    if (!decisiones.eliminarIds.has(existente.id)) return;
    w.delete(doc(db, 'contratos', existente.id));
    if (existente.inmuebleId && inmueblesPorId.has(existente.inmuebleId) && !inmueblesEnExcel.has(existente.inmuebleId)) {
      w.set(doc(db, 'inmuebles', existente.inmuebleId), { estado: 'disponible', estadoLabel: 'Disponible', updatedAt: now });
    }
    resumen.contratosEliminados += 1;
  });

  onProgress?.('Guardando en la base de datos…');
  await w.commit();
  return resumen;
}
