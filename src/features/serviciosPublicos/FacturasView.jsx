'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useCollection } from '@/hooks/useCollection';
import { useAuth } from '@/context/AuthContext';
import { usePais } from '@/context/PaisContext';
import PageHead from '@/components/ui/PageHead';
import Flag from '@/components/ui/Flag';
import Pill from '@/components/ui/Pill';
import { formatMoneda, paisDe } from '@/lib/paises';
import {
  CATEGORIA_LABEL, COLECCION, MAX_FILE_BYTES, MESES, SERVICIOS, abrirArchivo, crearFactura, eliminarFactura,
  esExtraible, extraerFactura, indexarContratos, normalizarMunicipio, parseNombreFactura, periodoLabel,
} from './service';

const fmtNum = (n) => (n == null ? '—' : Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 }));
const fmtPct = (n) => `${Math.abs(n).toLocaleString('es-CO', { maximumFractionDigits: 1 })}%`;
const AÑOS = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 3 + i);
const ACEPTADOS = (f) => f.type === 'application/pdf' || f.type.startsWith('image/');

let idCounter = 0;
const nextId = () => `f_${Date.now()}_${++idCounter}`;

/** Valor de cada servicio de una factura: el desglose leído por la IA o, si no hay, el total bajo el servicio del archivo. */
function serviciosDe(f) {
  if (f.desglose?.length) return f.desglose.filter((d) => d.valor || d.consumo != null);
  return f.valorTotal ? [{ servicio: f.servicio, valor: f.valorTotal, consumo: null, unidadConsumo: null }] : [];
}

function Variacion({ pct, sube }) {
  if (pct === null || pct === undefined) return <span className="sp-mute">—</span>;
  return <span className={sube ? 'sp-up' : 'sp-down'}>{sube ? '▲' : '▼'} {fmtPct(pct)}</span>;
}

