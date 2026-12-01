import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

/**
 * Extracción de facturas de servicios públicos con Claude. SOLO servidor.
 *
 * Claude lee el PDF (nativo o escaneado) o la imagen directamente y devuelve
 * un JSON que cumple el esquema de abajo (structured outputs: la respuesta
 * siempre es JSON válido con esta forma, no hay que "limpiarla").
 *
 * La confianza NO la decide el modelo: se calcula aquí con revisiones fijas
 * (los ítems suman el total, lecturas vs. consumo, fechas, etc.).
 */

// Claude Opus 5.5 por defecto. Para bajar el costo a la mitad se puede usar
// Claude Sonnet 5.5 con la variable CLAUDE_MODEL_FACTURAS=claude-sonnet-5-5.
const MODEL = process.env.CLAUDE_MODEL_FACTURAS || 'claude-opus-5-5';

export const TIPOS_SERVICIO = ['energia', 'gas', 'acueducto', 'alcantarillado', 'aseo', 'internet_telefonia', 'otro'];
export const CATEGORIAS_ITEM = [
  'consumo', 'cargo_fijo', 'contribucion', 'subsidio', 'alumbrado_publico', 'aseo', 'tasa_municipal',
  'iva', 'intereses_mora', 'reconexion', 'saldo_anterior', 'financiacion', 'ajuste', 'otro',
];

const fecha = z.string().nullable().describe('Fecha en formato AAAA-MM-DD, o null si no aparece');
const pesos = z.number().nullable().describe('Valor en pesos, sin símbolos ni separadores, o null');

const Item = z.object({
  concepto: z.string().describe('Texto literal del concepto tal como aparece en la factura'),
  categoria: z.enum(CATEGORIAS_ITEM).describe('Clase normalizada del cobro'),
  valor: z.number().describe('Valor en pesos; negativo para subsidios, descuentos o ajustes a favor'),
});

const Servicio = z.object({
  tipo: z.enum(TIPOS_SERVICIO),
  periodo_inicio: fecha,
  periodo_fin: fecha,
  dias_facturados: z.number().nullable(),
  medidor: z.string().nullable(),
  lectura_anterior: z.number().nullable(),
  lectura_actual: z.number().nullable(),
  consumo: z.number().nullable().describe('Cantidad consumida en el periodo'),
  unidad: z.enum(['kWh', 'm3', 'kVArh', 'otro']).nullable(),
  valor_unitario: pesos.describe('Tarifa por unidad ($/kWh, $/m3) si aparece'),
  consumo_promedio: z.number().nullable().describe('Consumo promedio de los últimos meses si la factura lo trae'),
  historico: z.array(z.object({ periodo: z.string(), consumo: z.number() })).describe('Historial de consumos que muestre la factura (gráfica o tabla), si lo trae'),
  subtotal: pesos.describe('Total a pagar de ESTE servicio'),
  items: z.array(Item).describe('Líneas de cobro de este servicio'),
});

export const FacturaSchema = z.object({
  documento: z.object({
    tipo: z.enum(['factura', 'duplicado', 'estado_de_cuenta', 'no_es_factura']),
    numero_factura: z.string().nullable(),
  }),
  empresa: z.object({
    nombre: z.string().nullable(),
    nit: z.string().nullable(),
  }),
  suministro: z.object({
    titular: z.string().nullable(),
    direccion: z.string().nullable(),
    municipio: z.string().nullable(),
    departamento: z.string().nullable(),
    estrato: z.number().nullable(),
    clase_uso: z.enum(['residencial', 'comercial', 'industrial', 'oficial', 'otro']).nullable(),
  }),
  cuenta: z.object({
    numero_cuenta: z.string().nullable().describe('NIC, cuenta contrato, contrato o número de suscriptor del servicio'),
    referencia_pago: z.string().nullable(),
  }),
  fechas: z.object({
    emision: fecha,
    limite_pago: fecha,
    suspension: fecha,
  }),
  servicios: z.array(Servicio),
  items_generales: z.array(Item).describe('Cobros que no pertenecen a un servicio concreto (ej. alumbrado público, saldo anterior)'),
  totales: z.object({
    total_mes: pesos,
    saldo_anterior: pesos,
    intereses_mora: pesos,
    total_a_pagar: pesos,
  }),
  calidad: z.object({
    legible: z.boolean(),
    campos_dudosos: z.array(z.object({ campo: z.string(), motivo: z.string() })),
    observaciones: z.string().nullable(),
  }),
});

