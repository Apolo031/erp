'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCollection } from '@/hooks/useCollection';
import PageHead from '@/components/ui/PageHead';
import DataTable from '@/components/ui/DataTable';
import Pill from '@/components/ui/Pill';
import PaisTabs, { usePaisSeleccionado } from '@/components/ui/PaisTabs';
import Flag from '@/components/ui/Flag';
import { avisosContrato, descargarExcel, ESTADOS } from '@/features/contratos/service';
import { formatMoneda, paisDe } from '@/lib/paises';

// El panel de importación trae la librería de Excel (~150 kB): se carga solo al abrirlo.
const ImportPanel = dynamic(() => import('@/features/contratos/ImportPanel'), {
  loading: () => <div className="card">Cargando importador…</div>,
});

function normalizeText(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

export default function ContratosPage() {
  const { items, loading } = useCollection('contratos', { orderByField: 'createdAt', direction: 'desc' });
  const router = useRouter();
  const pais = usePaisSeleccionado();
  const [search, setSearch] = useState('');
  const [municipio, setMunicipio] = useState('');
  const [clase, setClase] = useState('');
  const [estado, setEstado] = useState('');
  const [showImport, setShowImport] = useState(false);

  // Al cambiar de país, los filtros del país anterior (municipio, clase) ya no aplican.
  useEffect(() => {
    setMunicipio('');
    setClase('');
  }, [pais]);

  // Solo los contratos del país elegido: los países nunca se mezclan.
  const rows = useMemo(
    () => items
      .filter((c) => paisDe(c) === pais)
      .sort((a, b) => (Number(a.numeroContratoOrigen) || 1e9) - (Number(b.numeroContratoOrigen) || 1e9)),
    [items, pais]
  );

  const municipios = useMemo(() => uniq(rows.map((c) => c.municipio)), [rows]);
  const clases = useMemo(() => uniq(rows.map((c) => c.tipoInmueble)), [rows]);

  const filtered = useMemo(() => {
    const term = normalizeText(search);
    return rows.filter((c) => {
      if (municipio && c.municipio !== municipio) return false;
      if (clase && c.tipoInmueble !== clase) return false;
      if (estado && c.estado !== estado) return false;
      if (!term) return true;
      const hay = normalizeText([
        c.numeroContratoOrigen, c.codigo, c.arrendatarioNombre, c.direccion, c.inmuebleLabel, c.municipio,
        c.sociedad, c.grupo, ...(c.propietarios || []).map((p) => p.nombre),
      ].join(' '));
      return hay.includes(term);
    });
  }, [rows, search, municipio, clase, estado]);

  const activos = filtered.filter((c) => c.estado === 'activo');
  const canonTotal = activos.reduce((a, c) => a + (Number(c.canon100 ?? c.canonValor) || 0), 0);
  const conAvisos = filtered.filter((c) => avisosContrato(c).length).length;
  const hayFiltros = search || municipio || clase || estado;

  function limpiar() {
    setSearch(''); setMunicipio(''); setClase(''); setEstado('');
  }

  const columns = [
    {
      key: 'contrato', header: 'Contrato', render: (c) => {
        const avisos = avisosContrato(c);
        return (
          <span className="ct-num">
            {c.numeroContratoOrigen || <span className="ct-mute">{c.estado === 'disponible' ? 'N' : c.codigo}</span>}
            {avisos.length > 0 && <span className="ct-warn" title={avisos.join('\n')}>⚠</span>}
          </span>
        );
      },
    },
    {
      key: 'propietario', header: 'Propietario', render: (c) => {
        const ps = c.propietarios || [];
        if (!ps.length) return <span className="ct-mute">—</span>;
        return (
          <span className="ct-owner">
            <span className="cell-main">{ps[0].nombre}</span>
            {ps.length > 1 && <span className="ct-more" title={ps.map((p) => `${p.nombre} (${p.porcentaje}%)`).join('\n')}>+{ps.length - 1}</span>}
          </span>
        );
      },
    },
    { key: 'arrendatario', header: 'Arrendatario', render: (c) => c.arrendatarioNombre || <span className="ct-mute">—</span> },
    { key: 'direccion', header: 'Dirección', render: (c) => c.direccion || c.inmuebleLabel },
    { key: 'municipio', header: 'Municipio', render: (c) => c.municipio || <span className="ct-mute">—</span> },
    { key: 'clase', header: 'Clase', render: (c) => c.tipoInmueble || <span className="ct-mute">—</span> },
    { key: 'canon', header: 'Canon', render: (c) => <span className="ct-money">{formatMoneda(c.canon100 ?? c.canonValor, pais)}</span> },
    { key: 'estado', header: 'Estado', render: (c) => <Pill status={c.estado}>{c.estadoLabel}</Pill> },
  ];

  return (
    <section>
      <PageHead
        title={<span className="title-pais">Contratos · <Flag pais={pais} size={22} /> {pais}</span>}
        subtitle={`${rows.length} registros · ${rows.filter((c) => c.estado === 'activo').length} activos · ${rows.filter((c) => c.estado === 'disponible').length} disponibles`}
        action={
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-secondary" onClick={() => setShowImport((v) => !v)}>
              {showImport ? 'Ocultar importación' : '⇪ Importar / actualizar'}
            </button>
            <button className="btn btn-primary" onClick={() => router.push('/contratos/nuevo')}>+ Nuevo contrato</button>
          </div>
        }
      />

      <PaisTabs items={items} />

      {showImport && <ImportPanel />}

      <div className="card ct-filters">
        <div className="ct-filters-head">
          <h2>Filtros</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={limpiar} disabled={!hayFiltros}>Limpiar filtros</button>
            <button className="btn btn-secondary btn-sm" onClick={() => descargarExcel(filtered, pais)} disabled={!filtered.length}>⭳ Descargar Excel</button>
          </div>
        </div>
        <div className="ct-filters-grid">
          <div className="field">
            <label>Municipio</label>
            <select value={municipio} onChange={(e) => setMunicipio(e.target.value)}>
              <option value="">Todos</option>
              {municipios.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Clase de inmueble</label>
            <select value={clase} onChange={(e) => setClase(e.target.value)}>
              <option value="">Todas</option>
              {clases.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Estado</label>
            <select value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="">Todos</option>
              {ESTADOS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div className="field ct-search">
            <label>Buscar contrato / propietario / arrendatario / dirección</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ej. 194, Vásquez, CL 97…" />
          </div>
        </div>
      </div>

      <div className="ct-summary">
        <span><b>{filtered.length}</b> registros</span>
        <span>Canon mensual (activos): <b>{formatMoneda(canonTotal, pais)}</b></span>
        {conAvisos > 0 && <span className="ct-warn-text">⚠ {conAvisos} con datos por revisar</span>}
      </div>

      {loading ? (
        <div className="empty-state">Cargando...</div>
      ) : (
        <DataTable
          columns={columns}
          rows={filtered}
          onRowClick={(row) => router.push(`/contratos/${row.id}?pais=${encodeURIComponent(pais)}`)}
          emptyMessage={
            hayFiltros
              ? 'Ningún contrato coincide con los filtros.'
              : `Todavía no hay contratos de ${pais}. Se cargan desde la hoja ${pais.toUpperCase()} del Excel maestro con “Importar / actualizar”.`
          }
        />
      )}
    </section>
  );
}
