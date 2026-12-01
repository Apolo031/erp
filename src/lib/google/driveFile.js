import { createSign } from 'node:crypto';

/**
 * Descarga un archivo de Google Drive como .xlsx usando la cuenta de servicio
 * de Firebase (FIREBASE_SERVICE_ACCOUNT_KEY). SOLO servidor.
 *
 * Requisitos (una sola vez):
 *  1. API de Google Drive activada en el proyecto de Google Cloud erp-zc.
 *  2. El archivo compartido (como Lector) con el client_email de la cuenta de servicio.
 *
 * Funciona tanto con un .xlsx subido a Drive como con una hoja nativa de
 * Google Sheets (en ese caso se exporta a .xlsx).
 */

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const GSHEET_MIME = 'application/vnd.google-apps.spreadsheet';

export class DriveError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.status = status;
  }
}

function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new DriveError('Falta la variable de entorno FIREBASE_SERVICE_ACCOUNT_KEY en el servidor.', 500);
  return JSON.parse(raw);
}

export function serviceAccountEmail() {
  try {
    return serviceAccount().client_email || null;
  } catch {
    return null;
  }
}

const b64url = (input) => Buffer.from(input).toString('base64url');

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(sa.private_key).toString('base64url');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new DriveError(`No se pudo autenticar la cuenta de servicio con Google: ${data.error_description || data.error}`, 502);
  return data.access_token;
}

async function driveFetch(url, token, sa) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.ok) return res;
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error?.message || '';
    const reason = body?.error?.errors?.[0]?.reason || body?.error?.details?.[0]?.reason || '';
    if (res.status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(`${reason} ${detail}`)) {
      throw new DriveError('La API de Google Drive no está activada en el proyecto erp-zc. Actívala en Google Cloud Console → APIs y servicios → "Google Drive API" y vuelve a intentar.', 424);
    }
  } catch (err) {
    if (err instanceof DriveError) throw err;
  }
  if (res.status === 404 || res.status === 403) {
    throw new DriveError(`La cuenta de servicio no tiene acceso al archivo. En Google Drive, comparte el archivo como "Lector" con ${sa.client_email}.`, 424);
  }
  throw new DriveError(`Google Drive respondió ${res.status}: ${detail}`, 502);
}

/** @returns {Promise<{ bytes: ArrayBuffer, nombre: string, modificado: string }>} */
export async function downloadDriveFileAsXlsx(fileId) {
  if (!fileId) throw new DriveError('No hay un archivo de Google configurado (CONTRATOS_SHEET_ID).', 500);
  const sa = serviceAccount();
  const token = await accessToken(sa);
  const id = encodeURIComponent(fileId);

  const metaRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${id}?fields=name,mimeType,modifiedTime&supportsAllDrives=true`,
    token,
    sa
  );
  const meta = await metaRes.json();

  let fileRes;
  if (meta.mimeType === GSHEET_MIME) {
    fileRes = await driveFetch(`https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`, token, sa);
  } else if (meta.mimeType === XLSX_MIME) {
    fileRes = await driveFetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, token, sa);
  } else {
    throw new DriveError(`El archivo "${meta.name}" no es un Excel ni una hoja de Google (tipo ${meta.mimeType}).`, 422);
  }

  return { bytes: await fileRes.arrayBuffer(), nombre: meta.name, modificado: meta.modifiedTime };
}