const PROMPT = `Extrae los datos de esta factura de servicios públicos colombiana.

Reglas:
- Algunas facturas son de un solo servicio (ej. solo energía). Otras, como las de EPM, combinan varios (energía, acueducto, alcantarillado, gas, aseo) — crea un elemento en "servicios" por cada servicio que tenga su propio consumo o valor. No inventes servicios que no aparezcan.
- En "items" pon cada línea de cobro con su texto literal en "concepto" y clasifícala en "categoria". Usa "otro" solo si no encaja en ninguna. Alumbrado público, tasas de aseo o cobros de otras entidades que no sean de un servicio concreto van en "items_generales".
- Subsidios, descuentos y ajustes a favor van con valor NEGATIVO.
- Valores en pesos colombianos como número entero, sin "$", puntos ni comas.
- Si un dato no aparece o no se lee con claridad, usa null (o una lista vacía) y anótalo en "calidad.campos_dudosos". Nunca inventes un valor.
- Si la factura trae varios periodos o cortes, usa el más reciente.
- Si el documento no es una factura de servicios públicos, marca documento.tipo = "no_es_factura".`;

const ETIQUETA_SERVICIO = {
  energia: 'Energía', gas: 'Gas', acueducto: 'Acueducto', alcantarillado: 'Alcantarillado',
  aseo: 'Aseo', internet_telefonia: 'Internet/Telefonía', otro: 'Otro',
};

let client;
function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw Object.assign(new Error('Falta configurar ANTHROPIC_API_KEY en las variables de entorno del servidor.'), { status: 500 });
  }
  client ||= new Anthropic();
  return client;
}

/** Llama a Claude con el archivo (PDF o imagen) y devuelve el JSON validado. */
export async function extraerConClaude(bytes, mimeType) {
  const data = Buffer.from(bytes).toString('base64');
  const archivo = mimeType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: mimeType, data } };

  const response = await anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    // Si el modelo rechazara la solicitud, la API la reintenta en otro modelo
    // dentro de la misma llamada (fallback del lado del servidor).
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(FacturaSchema) },
    messages: [{ role: 'user', content: [archivo, { type: 'text', text: PROMPT }] }],
  });

  if (response.stop_reason === 'refusal') {
    throw Object.assign(new Error('El modelo no pudo procesar este documento.'), { status: 422 });
  }
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    throw Object.assign(new Error('La lectura de la factura quedó incompleta. Intenta de nuevo.'), { status: 502 });
  }
  return { extraccion: response.parsed_output, modelo: response.model, usage: response.usage };
}

const sum = (arr) => arr.reduce((a, x) => a + (Number(x) || 0), 0);
const cerca = (a, b, tolerancia) => Math.abs(a - b) <= Math.max(tolerancia * Math.abs(b), 2);

/**
 * Revisiones fijas sobre lo extraído. Devuelve alertas y una confianza
 * (Alta / Media / Baja) que no depende de la opinión del modelo.
 */
