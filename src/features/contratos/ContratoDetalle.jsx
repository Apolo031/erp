'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PageHead from '@/components/ui/PageHead';
import Pill from '@/components/ui/Pill';
import FormMsg from '@/components/ui/FormMsg';
import { contratosApi, avisosContrato } from './service';
import { formatDate } from '@/lib/format';
import { formatMoneda, paisDe } from '@/lib/paises';

// Sin Firebase Storage las fotos se guardan dentro del documento (data URL).
// Un documento de Firestore admite máx. 1 MB, así que se comprimen y se
// limita el total por contrato.
const MAX_FOTOS = 6;
const MAX_TOTAL_FOTOS = 750 * 1024;

function compressImage(file, maxSide = 1280, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}

function Item({ label, children }) {
  return (
    <div className="ct-item">
      <div className="ct-label">{label}</div>
      <div className="ct-value">{children || children === 0 ? children : '—'}</div>
    </div>
  );
}

export default function ContratoDetalle({ id }) {
  const router = useRouter();
  const fileRef = useRef(null);
  const [c, setC] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [foto, setFoto] = useState(null);

  useEffect(() => {
    contratosApi.get(id).then((data) => {
      setC(data);
      setLoading(false);
    });
  }, [id]);

  async function addFotos(files) {
    setMsg(null);
    const actuales = c.fotos || [];
    const nuevas = [];
    for (const f of [...files].slice(0, MAX_FOTOS - actuales.length)) {
      if (!f.type.startsWith('image/')) continue;
      nuevas.push(await compressImage(f));
    }
    const fotos = [...actuales, ...nuevas];
    const total = fotos.reduce((a, s) => a + s.length, 0);
    if (total > MAX_TOTAL_FOTOS) {
      setMsg({ type: 'error', text: 'Las fotos superan el espacio disponible para este contrato (~750 KB). Quita alguna o usa imágenes más livianas.' });
      return;
    }
    setBusy(true);
    try {
      await contratosApi.update(id, { fotos });
      setC((x) => ({ ...x, fotos }));
    } catch (err) {
      setMsg({ type: 'error', text: `No se pudieron guardar las fotos: ${err.message}` });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeFoto(i) {
    const fotos = (c.fotos || []).filter((_, idx) => idx !== i);
    await contratosApi.update(id, { fotos });
    setC((x) => ({ ...x, fotos }));
  }

  async function eliminar() {
    const nombre = c.numeroContratoOrigen ? `el contrato ${c.numeroContratoOrigen}` : 'este registro';
    if (!window.confirm(`¿Eliminar ${nombre}? Esta acción no se puede deshacer. (Si sigue en el Excel maestro, volverá a aparecer en la próxima importación.)`)) return;
    await contratosApi.remove(id);
    router.push(`/contratos?pais=${encodeURIComponent(paisDe(c))}`);
  }

  if (loading) return <div className="empty-state">Cargando...</div>;
  if (!c) return <div className="empty-state">Este contrato no existe o fue eliminado. <Link href="/contratos">Volver a contratos</Link></div>;

  const props = c.propietarios || [];
  const sumaPct = props.reduce((a, p) => a + (Number(p.porcentaje) || 0), 0);
  const sumaCanon = props.reduce((a, p) => a + (Number(p.canon) || 0), 0);
  const avisos = avisosContrato(c);
  const fotos = c.fotos || [];
  const titulo = c.numeroContratoOrigen ? `Contrato ${c.numeroContratoOrigen}` : c.estado === 'disponible' ? 'Inmueble disponible' : c.codigo || 'Contrato';

  return (
    <section>
      <PageHead
        title={<>{titulo} <Pill status={c.estado}>{c.estadoLabel}</Pill></>}
        subtitle={[c.direccion || c.inmuebleLabel, c.municipio, c.pais].filter(Boolean).join(' · ')}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary" onClick={() => router.push(`/contratos?pais=${encodeURIComponent(paisDe(c))}`)}>← Volver</button>
            {c.inmuebleId && <Link className="btn btn-secondary" href={`/mapa?inmueble=${c.inmuebleId}`}>📍 Ver en mapa</Link>}
            <Link className="btn btn-secondary" href={`/contratos/${id}/editar`}>Editar datos ERP</Link>
            <button className="btn btn-danger" onClick={eliminar}>Eliminar contrato</button>
          </div>
        }
      />

      {avisos.length > 0 && (
        <div className="ct-alert">⚠ {avisos.join(' ')}</div>
      )}
      <FormMsg text={msg?.text} type={msg?.type} />

      <div className="card">
        <h2>Fotos del inmueble</h2>
        <div className="ct-fotos">
          {fotos.map((src, i) => (
            <div key={i} className="ct-foto">
              <img src={src} alt={`Foto ${i + 1}`} onClick={() => setFoto(src)} />
              <button type="button" onClick={() => removeFoto(i)} title="Quitar foto">×</button>
            </div>
          ))}
          {fotos.length < MAX_FOTOS && (
            <label className={`ct-foto-add ${busy ? 'disabled' : ''}`}>
              <input ref={fileRef} type="file" accept="image/*" multiple disabled={busy} onChange={(e) => addFotos(e.target.files)} />
              {busy ? 'Guardando…' : '+ Agregar foto'}
            </label>
          )}
        </div>
        {c.tieneFotosEnExcel && !fotos.length && <p className="imp-hint" style={{ marginTop: 10 }}>El Excel indica que este inmueble tiene fotos (columna FOTOS = X), pero aún no se han subido al ERP.</p>}
      </div>

      <div className="card">
        <h2>Inmueble</h2>
        <div className="ct-grid">
          <Item label="Dirección">{c.direccion || c.inmuebleLabel}</Item>
          <Item label="Municipio">{c.municipio}</Item>
          <Item label="Tipo de inmueble">{c.tipoInmueble}</Item>
          <Item label="Metros²">{c.metros}</Item>
          <Item label="Ocupación">{c.ocupacion}</Item>
          <Item label="Uso / observaciones">{c.usoObservaciones}</Item>
        </div>
      </div>

      <div className="card">
        <h2>Contrato</h2>
        <div className="ct-grid">
          <Item label="Canon 100%">{formatMoneda(c.canon100 ?? c.canonValor, paisDe(c))}</Item>
          <Item label="Sociedad">{c.sociedad}</Item>
          <Item label="Grupo">{c.grupo}</Item>
          <Item label="Incremento">{c.incrementoTexto || c.incremento}</Item>
          <Item label="Día de incremento">{c.incrementoDia}</Item>
          <Item label="Mes de incremento">{c.incrementoMesNombre}</Item>
          <Item label="Código ERP">{c.codigo}</Item>
          <Item label="Fecha de inicio">{c.fechaInicio ? formatDate(c.fechaInicio) : ''}</Item>
          <Item label="Duración">{c.duracion}</Item>
        </div>
      </div>

      <div className="card">
        <h2>Propietarios ({props.length} {props.length === 1 ? 'dueño' : 'dueños'})</h2>
        {props.length ? (
          <table className="list ct-owners">
            <thead>
              <tr><th>Propietario</th><th className="num">%</th><th className="num">Canon</th><th>Administrado por</th></tr>
            </thead>
            <tbody>
              {props.map((p, i) => (
                <tr key={i}>
                  <td>
                    <span className="cell-main">{i + 1}. {p.nombre}</span>
                    {p.propietarioId
                      ? (p.propietarioNombreErp && p.propietarioNombreErp !== p.nombre && <div className="cell-sub">En el ERP: <Link href={`/propietarios/${p.propietarioId}`}>{p.propietarioNombreErp}</Link></div>)
                      : <div className="cell-sub ct-warn-text">Sin vincular a un propietario del ERP</div>}
                  </td>
                  <td className="num">{p.porcentaje}%</td>
                  <td className="num">{formatMoneda(p.canon, paisDe(c))}</td>
                  <td>{p.administradoPor || '—'}</td>
                </tr>
              ))}
              <tr className="ct-total">
                <td>Total</td>
                <td className={`num ${Math.abs(sumaPct - 100) > 0.5 ? 'ct-warn-text' : ''}`}>{Math.round(sumaPct * 100) / 100}%</td>
                <td className="num">{formatMoneda(sumaCanon, paisDe(c))}</td>
                <td />
              </tr>
            </tbody>
          </table>
        ) : <div className="ct-mute">Sin propietarios registrados.</div>}
      </div>

      <div className="card">
        <h2>Arrendatario</h2>
        <div className="ct-grid">
          <Item label="Nombre">{c.arrendatarioNombre}</Item>
          <Item label="Ficha en el ERP">
            {c.arrendatarioId
              ? <Link href={`/arrendatarios/${c.arrendatarioId}`}>{c.arrendatarioNombreErp || 'Ver ficha'}</Link>
              : ''}
          </Item>
        </div>
      </div>

      <div className="card">
        <h2>Seguro</h2>
        <div className="ct-grid">
          <Item label="Aseguradora">{c.aseguradora}</Item>
          <Item label="Valor asegurado">{c.valorAsegurado ? formatMoneda(c.valorAsegurado, paisDe(c)) : ''}</Item>
          <Item label="Prima antes de IVA">{c.primaAntesIva ? formatMoneda(c.primaAntesIva, paisDe(c)) : ''}</Item>
        </div>
      </div>

      {(c.usoObservaciones || c.notas) && (
        <div className="card">
          <h2>Observaciones</h2>
          {c.usoObservaciones && <p className="ct-p">{c.usoObservaciones}</p>}
          {c.notas && <p className="ct-p">{c.notas}</p>}
        </div>
      )}

      {c.datosOriginales && (
        <details className="card ct-raw">
          <summary>Ver todos los datos originales del Excel{c.importacion?.hoja ? ` (hoja ${c.importacion.hoja}, fila ${c.importacion.filaExcel})` : ''}</summary>
          <table className="list">
            <tbody>
              {Object.entries(c.datosOriginales).map(([k, v]) => (
                <tr key={k}><td className="ct-label" style={{ width: '35%' }}>{k}</td><td>{v}</td></tr>
              ))}
            </tbody>
          </table>
          {c.importacion?.fuente && <p className="imp-hint">Última importación: {c.importacion.fuente}</p>}
        </details>
      )}

      {foto && (
        <div className="ct-lightbox" onClick={() => setFoto(null)}>
          <img src={foto} alt="Foto ampliada" />
        </div>
      )}
    </section>
  );
}
