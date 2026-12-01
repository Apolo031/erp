import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/apiAuth';
import { adminBucket, adminDb } from '@/lib/firebase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/servicios-publicos/archivo?id=<facturaId>
// Devuelve el archivo original de una factura. Se sirve desde aquí (y no con
// un enlace de descarga de Storage) porque esos enlaces llevan un token que
// salta las reglas: cualquiera que lo tuviera podría abrir la factura.
export async function GET(request) {
  try {
    await requireAdmin(request);
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Falta el identificador de la factura.' }, { status: 400 });

    const snap = await adminDb.collection('facturasServicios').doc(id).get();
    if (!snap.exists) return NextResponse.json({ error: 'La factura no existe.' }, { status: 404 });
    const { archivo } = snap.data();
    if (!archivo?.path?.startsWith(`servicios-publicos/${id}/`)) {
      return NextResponse.json({ error: 'La factura no tiene archivo.' }, { status: 404 });
    }

    const file = adminBucket.file(archivo.path);
    const [[meta], [bytes]] = await Promise.all([file.getMetadata(), file.download()]);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': meta.contentType || archivo.type || 'application/octet-stream',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(archivo.name || 'factura')}`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    const status = err?.status || 500;
    if (status >= 500) console.error('[api/servicios-publicos/archivo]', err);
    return NextResponse.json({ error: status >= 500 ? 'No se pudo abrir el archivo.' : err.message }, { status });
  }
}
