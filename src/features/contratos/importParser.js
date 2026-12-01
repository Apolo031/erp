import * as XLSX from 'xlsx';

/**
 * Lee el Excel maestro "CONTRATOS GEOLOCALIZACION" y devuelve una fila
 * unificada por contrato (o por inmueble disponible sin contrato).
 *
 * Solo se leen las hojas de país (COLOMBIA, CHILE, ECUADOR). Las columnas se
 * ubican por el texto del encabezado, no por posición, para tolerar que se
 * agreguen o muevan columnas en el Excel. Los propietarios van en grupos
 * "PROPETARIO n" seguidos de PORCENTAJE / CANON POR PROPIETARIO / ADMINISTRADO POR.
 */

export const PAIS_SHEETS = [
  { sheet: 'COLOMBIA', pais: 'Colombia', prefijo: 'CO' },
  { sheet: 'CHILE', pais: 'Chile', prefijo: 'CL' },
  { sheet: 'ECUADOR', pais: 'Ecuador', prefijo: 'EC' },
];

export const MAX_PROPIETARIOS = 6;

/** Minúsculas, sin tildes, sin signos y con espacios simples. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Sufijos de razón social que se quitan solo al FINAL del nombre (repetidamente):
// "vasquez s e hijos y cia s a s" → "vasquez s e hijos".
const SUFIJO_SOCIEDAD = /\s(s a s|sas|s a|sa|s c a|sca|s en c|ltda|y cia|cia)$/;

/** Nombre normalizado para empatar personas/sociedades escritas de forma distinta. */
export function normalizeNombre(value) {
  let s = normalizeText(value);
  let prev;
  do {
    prev = s;
    s = s.replace(SUFIJO_SOCIEDAD, '').trim();
  } while (s !== prev);
  return s;
}

/** Valor de celda vacío o con error de fórmula (#N/A, #REF!...). */
function isBlank(value) {
  if (value === null || value === undefined) return true;
  const s = String(value).trim();
  return s === '' || /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!)$/i.test(s);
}

function text(value) {
  return isBlank(value) ? '' : String(value).replace(/\s+/g, ' ').trim();
}

