import { collectionApi } from '@/lib/firestore/crud';

export const conceptosApi = collectionApi('conceptosNomina', { orderByField: 'codigo', direction: 'asc' });

export const TIPO_OPTIONS = [
  { value: 'devengado', label: 'Devengado' },
  { value: 'deduccion', label: 'Deducción' },
];

export const FORMA_CALCULO_OPTIONS = [
  { value: 'fijo', label: 'Valor fijo' },
  { value: 'porcentaje', label: 'Porcentaje sobre base' },
  { value: 'manual', label: 'Manual / variable cada periodo' },
];

export function emptyConcepto() {
  return {
    codigo: '', nombre: '',
    tipo: 'devengado', tipoLabel: 'Devengado',
    formaCalculo: 'manual', formaCalculoLabel: 'Manual / variable cada periodo',
    valorPorDefecto: '', porcentajeDefecto: '',
    cuentaContable: '',
    gravado: true,
    activo: true,
    notas: '',
  };
}

/** Catálogo estándar de conceptos de nómina en Colombia, para arrancar sin partir de cero. */
export const CONCEPTOS_ESTANDAR = [
  { codigo: 'SAL1', nombre: 'Salario', tipo: 'devengado', formaCalculo: 'manual', gravado: true },
  { codigo: 'AUXT', nombre: 'Auxilio de transporte', tipo: 'devengado', formaCalculo: 'fijo', gravado: false },
  { codigo: 'AUXC', nombre: 'Auxilio de conectividad', tipo: 'devengado', formaCalculo: 'fijo', gravado: false },
  { codigo: 'HED', nombre: 'Horas extra diurnas', tipo: 'devengado', formaCalculo: 'porcentaje', porcentajeDefecto: 25, gravado: true },
  { codigo: 'HEN', nombre: 'Horas extra nocturnas', tipo: 'devengado', formaCalculo: 'porcentaje', porcentajeDefecto: 75, gravado: true },
  { codigo: 'HEDF', nombre: 'Horas extra diurnas festivas', tipo: 'devengado', formaCalculo: 'porcentaje', porcentajeDefecto: 100, gravado: true },
  { codigo: 'HENF', nombre: 'Horas extra nocturnas festivas', tipo: 'devengado', formaCalculo: 'porcentaje', porcentajeDefecto: 150, gravado: true },
  { codigo: 'RN', nombre: 'Recargo nocturno', tipo: 'devengado', formaCalculo: 'porcentaje', porcentajeDefecto: 35, gravado: true },
  { codigo: 'COM', nombre: 'Comisiones', tipo: 'devengado', formaCalculo: 'manual', gravado: true },
  { codigo: 'BONO', nombre: 'Bonificación', tipo: 'devengado', formaCalculo: 'manual', gravado: true },
  { codigo: 'SALUD', nombre: 'Aporte salud empleado', tipo: 'deduccion', formaCalculo: 'porcentaje', porcentajeDefecto: 4, gravado: false },
  { codigo: 'PENS', nombre: 'Aporte pensión empleado', tipo: 'deduccion', formaCalculo: 'porcentaje', porcentajeDefecto: 4, gravado: false },
  { codigo: 'FSP', nombre: 'Fondo de solidaridad pensional', tipo: 'deduccion', formaCalculo: 'manual', gravado: false },
  { codigo: 'RETEF', nombre: 'Retención en la fuente', tipo: 'deduccion', formaCalculo: 'manual', gravado: false },
  { codigo: 'LIBR', nombre: 'Libranza', tipo: 'deduccion', formaCalculo: 'manual', gravado: false },
  { codigo: 'EMBG', nombre: 'Embargo judicial', tipo: 'deduccion', formaCalculo: 'manual', gravado: false },
];
