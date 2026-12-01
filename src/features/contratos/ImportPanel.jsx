'use client';

import { useMemo, useRef, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { formatMoneda } from '@/lib/paises';
import { parseContratosWorkbook } from './importParser';
import { applyImport, planImport } from './importSync';

async function loadAll(name) {
  const snap = await getDocs(collection(db, name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function nombrePersona(p) {
  return `${p.nombres || ''} ${p.apellidos || ''}`.trim();
}

function Stat({ n, label, tone }) {
  return (
    <div className={`imp-stat ${tone || ''}`}>
      <div className="n">{n}</div>
      <div className="l">{label}</div>
    </div>
  );
}

/**
 * Carga del Excel maestro de contratos (archivo o Google Sheets) con vista
 * previa: nada se escribe hasta que el usuario revisa y confirma.
 */
export default function ImportPanel() {
  const { getIdToken } = useAuth();
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState('');
  const [status, setStatus] = useState('idle'); // idle | loading | preview | applying | done
  const [progress, setProgress] = useState('');
  const [error, setError] = useState(null);
  const [state, setState] = useState(null); // { parsed, existentes, plan, fuente }
  const [decProp, setDecProp] = useState({});
  const [eliminarIds, setEliminarIds] = useState(new Set());
  const [resumen, setResumen] = useState(null);

  async function prepare(bytes, fuente) {
    setProgress('Leyendo el Excel…');
    const parsed = parseContratosWorkbook(bytes);
    setProgress('Comparando con la base de datos…');
    const [contratos, propietarios, arrendatarios, inmuebles] = await Promise.all(
      ['contratos', 'propietarios', 'arrendatarios', 'inmuebles'].map(loadAll)
    );
    const existentes = { contratos, propietarios, arrendatarios, inmuebles };
    const plan = planImport(parsed.registros, existentes);
    setDecProp(Object.fromEntries(plan.propietariosPendientes.map((p) => [p.clave, p.sugerido || 'crear'])));
    // Por defecto se borran los contratos que venían del Excel y ya no están;
    // los creados a mano en el ERP (sin número de contrato) quedan sin marcar.
    setEliminarIds(new Set(plan.eliminar.filter((e) => !e.manual).map((e) => e.existente.id)));
    setState({ parsed, existentes, plan, fuente });
    setStatus('preview');
  }

  async function run(fn) {
    setError(null);
    setResumen(null);
    setStatus('loading');
    try {
      await fn();
    } catch (err) {
      setError(err);
      setStatus('idle');
    }
  }

  function importFile() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError({ message: 'Primero selecciona el archivo .xlsx.' });
      return;
    }
    run(async () => prepare(new Uint8Array(await file.arrayBuffer()), `Archivo ${file.name}`));
  }

  function importGoogle() {
    run(async () => {
      setProgress('Descargando la hoja desde Google Drive…');
      const token = await getIdToken();
      const res = await fetch('/api/contratos/fuente-google', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw { message: body.error || `Error ${res.status} al leer Google Drive.`, cuentaServicio: body.cuentaServicio };
      }
      const nombre = decodeURIComponent(res.headers.get('X-Archivo-Nombre') || 'Google Sheets');
      const mod = res.headers.get('X-Archivo-Modificado');
      const fecha = mod ? new Date(mod).toLocaleString('es-CO') : '';
      await prepare(new Uint8Array(await res.arrayBuffer()), `Google Drive · ${nombre}${fecha ? ` (modificado ${fecha})` : ''}`);
    });
  }

  async function apply() {
    setStatus('applying');
    setError(null);
    try {
      const r = await applyImport(state.plan, state.existentes, { propietarios: decProp, eliminarIds, fuente: state.fuente }, setProgress);
      setResumen(r);
      setStatus('done');
      setState(null);
      if (fileRef.current) fileRef.current.value = '';
      setFileName('');
    } catch (err) {
      setError(err);
      setStatus('preview');
    }
  }

  function cancel() {
    setState(null);
    setStatus('idle');
  }

  const propietariosOrdenados = useMemo(
    () => (state ? [...state.existentes.propietarios].sort((a, b) => nombrePersona(a).localeCompare(nombrePersona(b))) : []),
    [state]
  );

  const busy = status === 'loading' || status === 'applying';
  const plan = state?.plan;

  return (
    <div className="card imp">
      <h2>Importar / actualizar contratos</h2>
      <p className="imp-help">
        Sube el Excel maestro de contratos (se leen las hojas <b>COLOMBIA</b>, <b>CHILE</b> y <b>ECUADOR</b>) o actualízalo directo desde Google Drive.
        Cada contrato queda con ocupación, sociedad, grupo, tipo de inmueble, metros², canon al 100%, propietarios (con su % y su canon),
        seguro e incremento. <b>Antes de guardar verás una vista previa</b> con lo que se crea, se actualiza y se elimina.
        Lo que agregues a mano en el ERP (fotos, documentos, fechas, comisión, coordenadas) se conserva.
      </p>

      <div className="imp-actions">
        <label className={`imp-file ${busy ? 'disabled' : ''}`}>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls"
            disabled={busy}
            onChange={(e) => setFileName(e.target.files?.[0]?.name || '')}
          />
          <span className="pick">Seleccionar archivo</span>
          <span className="name">{fileName || 'Ningún archivo seleccionado'}</span>
        </label>
        <button className="btn btn-primary" onClick={importFile} disabled={busy || !fileName}>Importar archivo</button>
        <span className="imp-or">o</span>
        <button className="btn btn-secondary" onClick={importGoogle} disabled={busy}>Actualizar desde Google Sheets</button>
      </div>

      {busy && <div className="imp-progress">{progress}</div>}

      {error && (
        <div className="form-msg error" style={{ marginTop: 14 }}>
          {error.message || String(error)}
          {error.cuentaServicio && (
            <div style={{ fontWeight: 500, marginTop: 6 }}>
              Cuenta de servicio: <code>{error.cuentaServicio}</code>
            </div>
          )}
        </div>
      )}

      {status === 'done' && resumen && (
        <div className="form-msg ok" style={{ marginTop: 14 }}>
          Listo: {resumen.contratosCreados} contratos creados, {resumen.contratosActualizados} actualizados y {resumen.contratosEliminados} eliminados.
          {' '}Además: {resumen.propietariosCreados} propietarios nuevos, {resumen.arrendatariosCreados} arrendatarios nuevos,
          {' '}{resumen.inmueblesCreados} inmuebles nuevos y {resumen.inmueblesActualizados} inmuebles actualizados.
        </div>
      )}

      {plan && status !== 'done' && (
        <div className="imp-preview">
          <div className="imp-source">Fuente: {state.fuente} · {state.parsed.hojas.map((h) => `${h.pais}: ${h.registros}`).join(' · ')}</div>

          <div className="imp-stats">
            <Stat n={plan.crear.length} label="Nuevos" tone="green" />
            <Stat n={plan.actualizar.length} label="Se actualizan" tone="blue" />
            <Stat n={plan.sinCambios.length} label="Sin cambios" />
            <Stat n={eliminarIds.size} label="Se eliminan" tone={eliminarIds.size ? 'red' : ''} />
          </div>

          {state.parsed.avisos.length > 0 && (
            <details className="imp-block">
              <summary>⚠ {state.parsed.avisos.length} avisos del Excel</summary>
              <ul className="imp-list">{state.parsed.avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
            </details>
          )}

          {plan.propietariosPendientes.length > 0 && (
            <div className="imp-block open">
              <div className="imp-block-title">
                Propietarios del Excel que no coinciden con ninguno del ERP ({plan.propietariosPendientes.length})
              </div>
              <p className="imp-hint">
                Elige a qué propietario corresponde cada nombre. El ERP recordará tu elección en las próximas cargas.
              </p>
              <table className="list imp-table">
                <thead><tr><th>Nombre en el Excel</th><th>Contratos</th><th>Corresponde a</th></tr></thead>
                <tbody>
                  {plan.propietariosPendientes.map((p) => (
                    <tr key={p.clave}>
                      <td className="cell-main">{p.nombre}</td>
                      <td>{p.contratos}</td>
                      <td>
                        <select
                          className="imp-select"
                          value={decProp[p.clave] || 'crear'}
                          onChange={(e) => setDecProp((d) => ({ ...d, [p.clave]: e.target.value }))}
                        >
                          <option value="crear">➕ Crear propietario nuevo</option>
                          <option value="ninguno">— Dejar sin vincular</option>
                          {plan.propietariosPendientes.length > 1 && (
                            <optgroup label="Mismo que otro nombre del Excel">
                              {plan.propietariosPendientes
                                .filter((o) => o.clave !== p.clave && !String(decProp[o.clave] || '').startsWith('igual:') && decProp[o.clave] !== 'ninguno')
                                .map((o) => <option key={o.clave} value={`igual:${o.clave}`}>= {o.nombre}</option>)}
                            </optgroup>
                          )}
                          <optgroup label="Propietarios existentes">
                            {propietariosOrdenados.map((o) => (
                              <option key={o.id} value={o.id}>{nombrePersona(o)}{o.id === p.sugerido ? '  (sugerido)' : ''}</option>
                            ))}
                          </optgroup>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {plan.eliminar.length > 0 && (
            <details className="imp-block" open>
              <summary>Contratos del ERP que ya no están en el Excel ({plan.eliminar.length})</summary>
              <p className="imp-hint">Los marcados se eliminan. Su inmueble queda como “Disponible”; propietarios, arrendatarios e inmuebles no se borran.</p>
              <div className="imp-check-actions">
                <button type="button" onClick={() => setEliminarIds(new Set(plan.eliminar.map((e) => e.existente.id)))}>Marcar todos</button>
                <button type="button" onClick={() => setEliminarIds(new Set())}>Desmarcar todos</button>
              </div>
              <ul className="imp-list checks-list">
                {plan.eliminar.map(({ existente: c, manual }) => (
                  <li key={c.id}>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={eliminarIds.has(c.id)}
                        onChange={(e) => setEliminarIds((s) => {
                          const n = new Set(s);
                          if (e.target.checked) n.add(c.id); else n.delete(c.id);
                          return n;
                        })}
                      />
                      <span>
                        <b>{c.numeroContratoOrigen ? `Contrato ${c.numeroContratoOrigen}` : c.codigo || 'Sin número'}</b>
                        {' · '}{c.arrendatarioNombre || 'Sin arrendatario'} · {c.inmuebleLabel || c.direccion || 'Sin dirección'}
                        {manual && <span className="imp-tag">creado en el ERP</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {plan.crear.length > 0 && (
            <details className="imp-block">
              <summary>Nuevos ({plan.crear.length})</summary>
              <ul className="imp-list">
                {plan.crear.map(({ reg }) => (
                  <li key={reg.claveImport}>
                    <b>{reg.numeroContratoOrigen ? `Contrato ${reg.numeroContratoOrigen}` : 'Disponible'}</b> · {reg.municipio} · {reg.direccion}
                    {reg.arrendatarioNombre && ` · ${reg.arrendatarioNombre}`} · {formatMoneda(reg.canon100, reg.pais)}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {plan.actualizar.length > 0 && (
            <details className="imp-block">
              <summary>Se actualizan ({plan.actualizar.length})</summary>
              <ul className="imp-list">
                {plan.actualizar.map(({ reg, cambios }) => (
                  <li key={reg.claveImport}>
                    <b>Contrato {reg.numeroContratoOrigen || reg.direccion}</b> · {reg.arrendatarioNombre || reg.direccion}
                    <span className="imp-changes"> — {cambios.length ? cambios.join(', ') : 'se completan los datos del Excel'}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="actions" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={apply} disabled={busy}>
              {status === 'applying' ? 'Guardando…' : 'Aplicar cambios'}
            </button>
            <button className="btn btn-secondary" onClick={cancel} disabled={busy}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