/** "$16,278,301", "$1.500.000", "7.781.227" o un número → 16278301. */
export function parseMonto(value) {
  if (isBlank(value)) return 0;
  if (typeof value === 'number') return Math.round(value);
  let s = String(value).replace(/[^0-9.,-]/g, '');
  if (!s) return 0;
  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  // Si tras el último separador hay 1–2 dígitos, es separador decimal.
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2) {
    s = s.slice(0, lastSep).replace(/[.,]/g, '') + '.' + s.slice(lastSep + 1);
  } else {
    s = s.replace(/[.,]/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** "37.5%", "33,33%", 0.375 (celda con formato %) o 37.5 → 37.5 */
export function parsePorcentaje(value) {
  if (isBlank(value)) return 0;
  if (typeof value === 'number') return value <= 1 ? round2(value * 100) : round2(value);
  const n = Number(String(value).replace('%', '').replace(',', '.').trim());
  if (!Number.isFinite(n)) return 0;
  return n <= 1 && !String(value).includes('%') ? round2(n * 100) : round2(n);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function headerKey(h) {
  return normalizeText(h);
}

/** Ubica la fila de encabezados (la primera que tenga una celda "CONTRATO"). */
function findHeaderRow(rows) {
  return rows.findIndex((r) => r.some((c) => headerKey(c) === 'contrato'));
}

/** Construye el mapa de columnas a partir del encabezado. */
function mapColumns(header) {
  const cols = { propietarios: [] };
  let current = null;
  header.forEach((raw, idx) => {
    const h = headerKey(raw);
    if (!h) return;
    const prop = h.match(/^propi?etario\s*(\d+)$/);
    if (prop) {
      current = { nombre: idx };
      cols.propietarios.push(current);
      return;
    }
    if (current && h === 'porcentaje') { current.porcentaje = idx; return; }
    if (current && h.startsWith('canon por propietario')) { current.canon = idx; return; }
    if (current && /^admin/.test(h)) { current.administradoPor = idx; return; }

    const set = (key) => { if (cols[key] === undefined) cols[key] = idx; };
    if (h.startsWith('ocupacion')) set('ocupacion');
    else if (h === 'contrato') set('contrato');
    else if (h.includes('arrendatario')) set('arrendatario');
    else if (h.startsWith('direcc')) set('direccion');
    else if (h === 'municipio') set('municipio');
    else if (h === 'fotos') set('fotos');
    else if (h.startsWith('metros')) set('metros');
    else if (h === 'sociedad') set('sociedad');
    else if (h === 'grupo') set('grupo');
    else if (h.startsWith('tipo de inmueble')) set('tipoInmueble');
    else if (h.startsWith('observaciones')) set('observaciones');
    else if (h.startsWith('canon 100')) set('canon100');
    else if (h.startsWith('seguros')) set('aseguradora');
    else if (h.startsWith('valor asegurado')) set('valorAsegurado');
    else if (h.startsWith('prima')) set('prima');
    else if (h.startsWith('incremento')) set('incremento');
    else if (h === 'dia') set('incrementoDia');
    else if (h === 'mes') set('incrementoMes');
    else if (h === 'mes alfabetico') set('incrementoMesNombre');
  });
  return cols;
}

function ocupacionToEstado(ocupacion, tieneContrato) {
  const o = normalizeText(ocupacion);
  if (o.startsWith('activ')) return { estado: 'activo', estadoLabel: 'Activo' };
  if (o.startsWith('disponib') || o.startsWith('vacant')) return { estado: 'disponible', estadoLabel: 'Disponible' };
  return tieneContrato ? { estado: 'activo', estadoLabel: 'Activo' } : { estado: 'disponible', estadoLabel: 'Disponible' };
}

/**
 * Clave estable para empatar una fila con un documento ya guardado:
 * - con número de contrato: "CO-194"
 * - sin contrato (inmueble disponible): "CO-DISP-tunja-cl 22 9 96 piso 2 ap 2"
 */
export function claveImport(prefijo, numero, municipio, direccion) {
  if (numero) return `${prefijo}-${numero}`;
  return `${prefijo}-DISP-${normalizeText(municipio)}-${normalizeText(direccion)}`;
}

function parseSheet(ws, { pais, prefijo, sheet }) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const hIdx = findHeaderRow(rows);
  if (hIdx < 0) return { registros: [], avisos: [`La hoja ${sheet} no tiene una columna "CONTRATO"; se omitió.`] };

  const header = rows[hIdx];
  const cols = mapColumns(header);
  const avisos = [];
  const registros = [];
  const get = (r, key) => (cols[key] === undefined ? '' : r[cols[key]]);

  rows.slice(hIdx + 1).forEach((r, i) => {
    const filaExcel = hIdx + 2 + i;
    const contratoRaw = text(get(r, 'contrato'));
    const direccion = text(get(r, 'direccion'));
    const municipio = text(get(r, 'municipio'));

    // Fila vacía, o encabezado repetido dentro de la hoja.
    if (!direccion && !contratoRaw) return;
    if (normalizeText(contratoRaw) === 'contrato') return;

    const numero = /^\d+$/.test(contratoRaw) ? Number(contratoRaw) : null;
    if (!numero && !direccion) return;

    const propietarios = cols.propietarios
      .slice(0, MAX_PROPIETARIOS)
      .map((g) => ({
        nombre: text(r[g.nombre]),
        porcentaje: g.porcentaje === undefined ? 0 : parsePorcentaje(r[g.porcentaje]),
        canon: g.canon === undefined ? 0 : parseMonto(r[g.canon]),
        administradoPor: g.administradoPor === undefined ? '' : text(r[g.administradoPor]),
      }))
      .filter((p) => p.nombre);

    const canon100 = parseMonto(get(r, 'canon100'));
    // Chile/Ecuador no traen "CANON POR PROPIETARIO": se calcula con el %.
    propietarios.forEach((p) => {
      if (!p.canon && p.porcentaje && canon100) p.canon = Math.round((canon100 * p.porcentaje) / 100);
    });

    const datosOriginales = {};
    header.forEach((h, idx) => {
      const k = text(h);
      if (!k) return;
      const v = text(r[idx]);
      if (!v) return;
      // Encabezados repetidos (PORCENTAJE, CANON POR PROPIETARIO...) se numeran.
      let key = k.replace(/[.~*/[\]]/g, ' ').trim();
      let n = 2;
      while (datosOriginales[key] !== undefined) key = `${k} (${n++})`;
      datosOriginales[key] = v;
    });

    const ocupacion = text(get(r, 'ocupacion')).toUpperCase();
    const { estado, estadoLabel } = ocupacionToEstado(ocupacion, !!numero);

    registros.push({
      claveImport: claveImport(prefijo, numero, municipio, direccion),
      filaExcel,
      hoja: sheet,
      pais,
      numeroContratoOrigen: numero,
      ocupacion,
      estado,
      estadoLabel,
      arrendatarioNombre: text(get(r, 'arrendatario')),
      direccion,
      municipio,
      metros: text(get(r, 'metros')),
      tipoInmueble: text(get(r, 'tipoInmueble')).toUpperCase(),
      usoObservaciones: text(get(r, 'observaciones')),
      tieneFotosEnExcel: /^x$/i.test(text(get(r, 'fotos'))),
      sociedad: text(get(r, 'sociedad')),
      grupo: text(get(r, 'grupo')),
      canon100,
      propietarios,
      aseguradora: text(get(r, 'aseguradora')),
      valorAsegurado: parseMonto(get(r, 'valorAsegurado')),
      primaAntesIva: parseMonto(get(r, 'prima')),
      incrementoTexto: text(get(r, 'incremento')),
      incrementoDia: text(get(r, 'incrementoDia')),
      incrementoMes: text(get(r, 'incrementoMes')),
      incrementoMesNombre: text(get(r, 'incrementoMesNombre')).toUpperCase(),
      datosOriginales,
    });

    const suma = propietarios.reduce((a, p) => a + p.porcentaje, 0);
    if (propietarios.length && Math.abs(suma - 100) > 0.5) {
      avisos.push(`${sheet} fila ${filaExcel} (contrato ${contratoRaw || 'sin número'}): los porcentajes de propietarios suman ${round2(suma)}%.`);
    }
  });

  // Números de contrato repetidos dentro de la misma hoja.
  const vistos = new Map();
  registros.forEach((r) => {
    if (vistos.has(r.claveImport)) {
      avisos.push(`${sheet}: la clave ${r.claveImport} aparece en las filas ${vistos.get(r.claveImport)} y ${r.filaExcel}; se usa la última.`);
    }
    vistos.set(r.claveImport, r.filaExcel);
  });
  const unicos = [...new Map(registros.map((r) => [r.claveImport, r])).values()];

  return { registros: unicos, avisos };
}

/**
 * @param {ArrayBuffer|Uint8Array} data  bytes del .xlsx
 * @returns {{ registros: object[], avisos: string[], hojas: {sheet:string, pais:string, registros:number}[] }}
 */
export function parseContratosWorkbook(data) {
  const wb = XLSX.read(data, { type: 'array', cellDates: false });
  const byName = new Map(wb.SheetNames.map((n) => [normalizeText(n), n]));
  const registros = [];
  const avisos = [];
  const hojas = [];

  PAIS_SHEETS.forEach((cfg) => {
    const name = byName.get(normalizeText(cfg.sheet));
    if (!name) {
      avisos.push(`El archivo no tiene la hoja ${cfg.sheet}.`);
      return;
    }
    const res = parseSheet(wb.Sheets[name], cfg);
    registros.push(...res.registros);
    avisos.push(...res.avisos);
    hojas.push({ sheet: cfg.sheet, pais: cfg.pais, registros: res.registros.length });
  });

  if (!registros.length) throw new Error('No se encontró ningún contrato en las hojas COLOMBIA, CHILE o ECUADOR.');
  return { registros, avisos, hojas };
}
