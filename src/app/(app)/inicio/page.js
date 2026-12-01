'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useCollection } from '@/hooks/useCollection';
import { useAuth } from '@/context/AuthContext';
import { usePais } from '@/context/PaisContext';
import Flag from '@/components/ui/Flag';
import { PAISES, formatMoneda, paisDe } from '@/lib/paises';
import { vinculosPorPais } from '@/lib/porPais';

function resumenPais(pais, { contratos, inmuebles, propietarios }) {
  const cs = contratos.filter((c) => paisDe(c) === pais);
  const inm = inmuebles.filter((i) => paisDe(i) === pais);
  const activos = cs.filter((c) => c.estado === 'activo');
  const v = vinculosPorPais(pais, { contratos, inmuebles });
  return {
    contratosActivos: activos.length,
    inmuebles: inm.length,
    disponibles: inm.filter((i) => i.estado === 'disponible').length,
    propietarios: propietarios.filter((p) => v.tienePropietario(p.id)).length,
    municipios: new Set([...cs.map((c) => c.municipio), ...inm.map((i) => i.ciudad)].filter(Boolean)).size,
    canon: activos.reduce((a, c) => a + (Number(c.canon100 ?? c.canonValor) || 0), 0),
    vacio: !cs.length && !inm.length,
  };
}

export default function InicioPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { pais: paisActivo, setPais } = usePais();
  const { items: contratos, loading: l1 } = useCollection('contratos');
  const { items: inmuebles, loading: l2 } = useCollection('inmuebles');
  const { items: propietarios, loading: l3 } = useCollection('propietarios');
  const loading = l1 || l2 || l3;

  const resumen = useMemo(
    () => Object.fromEntries(PAISES.map((p) => [p.value, resumenPais(p.value, { contratos, inmuebles, propietarios })])),
    [contratos, inmuebles, propietarios]
  );
  const conDatos = PAISES.filter((p) => !resumen[p.value].vacio).length;

  function entrar(pais) {
    setPais(pais);
    router.push('/dashboard');
  }

  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';

  return (
    <section className="inicio">
      <div className="inicio-hero">
        <div className="inicio-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 21V9l9-6 9 6v12" /><path d="M9 21v-7h6v7" />
          </svg>
        </div>
        <div>
          <div className="inicio-kicker">{saludo}{user?.email ? ` · ${user.email}` : ''}</div>
          <h1 className="display">Zona Centro Inmobiliaria S.A.S</h1>
          <p>
            Administración de inmuebles comerciales y de vivienda: contratos de arrendamiento, propietarios,
            arrendatarios y mantenimientos{conDatos > 1 ? `, con operación en ${conDatos} países` : ''}.
          </p>
        </div>
        <div className="inicio-totales">
          <div><b>{loading ? '…' : contratos.filter((c) => c.estado === 'activo').length}</b><span>contratos activos</span></div>
          <div><b>{loading ? '…' : inmuebles.length}</b><span>inmuebles</span></div>
          <div><b>{loading ? '…' : propietarios.length}</b><span>propietarios</span></div>
        </div>
      </div>

      <h2 className="display section-title">¿En qué país vas a trabajar?</h2>
      <p className="inicio-help">Todo el ERP (contratos, inmuebles, propietarios, arrendatarios, mantenimientos, mapa y consolidado) mostrará solo la información del país que elijas. Puedes cambiarlo cuando quieras desde el menú lateral.</p>

      <div className="inicio-paises">
        {PAISES.map((p) => {
          const r = resumen[p.value];
          const activo = paisActivo === p.value;
          return (
            <button key={p.value} type="button" className={`pais-card${activo ? ' active' : ''}`} onClick={() => entrar(p.value)}>
              <div className="pais-card-head">
                <Flag pais={p.value} size={42} />
                <div>
                  <div className="pais-card-name">{p.value}</div>
                  <div className="pais-card-sub">Moneda: {p.moneda}{activo ? ' · país actual' : ''}</div>
                </div>
              </div>
              {loading ? (
                <div className="pais-card-empty">Cargando…</div>
              ) : r.vacio ? (
                <div className="pais-card-empty">Todavía sin información. Se llena al cargar la hoja {p.value.toUpperCase()} del Excel maestro.</div>
              ) : (
                <div className="pais-card-stats">
                  <div><b>{r.contratosActivos}</b><span>Contratos activos</span></div>
                  <div><b>{r.inmuebles}</b><span>Inmuebles</span></div>
                  <div><b>{r.disponibles}</b><span>Disponibles</span></div>
                  <div><b>{r.propietarios}</b><span>Propietarios</span></div>
                  <div className="wide"><b>{formatMoneda(r.canon, p.value)}</b><span>Canon mensual · {r.municipios} municipios</span></div>
                </div>
              )}
              <div className="pais-card-cta">Trabajar en {p.value} →</div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
