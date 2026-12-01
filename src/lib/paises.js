/**
 * Países en los que opera la inmobiliaria. Cada uno tiene su moneda: los
 * valores de distintos países nunca se suman ni se muestran mezclados.
 * Los registros viejos sin `pais` se consideran de Colombia.
 */
export const PAISES = [
  { value: 'Colombia', flag: '🇨🇴', moneda: 'COP', locale: 'es-CO', decimales: 0 },
  { value: 'Chile', flag: '🇨🇱', moneda: 'CLP', locale: 'es-CL', decimales: 0 },
  { value: 'Ecuador', flag: '🇪🇨', moneda: 'USD', locale: 'es-EC', decimales: 2 },
];

export const PAIS_DEFAULT = PAISES[0].value;

export function paisInfo(pais) {
  return PAISES.find((p) => p.value === pais) || PAISES[0];
}

/** País de un registro (contrato o inmueble). */
export function paisDe(registro) {
  return registro?.pais || PAIS_DEFAULT;
}

/** Valida el ?pais= de la URL; si no es uno conocido, Colombia. */
export function paisDesdeParam(value) {
  return PAISES.some((p) => p.value === value) ? value : PAIS_DEFAULT;
}

/** Formatea un valor en la moneda del país: $ 4.314.756 (COP), US$ 1.250,00 (USD)… */
export function formatMoneda(value, pais) {
  const { moneda, locale, decimales } = paisInfo(pais);
  const n = Number(value) || 0;
  return n.toLocaleString(locale, { style: 'currency', currency: moneda, minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}
