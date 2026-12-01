import { collectionApi } from '@/lib/firestore/crud';
import { getNextSequence } from '@/lib/firebase/counters';

export const contratosApi = collectionApi('contratos', { orderByField: 'createdAt', direction: 'desc' });

export const TIPO_CONTRATO_OPTIONS = ['Arriendo', 'Administración', 'Venta'];
export const INCREMENTO_OPTIONS = ['IPC', 'Índice pactado', 'Fijo %'];
export const SEGURO_OPTIONS = ['No aplica', 'Sí, vigente', 'Por confirmar'];

export const ESTADOS = [
  { value: 'activo', label: 'Activo' },
  { value: 'disponible', label: 'Disponible' },
  { value: 'vencido', label: 'Vencido' },
  { value: 'terminado', label: 'Terminado' },
];

/** Problemas de datos de un contrato importado (se marcan con ⚠ en la lista). */
export function avisosContrato(c) {
  const out = [];
  const ps = c.propietarios || [];
  if (c.claveImport) {
    if (!ps.length) out.push('No tiene propietarios en el Excel.');
    const suma = ps.reduce((a, p) => a + (Number(p.porcentaje) || 0), 0);
    if (ps.length && Math.abs(suma - 100) > 0.5) out.push(`Los porcentajes de propietarios suman ${Math.round(suma * 100) / 100}%.`);
    const sinVinculo = ps.filter((p) => !p.propietarioId).map((p) => p.nombre);
    if (sinVinculo.length) out.push(`Propietario sin vincular al ERP: ${sinVinculo.join(', ')}.`);
    if (c.estado === 'activo' && !c.arrendatarioNombre) out.push('Contrato activo sin arrendatario.');
    if (!c.canon100) out.push('Sin canon.');
  }
  return out;
}

/** Descarga los contratos (ya filtrados) como Excel, con una fila por contrato. */
export async function descargarExcel(contratos, pais = '') {
  const XLSX = await import('xlsx');
  const maxProps = Math.max(1, ...contratos.map((c) => (c.propietarios || []).length));
  const data = contratos.map((c) => {
    const row = {
      'País': c.pais || 'Colombia',
      'Contrato': c.numeroContratoOrigen || '',
      'Código ERP': c.codigo || '',
      'Estado': c.estadoLabel || '',
      'Ocupación': c.ocupacion || '',
      'Arrendatario': c.arrendatarioNombre || '',
      'Dirección': c.direccion || c.inmuebleLabel || '',
      'Municipio': c.municipio || '',
      'Tipo de inmueble': c.tipoInmueble || '',
      'Metros²': c.metros || '',
      'Uso / observaciones': c.usoObservaciones || '',
      'Sociedad': c.sociedad || '',
      'Grupo': c.grupo || '',
      'Canon 100%': Number(c.canon100 ?? c.canonValor) || 0,
    };
    for (let i = 0; i < maxProps; i += 1) {
      const p = (c.propietarios || [])[i] || {};
      row[`Propietario ${i + 1}`] = p.nombre || '';
      row[`% ${i + 1}`] = p.porcentaje || '';
      row[`Canon propietario ${i + 1}`] = p.canon || '';
      row[`Administrado por ${i + 1}`] = p.administradoPor || '';
    }
    Object.assign(row, {
      'Aseguradora': c.aseguradora || '',
      'Valor asegurado': c.valorAsegurado || '',
      'Prima antes de IVA': c.primaAntesIva || '',
      'Incremento': c.incrementoTexto || '',
      'Día incremento': c.incrementoDia || '',
      'Mes incremento': c.incrementoMesNombre || '',
    });
    return row;
  });
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Contratos');
  XLSX.writeFile(wb, `contratos-${pais ? `${pais.toLowerCase()}-` : ''}${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function nextContratoCodigo() {
  const seq = await getNextSequence('contratos', { start: 0 });
  return `ZC-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`;
}

export function emptyContrato() {
  return {
    codigo: '', numeroContratoOrigen: '', tipo: 'Arriendo', inmuebleId: '', inmuebleLabel: '', arrendatarioId: '', arrendatarioNombre: '',
    duracion: '', fechaInicio: '', fechaVencimiento: '', canon: '', canonValor: 0,
    incremento: 'IPC', deposito: '', seguro: 'No aplica', notas: '',
    comision: { porcentaje: '', valorCanon: '', porcentajeAdministracion: '', valorAdministracion: '', valorConIva: '' },
    estado: 'activo', estadoLabel: 'Activo', documentos: [],
  };
}