function Barras({ filas, render }) {
  const max = Math.max(1, ...filas.map((f) => f.medida));
  return (
    <div className="sp-barras">
      {filas.map((f) => (
        <div key={f.label} className="sp-barra">
          <div className="label">{f.label}</div>
          <div className="track"><div className="fill" style={{ width: `${(f.medida / max) * 100}%` }} /></div>
          <div className="valor">{render(f)}</div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Subir facturas
// ---------------------------------------------------------------------------
function SubirFacturas({ contratosPorNumero, municipioLabel, pais }) {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [items, setItems] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [progreso, setProgreso] = useState(null);
  const [msg, setMsg] = useState(null);
  const periodo = `${anio}-${String(mes).padStart(2, '0')}`;

  function agregar(fileList) {
    const files = Array.from(fileList || []);
    const rechazados = files.filter((f) => !ACEPTADOS(f)).length;
    const nuevos = files.filter(ACEPTADOS).map((f) => {
      const { contrato, servicio, subunidad } = parseNombreFactura(f.name);
      // En el espacio de un municipio todo es de ese municipio; en la vista
      // general se toma el nombre de la carpeta, si se subió una carpeta.
      const partes = (f.webkitRelativePath || '').split('/');
      const municipio = municipioLabel || (partes.length >= 2 ? partes[partes.length - 2] : '');
      return { id: nextId(), file: f, nombre: f.name, contrato, servicio, subunidad, municipio };
    });
    if (nuevos.length) setItems((prev) => [...prev, ...nuevos]);
    setMsg(rechazados ? { type: 'error', text: `${rechazados} archivo(s) se ignoraron: solo se aceptan PDF o imágenes.` } : null);
  }

  const actualizar = (id, patch) => setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const listos = items.filter((it) => it.contrato.trim());

  async function guardar() {
    if (!listos.length) {
      setMsg({ type: 'error', text: 'Ningún archivo tiene número de contrato.' });
      return;
    }
    setGuardando(true);
    setMsg(null);
    let done = 0;
    const errores = [];
    for (const it of listos) {
      try {
        if (it.file.size > MAX_FILE_BYTES) throw new Error('pesa más de 15 MB');
        const contrato = it.contrato.trim();
        const info = contratosPorNumero.get(contrato);
        await crearFactura({
          file: it.file, contrato, info, servicio: it.servicio, subunidad: it.subunidad.trim(),
          municipio: it.municipio || info?.municipio, periodo, pais,
        });
        setItems((prev) => prev.filter((x) => x.id !== it.id));
      } catch (err) {
        errores.push(`"${it.nombre}": ${err.message}`);
      }
      done += 1;
      setProgreso({ done, total: listos.length });
    }
    setGuardando(false);
    setProgreso(null);
    const ok = listos.length - errores.length;
    setMsg(errores.length
      ? { type: 'error', text: `Se guardaron ${ok} de ${listos.length}. ${errores.join(' · ')}` }
      : { type: 'ok', text: `Listo: ${ok} factura(s) guardada(s) para ${periodoLabel(periodo)}. Ahora puedes leerlas con IA.` });
  }

  return (
    <div className="card">
      <h2>Subir facturas{municipioLabel ? ` — ${municipioLabel}` : ''}</h2>
      <p className="sp-help">
        Sube varios archivos (PDF o imagen) o una carpeta completa. El nombre de cada archivo se usa para adivinar el contrato y el
        servicio (ej. "CONTRATO 194 EPM.pdf").{municipioLabel ? ` Todo lo que subas aquí queda como de ${municipioLabel}.` : ''}{' '}
        <b>Revisa y corrige antes de guardar.</b>
      </p>
      <div className="sp-upload-bar">
        <div className="field"><label>Mes de la factura</label>
          <select value={mes} onChange={(e) => setMes(Number(e.target.value))}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        </div>
        <div className="field"><label>Año</label>
          <select value={anio} onChange={(e) => setAnio(Number(e.target.value))}>{AÑOS.map((a) => <option key={a}>{a}</option>)}</select>
        </div>
        <label className="btn btn-secondary">
          Elegir archivos
          <input type="file" multiple accept="application/pdf,image/*" hidden onChange={(e) => { agregar(e.target.files); e.target.value = ''; }} />
        </label>
        <label className="btn btn-secondary">
          Elegir carpeta
          <input type="file" multiple webkitdirectory="" directory="" hidden onChange={(e) => { agregar(e.target.files); e.target.value = ''; }} />
        </label>
        {items.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => { setItems([]); setMsg(null); }}>Quitar todos</button>}
      </div>

      {items.length > 0 && (
        <>
          <div className="sp-scroll">
            <table className="list sp-table">
              <thead><tr><th>Archivo</th><th>Municipio</th><th>Contrato</th><th>¿De quién es?</th><th>Servicio</th><th>Subunidad</th><th /></tr></thead>
              <tbody>
                {items.map((it) => {
                  const info = it.contrato.trim() ? contratosPorNumero.get(it.contrato.trim()) : null;
                  return (
                    <tr key={it.id}>
                      <td className="sp-small">{it.nombre}</td>
                      <td className="sp-small">{it.municipio || '—'}</td>
                      <td>
                        <input className={`sp-input sp-input-num${it.contrato && !info ? ' error' : ''}`} value={it.contrato} placeholder="?"
                          onChange={(e) => actualizar(it.id, { contrato: e.target.value.replace(/[^\d]/g, '') })} />
                      </td>
                      <td className={`sp-small${info ? '' : ' sp-error'}`}>
                        {!it.contrato.trim() ? 'Falta el contrato' : info ? `${info.propietario || '—'} · ${info.direccion}` : 'No existe ese contrato en el ERP'}
                      </td>
                      <td>
                        <select className="sp-input" value={it.servicio} onChange={(e) => actualizar(it.id, { servicio: e.target.value })}>
                          {SERVICIOS.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td><input className="sp-input" value={it.subunidad} placeholder="—" onChange={(e) => actualizar(it.id, { subunidad: e.target.value })} /></td>
                      <td><button type="button" className="btn btn-secondary btn-sm" onClick={() => setItems((p) => p.filter((x) => x.id !== it.id))}>Quitar</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando || !listos.length}>
            {guardando ? `Guardando… (${progreso?.done || 0}/${progreso?.total || listos.length})` : `Guardar ${listos.length} factura(s) de ${periodoLabel(periodo)}`}
          </button>
        </>
      )}
      {msg && <div className={`form-msg ${msg.type}`} style={{ marginTop: 12 }}>{msg.text}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detalle de una factura (lo que leyó la IA)
// ---------------------------------------------------------------------------
function DetalleFactura({ f, info, pais, onClose, onVer }) {
  const money = (v) => (v == null ? '—' : formatMoneda(v, pais));
  return (
    <div className="sp-modal" onClick={onClose}>
      <div className="sp-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sp-modal-head">
          <div>
            <h2>Contrato {f.contrato} · {periodoLabel(f.periodo)}</h2>
            <p>{info ? `${info.propietario || '—'} · ${info.direccion}` : 'Contrato no encontrado en el ERP'}</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onVer}>Ver original</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Cerrar</button>
          </div>
        </div>

        {!f.extraido ? (
          <div className="empty-state">Esta factura todavía no se ha leído con IA.</div>
        ) : (
          <>
            {f.alertas?.length > 0 && (
              <div className="sp-alertas">
                {f.alertas.map((a, i) => <div key={i} className={`sp-alerta${a.grave ? ' grave' : ''}`}>⚠ {a.mensaje}</div>)}
              </div>
            )}
            <div className="ct-grid" style={{ marginBottom: 18 }}>
              <div><div className="ct-label">Empresa</div><div className="ct-value">{f.empresa || '—'}{f.nitEmpresa ? ` · NIT ${f.nitEmpresa}` : ''}</div></div>
              <div><div className="ct-label">Cuenta / NIC</div><div className="ct-value">{f.numeroCuenta || '—'}</div></div>
              <div><div className="ct-label">Factura</div><div className="ct-value">{f.numeroFactura || '—'}</div></div>
              <div><div className="ct-label">Periodo facturado</div><div className="ct-value">{f.periodoFacturado || '—'}</div></div>
              <div><div className="ct-label">Vence</div><div className="ct-value">{f.fechaVencimiento || '—'}{f.fechaSuspension ? ` · suspensión ${f.fechaSuspension}` : ''}</div></div>
              <div><div className="ct-label">Clase de uso / estrato</div><div className="ct-value">{[f.claseUso, f.estrato].filter(Boolean).join(' · ') || '—'}</div></div>
              <div><div className="ct-label">Dirección en la factura</div><div className="ct-value">{f.direccionFactura || '—'}</div></div>
              <div><div className="ct-label">Confianza de la lectura</div><div className="ct-value">{f.confianzaExtraccion || '—'}</div></div>
              <div><div className="ct-label">Total a pagar</div><div className="ct-value">{money(f.valorTotal)}</div></div>
            </div>

            {(f.desglose || []).map((d, i) => (
              <div key={i} className="sp-servicio">
                <div className="sp-servicio-head">
                  <b>{d.servicio}</b>
                  <span>
                    {d.consumo != null && `${fmtNum(d.consumo)} ${d.unidadConsumo || ''}`}
                    {d.valorUnitario != null && ` · ${money(d.valorUnitario)}/${d.unidadConsumo || 'u'}`}
                    {d.consumoPromedio != null && ` · promedio ${fmtNum(d.consumoPromedio)}`}
                    {d.lecturaAnterior != null && d.lecturaActual != null && ` · lecturas ${fmtNum(d.lecturaAnterior)} → ${fmtNum(d.lecturaActual)}`}
                  </span>
                  <b>{money(d.valor)}</b>
                </div>
                {d.items?.length > 0 && (
                  <table className="list sp-items">
                    <tbody>
                      {d.items.map((it, j) => (
                        <tr key={j}><td>{it.concepto}</td><td><span className={`sp-cat cat-${it.categoria}`}>{CATEGORIA_LABEL[it.categoria] || it.categoria}</span></td><td className="num">{money(it.valor)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
            {f.itemsGenerales?.length > 0 && (
              <div className="sp-servicio">
                <div className="sp-servicio-head"><b>Otros cobros</b><span /><b /></div>
                <table className="list sp-items">
                  <tbody>
                    {f.itemsGenerales.map((it, j) => (
                      <tr key={j}><td>{it.concepto}</td><td><span className={`sp-cat cat-${it.categoria}`}>{CATEGORIA_LABEL[it.categoria] || it.categoria}</span></td><td className="num">{money(it.valor)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {f.extraccion?.calidad?.campos_dudosos?.length > 0 && (
              <p className="sp-help">Campos dudosos: {f.extraccion.calidad.campos_dudosos.map((c) => `${c.campo} (${c.motivo})`).join('; ')}</p>
            )}
            {f.modeloExtraccion && <p className="sp-help">Leída con {f.modeloExtraccion}.</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vista principal
// ---------------------------------------------------------------------------
export default function FacturasView({ municipioKey = null, municipioLabel = null }) {
  const { getIdToken } = useAuth();
  const { pais } = usePais();
  const money = (v) => formatMoneda(v, pais);
  const { items: todas, loading } = useCollection(COLECCION, { orderByField: null });
  const { items: contratos } = useCollection('contratos');

  const [extrayendoId, setExtrayendoId] = useState(null);
  const [lote, setLote] = useState(null); // { tipo: 'extraer'|'borrar', done, total }
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState(null);
  const [fPeriodo, setFPeriodo] = useState('');
  const [fMunicipio, setFMunicipio] = useState('');
  const [fServicio, setFServicio] = useState('');
  const [fBusqueda, setFBusqueda] = useState('');

  const contratosPorNumero = useMemo(() => indexarContratos(contratos.filter((c) => paisDe(c) === pais)), [contratos, pais]);

  // Facturas de este espacio: país activo y, si aplica, el municipio.
  const delEspacio = useMemo(() => todas.filter((f) => paisDe(f) === pais && (!municipioKey || normalizarMunicipio(f.municipio) === municipioKey)), [todas, pais, municipioKey]);

  const periodos = useMemo(() => [...new Set(delEspacio.map((f) => f.periodo))].sort().reverse(), [delEspacio]);
  const municipiosOpciones = useMemo(() => {
    const map = new Map();
    delEspacio.forEach((f) => { const k = normalizarMunicipio(f.municipio); if (k && !map.has(k)) map.set(k, f.municipio); });
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [delEspacio]);

  // Sin filtro de periodo: base de los consolidados mes a mes.
  const sinPeriodo = useMemo(() => {
    const q = fBusqueda.trim().toLowerCase();
    return delEspacio.filter((f) => {
      if (!municipioKey && fMunicipio && normalizarMunicipio(f.municipio) !== fMunicipio) return false;
      if (fServicio && f.servicio !== fServicio && !f.desglose?.some((d) => d.servicio === fServicio)) return false;
      if (q) {
        const info = contratosPorNumero.get(f.contrato);
        const hay = `${f.contrato} ${info?.propietario || ''} ${info?.direccion || ''} ${info?.arrendatario || ''} ${f.municipio || ''} ${f.empresa || ''} ${f.numeroCuenta || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [delEspacio, municipioKey, fMunicipio, fServicio, fBusqueda, contratosPorNumero]);

  const filtradas = useMemo(() => sinPeriodo
    .filter((f) => !fPeriodo || f.periodo === fPeriodo)
    .sort((a, b) => b.periodo.localeCompare(a.periodo) || (a.municipio || '').localeCompare(b.municipio || '', 'es') || Number(a.contrato) - Number(b.contrato)), [sinPeriodo, fPeriodo]);

  const resumenGasto = useMemo(() => {
    const porServicio = {};
    filtradas.forEach((f) => serviciosDe(f).forEach((d) => { if (d.valor) porServicio[d.servicio] = (porServicio[d.servicio] || 0) + d.valor; }));
    return {
      total: filtradas.reduce((s, f) => s + (f.valorTotal || 0), 0),
      conDatos: filtradas.filter((f) => f.extraido).length,
      filas: Object.entries(porServicio).sort((a, b) => b[1] - a[1]).map(([label, valor]) => ({ label, medida: valor, valor })),
    };
  }, [filtradas]);

  const resumenConsumo = useMemo(() => {
    const por = {};
    filtradas.forEach((f) => f.desglose?.forEach((d) => {
      if (d.consumo == null || !d.unidadConsumo) return;
      const k = `${d.servicio}|${d.unidadConsumo}`;
      por[k] ||= { label: d.servicio, unidad: d.unidadConsumo, consumo: 0, valor: 0 };
      por[k].consumo += d.consumo;
      por[k].valor += d.valor || 0;
    }));
    return Object.values(por).map((r) => ({ ...r, medida: r.consumo, precio: r.consumo ? r.valor / r.consumo : null })).sort((a, b) => b.consumo - a.consumo);
  }, [filtradas]);

  const mensual = useMemo(() => {
    const por = {};
    sinPeriodo.forEach((f) => { if (f.valorTotal) por[f.periodo] = (por[f.periodo] || 0) + f.valorTotal; });
    const ps = Object.keys(por).sort();
    return ps.map((p, i) => {
      const anterior = i ? por[ps[i - 1]] : null;
      return { periodo: p, valor: por[p], anterior, pct: anterior ? ((por[p] - anterior) / anterior) * 100 : null, sube: anterior !== null && por[p] > anterior };
    });
  }, [sinPeriodo]);
  const promedioMensual = mensual.length ? mensual.reduce((s, m) => s + m.valor, 0) / mensual.length : 0;
  const mesMayor = mensual.length ? mensual.reduce((a, m) => (m.valor > a.valor ? m : a), mensual[0]) : null;

  const porServicioMes = useMemo(() => {
    const por = {};
    sinPeriodo.forEach((f) => {
      por[f.periodo] ||= {};
      serviciosDe(f).forEach((d) => {
        if (!d.valor && d.consumo == null) return;
        por[f.periodo][d.servicio] ||= { valor: 0, consumo: 0, unidad: d.unidadConsumo, valorConConsumo: 0 };
        const b = por[f.periodo][d.servicio];
        b.valor += d.valor || 0;
        if (d.consumo != null) { b.consumo += d.consumo; b.valorConConsumo += d.valor || 0; }
      });
    });
    const ps = Object.keys(por).sort();
    const servicios = [...new Set(Object.values(por).flatMap((b) => Object.keys(b)))].sort((a, b) => a.localeCompare(b, 'es'));
    const filas = servicios.map((servicio) => {
      const celdas = ps.map((p) => {
        const b = por[p][servicio];
        return { valor: b?.valor || 0, consumo: b?.consumo || 0, unidad: b?.unidad, precio: b?.consumo ? b.valorConConsumo / b.consumo : null };
      });
      const u = celdas[celdas.length - 1];
      const a = celdas.length > 1 ? celdas[celdas.length - 2] : null;
      return {
        servicio, celdas, unidad: celdas.map((c) => c.unidad).find(Boolean) || '',
        pctValor: a?.valor ? ((u.valor - a.valor) / a.valor) * 100 : null,
        pctConsumo: a?.consumo ? ((u.consumo - a.consumo) / a.consumo) * 100 : null,
        pctPrecio: a?.precio && u.precio ? ((u.precio - a.precio) / a.precio) * 100 : null,
      };
    });
    return { periodos: ps, filas };
  }, [sinPeriodo]);
  const servicioMayorAlza = porServicioMes.filas.filter((f) => f.pctValor > 0).sort((a, b) => b.pctValor - a.pctValor)[0] || null;

  const topContratos = useMemo(() => {
    const por = {};
    sinPeriodo.forEach((f) => {
      if (!f.contrato) return;
      por[f.contrato] ||= { total: 0, facturas: 0, porPeriodo: {} };
      por[f.contrato].total += f.valorTotal || 0;
      por[f.contrato].facturas += 1;
      por[f.contrato].porPeriodo[f.periodo] = (por[f.contrato].porPeriodo[f.periodo] || 0) + (f.valorTotal || 0);
    });
    const ps = [...new Set(sinPeriodo.map((f) => f.periodo))].sort();
    const [ant, ult] = [ps[ps.length - 2], ps[ps.length - 1]];
    return Object.entries(por).map(([contrato, v]) => {
      const ultimo = v.porPeriodo[ult] || 0;
      const anterior = ant ? v.porPeriodo[ant] || 0 : null;
      return { contrato, ...v, ultimo, pct: anterior ? ((ultimo - anterior) / anterior) * 100 : null, sube: anterior !== null && ultimo > anterior };
    }).sort((a, b) => b.total - a.total).slice(0, 10);
  }, [sinPeriodo]);

  // Alertas: las de cada factura (mora, reconexión, sumas que no cuadran…) y
  // los picos: un servicio de un contrato que en su último mes supera en más
  // del 15 % el promedio de sus 3 meses anteriores (en consumo o, si no hay
  // consumo, en valor).
  const alertas = useMemo(() => {
    const out = [];
    delEspacio.forEach((f) => (f.alertas || []).forEach((a) => out.push({ ...a, f })));
    const hist = {};
    delEspacio.forEach((f) => serviciosDe(f).forEach((d) => {
      const k = `${f.contrato}|${d.servicio}`;
      hist[k] ||= {};
      hist[k][f.periodo] ||= { consumo: 0, valor: 0, unidad: d.unidadConsumo, f, tieneConsumo: false };
      const h = hist[k][f.periodo];
      if (d.consumo != null) { h.consumo += d.consumo; h.tieneConsumo = true; }
      h.valor += d.valor || 0;
    }));
    Object.entries(hist).forEach(([k, porPeriodo]) => {
      const ps = Object.keys(porPeriodo).sort();
      if (ps.length < 2) return;
      const ultimo = porPeriodo[ps[ps.length - 1]];
      const previos = ps.slice(-4, -1).map((p) => porPeriodo[p]);
      const usarConsumo = ultimo.tieneConsumo && previos.every((p) => p.tieneConsumo);
      const medida = (x) => (usarConsumo ? x.consumo : x.valor);
      const prom = previos.reduce((s, x) => s + medida(x), 0) / previos.length;
      if (prom > 0 && medida(ultimo) > prom * 1.15) {
        const [contrato, servicio] = k.split('|');
        const pct = ((medida(ultimo) - prom) / prom) * 100;
        out.push({
          tipo: 'pico_historico', grave: pct > 30, f: ultimo.f,
          mensaje: `Contrato ${contrato} · ${servicio}: ${periodoLabel(ps[ps.length - 1])} ${usarConsumo ? `consumió ${fmtNum(medida(ultimo))} ${ultimo.unidad || ''}` : `costó ${money(medida(ultimo))}`}, ${fmtPct(pct)} más que el promedio de los ${previos.length} mes(es) anteriores.`,
        });
      }
    });
    return out.sort((a, b) => Number(b.grave) - Number(a.grave) || b.f.periodo.localeCompare(a.f.periodo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delEspacio, pais]);

  const pendientes = delEspacio.filter((f) => !f.extraido && esExtraible(f.archivo));

  async function extraerUna(f) {
    setExtrayendoId(f.id);
    setError(null);
    try { await extraerFactura(f.id, getIdToken); } catch (err) { setError(`Contrato ${f.contrato}: ${err.message}`); }
    setExtrayendoId(null);
  }

  async function extraerPendientes() {
    const lista = [...pendientes];
    setError(null);
    setLote({ tipo: 'extraer', done: 0, total: lista.length });
    let fallos = 0;
    for (let i = 0; i < lista.length; i += 1) {
      try { await extraerFactura(lista[i].id, getIdToken); } catch { fallos += 1; }
      setLote({ tipo: 'extraer', done: i + 1, total: lista.length });
    }
    setLote(null);
    if (fallos) setError(`${fallos} factura(s) no se pudieron leer; aparecen con "⚠ Reintentar".`);
  }

  async function eliminarUna(f) {
    if (!window.confirm(`¿Eliminar la factura del contrato ${f.contrato} (${periodoLabel(f.periodo)}) y su archivo? No se puede deshacer.`)) return;
    await eliminarFactura(f);
  }

  async function eliminarTodas() {
    const total = delEspacio.length;
    if (!total || !window.confirm(`¿Eliminar las ${total} facturas ${municipioLabel ? `de ${municipioLabel}` : `de ${pais} (todos los municipios)`} y sus archivos? No se puede deshacer.`)) return;
    setLote({ tipo: 'borrar', done: 0, total });
    for (let i = 0; i < delEspacio.length; i += 1) {
      await eliminarFactura(delEspacio[i]).catch(() => {});
      setLote({ tipo: 'borrar', done: i + 1, total });
    }
    setLote(null);
  }

  async function ver(f) {
    setError(null);
    try { await abrirArchivo(f.id, getIdToken); } catch (err) { setError(err.message); }
  }

  async function exportarExcel() {
    const XLSX = await import('xlsx');
    const rows = [];
    filtradas.forEach((f) => {
      const info = contratosPorNumero.get(f.contrato);
      const base = {
        País: pais, Periodo: periodoLabel(f.periodo), Contrato: f.contrato, Propietario: info?.propietario || '',
        Arrendatario: info?.arrendatario || '', Dirección: info?.direccion || '', Municipio: f.municipio || info?.municipio || '',
        Subunidad: f.subunidad || '', Empresa: f.empresa || '', 'Cuenta/NIC': f.numeroCuenta || '', 'Número factura': f.numeroFactura || '',
        'Periodo facturado': f.periodoFacturado || '', Vence: f.fechaVencimiento || '', 'Total factura': f.valorTotal ?? '',
        Confianza: f.confianzaExtraccion || '', Alertas: (f.alertas || []).map((a) => a.mensaje).join(' | '), Archivo: f.archivo?.name || '',
      };
      const servicios = serviciosDe(f);
      if (servicios.length) servicios.forEach((d) => rows.push({ ...base, Servicio: d.servicio, Consumo: d.consumo ?? '', Unidad: d.unidadConsumo || '', 'Valor del servicio': d.valor ?? '', 'Tarifa por unidad': d.valorUnitario ?? '' }));
      else rows.push({ ...base, Servicio: f.servicio });
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Facturas');
    const suf = municipioLabel ? `-${municipioLabel.toLowerCase().replace(/\s+/g, '-')}` : '';
    XLSX.writeFile(wb, `servicios-publicos-${pais.toLowerCase()}${suf}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const ocupado = !!lote;

  return (
    <section>
      <Link href="/servicios-publicos" className="sp-back">← Elegir otro municipio</Link>
      <PageHead
        title={<span className="title-pais">Servicios públicos · <Flag pais={pais} size={22} /> {municipioLabel || 'Todos los municipios'}</span>}
        subtitle={`Energía, agua, gas y demás servicios por contrato — ${pais}`}
      />

      <div className="sp-kpis">
        <div className="sp-kpi"><span>Facturas cargadas</span><b>{delEspacio.length}</b></div>
        <div className="sp-kpi"><span>Gasto (filtro actual)</span><b>{money(resumenGasto.total)}</b></div>
        <div className="sp-kpi"><span>Promedio mensual</span><b>{money(promedioMensual)}</b></div>
        <div className="sp-kpi"><span>Proyección anual</span><b>{money(promedioMensual * 12)}</b></div>
        {mesMayor && <div className="sp-kpi"><span>Mes de mayor gasto</span><b className="small">{periodoLabel(mesMayor.periodo)}</b></div>}
        {servicioMayorAlza && <div className="sp-kpi warn"><span>Servicio con mayor alza</span><b className="small">{servicioMayorAlza.servicio} ▲ {fmtPct(servicioMayorAlza.pctValor)}</b></div>}
      </div>

      {error && <div className="form-msg error" style={{ marginBottom: 14 }}>{error}</div>}

      <SubirFacturas contratosPorNumero={contratosPorNumero} municipioLabel={municipioLabel} pais={pais} />

      {pendientes.length > 0 && (
        <div className="card sp-todos">
          <div>
            <h2>Leer facturas con IA</h2>
            <p>Claude lee cada factura (PDF o imagen) y saca el valor, el consumo, la tarifa, las fechas y cada cobro clasificado. Hay <b>{pendientes.length}</b> sin leer.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={extraerPendientes} disabled={ocupado}>
            {lote?.tipo === 'extraer' ? `Leyendo… (${lote.done}/${lote.total})` : `Leer ${pendientes.length} factura(s)`}
          </button>
        </div>
      )}

      {alertas.length > 0 && (
        <div className="card">
          <div className="sp-card-head"><h2>Alertas</h2><span className="sp-hint">{alertas.length}</span></div>
          <div className="sp-alertas">
            {alertas.slice(0, 30).map((a, i) => (
              <button key={i} type="button" className={`sp-alerta${a.grave ? ' grave' : ''}`} onClick={() => setDetalle(a.f)}>
                ⚠ {a.tipo === 'pico_historico' ? a.mensaje : `Contrato ${a.f.contrato} (${periodoLabel(a.f.periodo)}): ${a.mensaje}`}
              </button>
            ))}
          </div>
          {alertas.length > 30 && <p className="sp-help">Se muestran las primeras 30.</p>}
        </div>
      )}

      {mensual.length > 0 && (
        <div className="card">
          <h2>Consolidado mensual</h2>
          {mensual[mensual.length - 1].sube && (
            <div className="ct-alert">
              ▲ El gasto de {periodoLabel(mensual[mensual.length - 1].periodo)} ({money(mensual[mensual.length - 1].valor)}) es {fmtPct(mensual[mensual.length - 1].pct)} mayor que el del mes anterior ({money(mensual[mensual.length - 1].anterior)}).
            </div>
          )}
          <table className="list sp-table">
            <thead><tr><th>Mes</th><th className="num">Gasto total</th><th className="num">Vs. mes anterior</th></tr></thead>
            <tbody>
              {[...mensual].reverse().map((m) => (
                <tr key={m.periodo}><td className="cell-main">{periodoLabel(m.periodo)}</td><td className="num">{money(m.valor)}</td><td className="num"><Variacion pct={m.pct} sube={m.sube} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {resumenGasto.filas.length > 0 && (
        <div className="card">
          <h2>Gasto por servicio</h2>
          <Barras filas={resumenGasto.filas} render={(f) => <b>{money(f.valor)}</b>} />
          <p className="sp-help">Sobre {resumenGasto.conDatos} de {filtradas.length} facturas del filtro actual que ya se leyeron con IA.</p>
        </div>
      )}

      {resumenConsumo.length > 0 && (
        <div className="card">
          <h2>Consumo por servicio</h2>
          <Barras filas={resumenConsumo.map((r) => ({ ...r, label: `${r.label} (${r.unidad})` }))} render={(r) => <><b>{fmtNum(r.consumo)} {r.unidad}</b>{r.precio ? <span className="sp-mute"> · {money(r.precio)}/{r.unidad}</span> : null}</>} />
          <p className="sp-help">Consumo físico de cada servicio en el filtro actual, con el valor promedio pagado por unidad.</p>
        </div>
      )}

      {porServicioMes.filas.length > 0 && porServicioMes.periodos.length > 1 && (
        <div className="card">
          <h2>Gasto, consumo y tarifa por servicio — mes a mes</h2>
          <p className="sp-help">Separa si un gasto sube porque se consume más o porque subió la tarifa del operador.</p>
          <div className="sp-scroll">
            <table className="list sp-table">
              <thead>
                <tr><th>Servicio</th>{porServicioMes.periodos.map((p) => <th key={p} className="num">{periodoLabel(p)}</th>)}<th className="num">Var. gasto</th><th className="num">Var. consumo</th><th className="num">Var. tarifa</th></tr>
              </thead>
              <tbody>
                {porServicioMes.filas.map((f) => (
                  <tr key={f.servicio}>
                    <td className="cell-main">{f.servicio}{f.unidad ? <span className="sp-mute"> ({f.unidad})</span> : null}</td>
                    {f.celdas.map((c, i) => (
                      <td key={i} className="num">
                        {c.valor ? money(c.valor) : '—'}
                        {c.consumo ? <div className="sp-mute sp-small">{fmtNum(c.consumo)} {f.unidad}{c.precio ? ` · ${money(c.precio)}/${f.unidad}` : ''}</div> : null}
                      </td>
                    ))}
                    <td className="num"><Variacion pct={f.pctValor} sube={f.pctValor > 0} /></td>
                    <td className="num"><Variacion pct={f.pctConsumo} sube={f.pctConsumo > 0} /></td>
                    <td className="num"><Variacion pct={f.pctPrecio} sube={f.pctPrecio > 0} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {topContratos.length > 0 && (
        <div className="card">
          <h2>Top contratos por gasto</h2>
          <p className="sp-help">Los 10 contratos con mayor gasto acumulado en el filtro actual.</p>
          <table className="list sp-table">
            <thead><tr><th>Contrato</th><th>Propietario / dirección</th><th className="num">Facturas</th><th className="num">Gasto total</th><th className="num">Último mes</th><th className="num">Variación</th></tr></thead>
            <tbody>
              {topContratos.map((c) => {
                const info = contratosPorNumero.get(c.contrato);
                return (
                  <tr key={c.contrato}>
                    <td>{info ? <Link href={`/contratos/${info.id}`}>{c.contrato}</Link> : c.contrato}</td>
                    <td>{info ? `${info.propietario || '—'} · ${info.direccion}` : '—'}</td>
                    <td className="num">{c.facturas}</td>
                    <td className="num"><b>{money(c.total)}</b></td>
                    <td className="num">{c.ultimo ? money(c.ultimo) : '—'}</td>
                    <td className="num"><Variacion pct={c.pct} sube={c.sube} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="card ct-filters">
        <div className="ct-filters-head">
          <h2>Filtros</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFPeriodo(''); setFMunicipio(''); setFServicio(''); setFBusqueda(''); }}>Limpiar filtros</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={exportarExcel} disabled={!filtradas.length}>⭳ Descargar Excel</button>
          </div>
        </div>
        <div className="sp-filtros">
          <div className="field"><label>Periodo</label>
            <select value={fPeriodo} onChange={(e) => setFPeriodo(e.target.value)}><option value="">Todos</option>{periodos.map((p) => <option key={p} value={p}>{periodoLabel(p)}</option>)}</select>
          </div>
          {!municipioKey && (
            <div className="field"><label>Municipio</label>
              <select value={fMunicipio} onChange={(e) => setFMunicipio(e.target.value)}><option value="">Todos</option>{municipiosOpciones.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </div>
          )}
          <div className="field"><label>Servicio</label>
            <select value={fServicio} onChange={(e) => setFServicio(e.target.value)}><option value="">Todos</option>{SERVICIOS.map((s) => <option key={s}>{s}</option>)}</select>
          </div>
          <div className="field ct-search"><label>Buscar contrato / propietario / dirección / empresa / NIC</label>
            <input value={fBusqueda} onChange={(e) => setFBusqueda(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="sp-card-head">
          <h2>Facturas</h2>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span className="sp-hint">{filtradas.length} registro(s)</span>
            {delEspacio.length > 0 && (
              <button type="button" className="btn btn-danger btn-sm" onClick={eliminarTodas} disabled={ocupado}>
                {lote?.tipo === 'borrar' ? `Eliminando… (${lote.done}/${lote.total})` : `Eliminar todas (${delEspacio.length})`}
              </button>
            )}
          </div>
        </div>
        {loading ? (
          <div className="empty-state">Cargando…</div>
        ) : !delEspacio.length ? (
          <div className="empty-state">Aún no hay facturas cargadas aquí. Súbelas arriba para empezar.</div>
        ) : !filtradas.length ? (
          <div className="empty-state">Ninguna factura coincide con los filtros.</div>
        ) : (
          <div className="sp-scroll">
            <table className="list sp-table">
              <thead><tr><th>Periodo</th><th>Contrato</th><th>Propietario / dirección</th><th>Municipio</th><th>Servicio</th><th className="num">Valor</th><th className="num">Consumo</th><th>Vence</th><th /></tr></thead>
              <tbody>
                {filtradas.map((f) => {
                  const info = contratosPorNumero.get(f.contrato);
                  const servicios = serviciosDe(f);
                  const leyendo = extrayendoId === f.id;
                  const graves = (f.alertas || []).filter((a) => a.grave).length;
                  return (
                    <tr key={f.id}>
                      <td>{periodoLabel(f.periodo)}</td>
                      <td>
                        {info ? <Link href={`/contratos/${info.id}`}>{f.contrato}</Link> : f.contrato}
                        {graves > 0 && <span className="ct-warn" title={(f.alertas || []).map((a) => a.mensaje).join('\n')}>⚠</span>}
                      </td>
                      <td>{info ? `${info.propietario || '—'} · ${info.direccion}` : <span className="sp-error">Contrato no encontrado</span>}</td>
                      <td>{f.municipio || info?.municipio || '—'}</td>
                      <td className="sp-small">
                        {servicios.length > 1 ? servicios.map((d, i) => <div key={i}>{d.servicio}</div>) : (servicios[0]?.servicio || f.servicio)}
                        {f.empresa && <div className="sp-mute">{f.empresa}</div>}
                        {f.subunidad && <div className="sp-mute">{f.subunidad}</div>}
                      </td>
                      <td className="num sp-small">
                        {servicios.length > 1 && servicios.map((d, i) => <div key={i}>{d.valor ? money(d.valor) : '—'}</div>)}
                        <div className={servicios.length > 1 ? 'sp-total' : ''}>{f.valorTotal != null ? money(f.valorTotal) : '—'}</div>
                      </td>
                      <td className="num sp-small">{servicios.length ? servicios.map((d, i) => <div key={i}>{d.consumo != null ? `${fmtNum(d.consumo)} ${d.unidadConsumo || ''}` : '—'}</div>) : '—'}</td>
                      <td className="sp-small">{f.fechaVencimiento || '—'}</td>
                      <td>
                        <div className="sp-acciones">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => ver(f)}>Ver</button>
                          {f.extraido && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDetalle(f)}>Detalle</button>}
                          {esExtraible(f.archivo) && (
                            <button type="button" className={`btn btn-secondary btn-sm${f.errorExtraccion ? ' sp-btn-error' : ''}`} title={f.errorExtraccion || undefined}
                              onClick={() => extraerUna(f)} disabled={leyendo || ocupado}>
                              {leyendo ? 'Leyendo…' : f.errorExtraccion ? '⚠ Reintentar' : f.extraido ? 'Releer' : 'Leer con IA'}
                            </button>
                          )}
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => eliminarUna(f)} disabled={ocupado}>Eliminar</button>
                        </div>
                        {f.extraido && f.confianzaExtraccion && f.confianzaExtraccion !== 'Alta' && <Pill status="pendiente">Confianza {f.confianzaExtraccion.toLowerCase()}</Pill>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detalle && (
        <DetalleFactura
          f={todas.find((x) => x.id === detalle.id) || detalle}
          info={contratosPorNumero.get(detalle.contrato)}
          pais={pais}
          onClose={() => setDetalle(null)}
          onVer={() => ver(detalle)}
        />
      )}
    </section>
  );
}
