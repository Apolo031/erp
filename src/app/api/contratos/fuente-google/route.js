import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/apiAuth';
import { downloadDriveFileAsXlsx, serviceAccountEmail } from '@/lib/google/driveFile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Archivo maestro "CONTRATOS GEOLOCALIZACION" en Google Drive. Se puede
// cambiar sin tocar código con la variable de entorno CONTRATOS_SHEET_ID.
const DEFAULT_FILE_ID = '1bWcyFZOuUIkQcr3ghO0rhj2xcw87inrr';

// GET /api/contratos/fuente-google — descarga el Excel maestro desde Drive
// (como .xlsx) para que el navegador lo procese igual que un archivo subido.
// Solo admin. El parseo y la escritura en Firestore ocurren en el cliente,
// con las mismas reglas de seguridad que el resto del módulo.
export async function GET(request) {
  try {
    await requireAdmin(request);
    const fileId = process.env.CONTRATOS_SHEET_ID || DEFAULT_FILE_ID;
    const { bytes, nombre, modificado } = await downloadDriveFileAsXlsx(fileId);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Cache-Control': 'no-store',
        'X-Archivo-Nombre': encodeURIComponent(nombre || ''),
        'X-Archivo-Modificado': modificado || '',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err.message || 'No se pudo leer el archivo de Google.', cuentaServicio: serviceAccountEmail() },
      { status: err.status || 500 }
    );
  }
}
