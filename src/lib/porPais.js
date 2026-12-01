import { paisDe, PAIS_DEFAULT } from './paises';

/**
 * Qué propietarios, arrendatarios e inmuebles pertenecen a cada país.
 *
 * Propietarios y arrendatarios no tienen país propio (un propietario puede
 * tener inmuebles en varios países): pertenecen a un país si tienen
 * contratos o inmuebles allí. Los que todavía no tienen ninguno se muestran
 * en Colombia, que es donde está toda la información histórica.
 */
export function vinculosPorPais(pais, { contratos = [], inmuebles = [] }) {
  const propietarios = new Set();
  const arrendatarios = new Set();
  const inmueblesIds = new Set();
  const todosInmuebles = new Set(inmuebles.map((i) => i.id));
  const conAlgunPais = { propietarios: new Set(), arrendatarios: new Set() };

  const addProp = (id, esDelPais) => {
    if (!id) return;
    conAlgunPais.propietarios.add(id);
    if (esDelPais) propietarios.add(id);
  };

  inmuebles.forEach((i) => {
    const esDelPais = paisDe(i) === pais;
    if (esDelPais) inmueblesIds.add(i.id);
    addProp(i.propietarioId, esDelPais);
    (i.copropietarios || []).forEach((c) => addProp(c.propietarioId, esDelPais));
  });

  contratos.forEach((c) => {
    const esDelPais = paisDe(c) === pais;
    (c.propietarios || []).forEach((p) => addProp(p.propietarioId, esDelPais));
    if (c.arrendatarioId) {
      conAlgunPais.arrendatarios.add(c.arrendatarioId);
      if (esDelPais) arrendatarios.add(c.arrendatarioId);
    }
  });

  const esDefault = pais === PAIS_DEFAULT;
  return {
    inmueblesIds,
    tienePropietario: (id) => propietarios.has(id) || (esDefault && !conAlgunPais.propietarios.has(id)),
    tieneArrendatario: (id) => arrendatarios.has(id) || (esDefault && !conAlgunPais.arrendatarios.has(id)),
    /** Para registros que cuelgan de un inmueble (p.ej. mantenimientos). */
    tieneInmueble: (id) => (id && todosInmuebles.has(id) ? inmueblesIds.has(id) : esDefault),
  };
}
