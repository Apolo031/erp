'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCollection } from '@/hooks/useCollection';
import PageHead from '@/components/ui/PageHead';
import DataTable from '@/components/ui/DataTable';
import Pill from '@/components/ui/Pill';
import PaisTabs, { usePaisSeleccionado } from '@/components/ui/PaisTabs';
import Flag from '@/components/ui/Flag';
import { paisDe } from '@/lib/paises';

export default function InmueblesPage() {
  const { items, loading } = useCollection('inmuebles', { orderByField: 'direccion', direction: 'asc' });
  const router = useRouter();
  const pais = usePaisSeleccionado();
  const [search, setSearch] = useState('');

  // Solo los inmuebles del país elegido: los países nunca se mezclan.
  const delPais = useMemo(() => items.filter((i) => paisDe(i) === pais), [items, pais]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return delPais;
    return delPais.filter((i) =>
      `${i.codigo} ${i.direccion} ${i.barrio} ${i.ciudad}`.toLowerCase().includes(term)
    );
  }, [delPais, search]);

  const columns = [
    { key: 'codigo', header: 'Código' },
    { key: 'direccion', header: 'Inmueble', render: (i) => <div className="cell-main">{i.direccion}</div> },
    { key: 'tipoLabel', header: 'Tipo' },
    { key: 'ciudad', header: 'Ciudad / barrio', render: (i) => [i.ciudad, i.barrio].filter(Boolean).join(' · ') },
    { key: 'area', header: 'Área', render: (i) => (i.area ? (/[a-z]/i.test(i.area) ? i.area : `${i.area} m²`) : '—') },
    { key: 'estado', header: 'Estado', render: (i) => <Pill status={i.estado}>{i.estadoLabel}</Pill> },
  ];

  return (
    <section>
      <PageHead
        title={<span className="title-pais">Inmuebles · <Flag pais={pais} size={22} /> {pais}</span>}
        subtitle={`${delPais.length} inmuebles registrados`}
        action={<button className="btn btn-primary" onClick={() => router.push('/inmuebles/nuevo')}>+ Nuevo inmueble</button>}
      />
      <PaisTabs items={items} />
      <div className="toolbar">
        <input className="search" placeholder="Buscar por código, dirección, ciudad o barrio..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <span style={{ fontSize: '.78rem', color: 'var(--mute)' }}>Haz clic sobre una fila para editarla</span>
      </div>
      {loading ? (
        <div className="empty-state">Cargando...</div>
      ) : (
        <DataTable
          columns={columns}
          rows={filtered}
          onRowClick={(row) => router.push(`/inmuebles/${row.id}?pais=${encodeURIComponent(pais)}`)}
          emptyMessage={search ? 'Ningún inmueble coincide con la búsqueda.' : `Todavía no hay inmuebles registrados en ${pais}.`}
        />
      )}
    </section>
  );
}