export function validarExtraccion(e) {
  const alertas = [];
  const add = (tipo, mensaje, grave = false) => alertas.push({ tipo, mensaje, grave });

  if (e.documento.tipo === 'no_es_factura') add('no_es_factura', 'El documento no parece una factura de servicios públicos.', true);
  if (!e.calidad.legible) add('ilegible', 'La factura no se pudo leer con claridad.', true);
  if (e.totales.total_a_pagar == null) add('sin_total', 'No se encontró el total a pagar.', true);
  if (!e.servicios.length) add('sin_servicios', 'No se identificó ningún servicio en la factura.', true);

  const todosItems = [...e.servicios.flatMap((s) => s.items), ...e.items_generales];
  const mora = sum(todosItems.filter((i) => i.categoria === 'intereses_mora').map((i) => i.valor)) + (e.totales.intereses_mora || 0);
  if (mora > 0) add('mora', `Cobra intereses de mora por $${Math.round(mora).toLocaleString('es-CO')}.`, true);
  if (todosItems.some((i) => i.categoria === 'reconexion')) add('reconexion', 'Incluye un cobro de reconexión.', true);
  if ((e.totales.saldo_anterior || 0) > 0) add('saldo_anterior', `Trae saldo anterior sin pagar por $${Math.round(e.totales.saldo_anterior).toLocaleString('es-CO')}.`, true);

  // Los ítems deben sumar el total (tolerancia 2 % por redondeos y ajustes a la decena).
  const total = e.totales.total_a_pagar;
  if (total != null && todosItems.length) {
    const sumaItems = sum(todosItems.map((i) => i.valor));
    if (!cerca(sumaItems, total, 0.02)) {
      add('suma_no_cuadra', `Los cobros suman $${Math.round(sumaItems).toLocaleString('es-CO')} pero el total es $${Math.round(total).toLocaleString('es-CO')}.`);
    }
  }

  e.servicios.forEach((s) => {
    const nombre = ETIQUETA_SERVICIO[s.tipo];
    if (s.lectura_anterior != null && s.lectura_actual != null && s.consumo != null) {
      const diff = s.lectura_actual - s.lectura_anterior;
      // Algunos medidores tienen factor multiplicador: solo se marca si no cuadra ni de cerca.
      if (diff > 0 && !cerca(diff, s.consumo, 0.05) && !cerca(s.consumo % diff, 0, 0.01)) {
        add('lecturas', `${nombre}: lectura actual − anterior = ${diff}, pero el consumo facturado es ${s.consumo}.`);
      }
    }
    if (s.consumo != null && s.valor_unitario != null && s.items.length) {
      const valorConsumo = sum(s.items.filter((i) => i.categoria === 'consumo').map((i) => i.valor));
      if (valorConsumo > 0 && !cerca(s.consumo * s.valor_unitario, valorConsumo, 0.05)) {
        add('tarifa', `${nombre}: consumo × tarifa no coincide con el valor del consumo.`);
      }
    }
    if (s.consumo_promedio && s.consumo != null && s.consumo > s.consumo_promedio * 1.15) {
      const pct = Math.round(((s.consumo - s.consumo_promedio) / s.consumo_promedio) * 100);
      add('pico_consumo', `${nombre}: el consumo está ${pct}% por encima del promedio que muestra la factura.`);
    }
  });

  if (e.fechas.emision && e.fechas.limite_pago && e.fechas.limite_pago < e.fechas.emision) {
    add('fechas', 'La fecha límite de pago es anterior a la de emisión.');
  }

  const graves = alertas.filter((a) => a.grave && ['no_es_factura', 'ilegible', 'sin_total', 'sin_servicios'].includes(a.tipo)).length;
  const revisiones = alertas.filter((a) => ['suma_no_cuadra', 'lecturas', 'tarifa', 'fechas'].includes(a.tipo)).length + e.calidad.campos_dudosos.length;
  const confianza = graves ? 'Baja' : revisiones === 0 ? 'Alta' : revisiones <= 2 ? 'Media' : 'Baja';
  return { alertas, confianza };
}

/** Convierte la extracción en los campos que guarda el documento de Firestore. */
export function aCamposFactura(e) {
  const desglose = e.servicios.map((s) => ({
    servicio: ETIQUETA_SERVICIO[s.tipo],
    tipo: s.tipo,
    consumo: s.consumo,
    unidadConsumo: s.unidad,
    valor: s.subtotal ?? (s.items.length ? sum(s.items.map((i) => i.valor)) : null),
    valorUnitario: s.valor_unitario,
    lecturaAnterior: s.lectura_anterior,
    lecturaActual: s.lectura_actual,
    consumoPromedio: s.consumo_promedio,
    diasFacturados: s.dias_facturados,
    periodoInicio: s.periodo_inicio,
    periodoFin: s.periodo_fin,
    medidor: s.medidor,
    items: s.items,
  }));
  const inicio = e.servicios.map((s) => s.periodo_inicio).filter(Boolean).sort()[0] || null;
  const fin = e.servicios.map((s) => s.periodo_fin).filter(Boolean).sort().slice(-1)[0] || null;
  return {
    empresa: e.empresa.nombre,
    nitEmpresa: e.empresa.nit,
    numeroFactura: e.documento.numero_factura,
    numeroCuenta: e.cuenta.numero_cuenta,
    referenciaPago: e.cuenta.referencia_pago,
    direccionFactura: e.suministro.direccion,
    municipioFactura: e.suministro.municipio,
    claseUso: e.suministro.clase_uso,
    estrato: e.suministro.estrato,
    fechaEmision: e.fechas.emision,
    fechaVencimiento: e.fechas.limite_pago,
    fechaSuspension: e.fechas.suspension,
    periodoFacturado: inicio || fin ? `${inicio || '?'} a ${fin || '?'}` : null,
    valorTotal: e.totales.total_a_pagar,
    saldoAnterior: e.totales.saldo_anterior,
    interesesMora: e.totales.intereses_mora,
    desglose,
    itemsGenerales: e.items_generales,
  };
}
