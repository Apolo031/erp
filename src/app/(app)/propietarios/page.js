'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCollection } from '@/hooks/useCollection';
import { usePais } from '@/context/PaisContext';
import Flag from '@/components/ui/Flag';
import { paisDe } from '@/lib/paises';
import { vinculosPorPais } from '@/lib/porPais';
import PageHead from '@/components/ui/PageHead';
import DataTable from '@/components/ui/DataTable';

export default function PropietariosPage() {
  const { items: todos, loading } = useCollection('propietarios', { orderByField: 'nombres', direction: 'asc' });
  const { pais } = usePais();
  const { items: contratos } = useCollection('contratos');
  const { items: inmuebles } = useCollection('inmuebles');
  const vinculos = useMemo(() => vinculosPorPais(pais, { contratos, inmuebles }), [pais, contratos, inmuebles]);
  // Propietarios con inmuebles o contratos en el país activo.
  const items = useMemo(() => todos.filter((p) => vinculos.tienePropietario(p.id)), [todos, vinculos]);
  // Inmuebles de cada propietario en este país (como dueño principal o copropietario).
  const inmueblesPorProp = useMemo(() => {
    const m = new Map();
    inmuebles.filter((i) => paisDe(i) === pais).forEach((i) => {
      new Set([i.propietarioId, ...(i.copropietarios || []).map((c) => c.propietarioId)].filter(Boolean))
        .forEach((id) => m.set(id, (m.get(id) || 0) + 1));
    });
    return m;
  }, [inmuebles, pais]);
  const router = useRouter();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((p) =>
      `${p.nombres} ${p.apellidos} ${p.cedula}`.toLowerCase().includes(term)
    );
  }, [items, search]);

  const columns = [
    { key: 'nombre', header: 'Propietario', render: (p) => <div className="cell-main">{p.nombres} {p.apellidos}</div> },
    { key: 'cedula', header: 'Documento' },
    { key: 'tipoTitular', header: 'Tipo' },
    { key: 'inmuebles', header: 'Inmuebles', render: (p) => inmueblesPorProp.get(p.id) || 0 },
    { key: 'contacto', header: 'Contacto', render: (p) => p.celular || p.telefono || '—' },
  ];

  return (
    <section>
      <PageHead
        title={<span className="title-pais">Propietarios · <Flag pais={pais} size={22} /> {pais}</span>}
        subtitle={`${items.length} propietarios registrados`}
        action={<button className="btn btn-primary" onClick={() => router.push('/propietarios/nuevo')}>+ Nuevo propietario</button>}
      />
      <div className="toolbar">
        <input className="search" placeholder="Buscar por nombre o documento..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <span style={{ fontSize: '.78rem', color: 'var(--mute)' }}>Haz clic sobre una fila para editarla</span>
      </div>
      {loading ? (
        <div className="empty-state">Cargando...</div>
      ) : (
        <DataTable columns={columns} rows={filtered} onRowClick={(row) => router.push(`/propietarios/${row.id}`)} />
      )}
    </section>
  );
}
