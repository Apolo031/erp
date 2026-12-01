'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useCollection } from '@/hooks/useCollection';
import { usePais } from '@/context/PaisContext';
import PageHead from '@/components/ui/PageHead';
import Flag from '@/components/ui/Flag';
import { paisDe } from '@/lib/paises';
import { COLECCION, municipioASlug, normalizarMunicipio, tituloMunicipio } from '@/features/serviciosPublicos/service';

/**
 * Servicios públicos: cada municipio es su propio espacio (subir, leer con
 * IA, consolidado...) para que siempre quede claro dónde va cada factura.
 * Los municipios salen de los contratos del país en el que se está trabajando.
 */
export default function ServiciosPublicosPage() {
  const { pais } = usePais();
  const { items: contratos, loading: l1 } = useCollection('contratos');
  const { items: facturas, loading: l2 } = useCollection(COLECCION, { orderByField: null });
  const loading = l1 || l2;

  const delPais = useMemo(() => facturas.filter((f) => paisDe(f) === pais), [facturas, pais]);

  const municipios = useMemo(() => {
    const map = new Map();
    const add = (m) => {
      const key = normalizarMunicipio(m);
      if (key && !map.has(key)) map.set(key, { label: tituloMunicipio(key), conteo: 0, alertas: 0 });
    };
    contratos.filter((c) => paisDe(c) === pais).forEach((c) => add(c.municipio));
    delPais.forEach((f) => add(f.municipio)); // por si una factura es de un municipio sin contratos
    delPais.forEach((f) => {
      const m = map.get(normalizarMunicipio(f.municipio));
      if (!m) return;
      m.conteo += 1;
      if (f.alertas?.some((a) => a.grave)) m.alertas += 1;
    });
    return [...map.entries()]
      .map(([key, v]) => ({ key, slug: municipioASlug(key), ...v }))
      .sort((a, b) => a.label.localeCompare(b.label, 'es'));
  }, [contratos, delPais, pais]);

  const pendientes = delPais.filter((f) => !f.extraido).length;
  const conAlertas = delPais.filter((f) => f.alertas?.some((a) => a.grave)).length;

  return (
    <section>
      <PageHead
        title={<span className="title-pais">Servicios públicos · <Flag pais={pais} size={22} /> {pais}</span>}
        subtitle="Elige el municipio donde vas a subir o revisar facturas de energía, agua, gas y demás servicios"
      />

      <div className="sp-kpis">
        <div className="sp-kpi"><span>Municipios</span><b>{loading ? '…' : municipios.length}</b></div>
        <div className="sp-kpi"><span>Facturas cargadas</span><b>{loading ? '…' : delPais.length}</b></div>
        <div className="sp-kpi"><span>Sin leer con IA</span><b>{loading ? '…' : pendientes}</b></div>
        <div className={`sp-kpi${conAlertas ? ' warn' : ''}`}><span>Con alertas</span><b>{loading ? '…' : conAlertas}</b></div>
      </div>

      <div className="card sp-todos">
        <div>
          <h2>Ver todo junto</h2>
          <p>El consolidado, el gasto por servicio y las alertas de todos los municipios a la vez.</p>
        </div>
        <Link href="/servicios-publicos/todos" className="btn btn-primary">Ver todos los municipios</Link>
      </div>

      <div className="card">
        <div className="sp-card-head">
          <h2>Municipios</h2>
          <span className="sp-hint">{municipios.length} {municipios.length === 1 ? 'espacio' : 'espacios'}</span>
        </div>
        {loading ? (
          <div className="empty-state">Cargando…</div>
        ) : municipios.length === 0 ? (
          <div className="empty-state">Todavía no hay contratos en {pais}. Los municipios salen de los contratos importados.</div>
        ) : (
          <div className="sp-municipios">
            {municipios.map((m) => (
              <Link key={m.key} href={`/servicios-publicos/${m.slug}`} className="sp-municipio">
                <span className="nombre">{m.label}</span>
                <span className="conteos">
                  {m.alertas > 0 && <span className="pill pendiente" title="Facturas con alertas">⚠ {m.alertas}</span>}
                  <span className={`pill ${m.conteo > 0 ? 'activo' : 'terminado'}`}>{m.conteo}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
