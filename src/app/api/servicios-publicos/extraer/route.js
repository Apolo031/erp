import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAdmin } from '@/lib/apiAuth';
import { adminBucket, adminDb } from '@/lib/firebase/admin';
import { aCamposFactura, extraerConClaude, validarExtraccion } from '@/lib/serviciosPublicos/extraccion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Una factura de varias páginas puede tardar más de un minuto en leerse.
export const maxDuration = 300;

const MAX_BYTES = 15 * 1024 * 1024;

// POST /api/servicios-publicos/extraer  { facturaId }
// Lee el archivo original desde Storage con la cuenta de servicio (sin
// enlaces públicos), lo procesa con Claude y guarda el resultado en
// facturasServicios/{facturaId}. Solo admin.
export async function POST(request) {
  let facturaRef;
  try {
    const usuario = await requireAdmin(request);
    const { facturaId } = await request.json();
    if (!facturaId || typeof facturaId !== 'string') {
      return NextResponse.json({ error: 'Falta el identificador de la factura.' }, { status: 400 });
    }

    facturaRef = adminDb.collection('facturasServicios').doc(facturaId);
    const snap = await facturaRef.get();
    if (!snap.exists) return NextResponse.json({ error: 'La factura no existe.' }, { status: 404 });
    const factura = snap.data();
    const path = factura.archivo?.path || '';
    // Solo archivos de esta misma factura dentro de la carpeta de servicios públicos.
    if (!path.startsWith(`servicios-publicos/${facturaId}/`) || path.includes('..')) {
      return NextResponse.json({ error: 'El archivo de la factura no es válido.' }, { status: 400 });
    }

    const file = adminBucket.file(path);
    const [meta] = await file.getMetadata();
    const mimeType = meta.contentType || factura.archivo?.type || '';
    if (Number(meta.size) > MAX_BYTES) return NextResponse.json({ error: 'El archivo pesa más de 15 MB.' }, { status: 400 });
    if (mimeType !== 'application/pdf' && !mimeType.startsWith('image/')) {
      return NextResponse.json({ error: 'Solo se pueden leer archivos PDF o imagen.' }, { status: 400 });
    }
    const [bytes] = await file.download();

    const { extraccion, modelo, usage } = await extraerConClaude(bytes, mimeType);
    const { alertas, confianza } = validarExtraccion(extraccion);

    const campos = {
      ...aCamposFactura(extraccion),
      extraccion,
      alertas,
      confianzaExtraccion: confianza,
      extraido: true,
      errorExtraccion: null,
      extraidoEn: FieldValue.serverTimestamp(),
      extraidoPor: usuario.email || usuario.uid,
      modeloExtraccion: modelo,
      tokensExtraccion: { entrada: usage?.input_tokens || 0, salida: usage?.output_tokens || 0 },
      actualizadoEn: FieldValue.serverTimestamp(),
    };
    await facturaRef.update(campos);
    return NextResponse.json({ ok: true, confianza, alertas: alertas.length });
  } catch (err) {
    const status = err?.status && err.status < 600 ? err.status : 500;
    const message = status === 500 && !err?.message?.includes('ANTHROPIC_API_KEY') && !err?.message?.includes('FIREBASE_SERVICE_ACCOUNT_KEY')
      ? 'Error al leer la factura. Intenta de nuevo.'
      : err.message;
    if (status >= 500) console.error('[api/servicios-publicos/extraer]', err);
    if (facturaRef) await facturaRef.update({ errorExtraccion: message }).catch(() => {});
    return NextResponse.json({ error: message }, { status });
  }
}
