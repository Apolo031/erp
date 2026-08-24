'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCollection } from '@/hooks/useCollection';
import PageHead from '@/components/ui/PageHead';
import DataTable from '@/components/ui/DataTable';
import Pill from '@/components/ui/Pill';
import { conceptosApi, emptyConcepto, CONCEPTOS_ESTANDAR, TIPO_OPTIONS, FORMA_CALCULO_OPTIONS } from '@/features/conceptos/service';

export default function ConceptosPage() {
  const { items, loading } = useCollection('conceptosNomina', { orderByField: 'codigo', direction: 'asc' });
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [cargando, setCargando] = useState(false);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((c) => `${c.codigo} ${c.nombre}`.toLowerCase().includes(term));
  }, [items, search]);

  async function cargarEstandar() {
    setCargando(true);
    try {
      const existentes = new Set(items.map((c) => c.codigo));
      const faltantes = CONCEPTOS_ESTANDAR.filter((c) => !existentes.has(c.codigo));
      for (const c of faltantes) {
        const tipoOpt = TIPO_OPTIONS.find((t) => t.value === c.tipo);
        const formaOpt = FORMA_CALCULO_OPTIONS.find((f) => f.value === c.formaCalculo);
        await conceptosApi.create({
          ...emptyConcepto(),
          ...c,
          tipoLabel: tipoOpt?.label || '',
          formaCalculoLabel: formaOpt?.label || '',
          valorPorDefecto: '', porcentajeDefecto: c.porcentajeDefecto ?? '',
        });
      }
    } finally {
      setCargando(false);
    }
  }

  const columns = [
    { key: 'codigo', header: 'Código', render: (c) => <span className="cell-main">{c.codigo}</span> },
    { key: 'nombre', header: 'Nombre' },
    { key: 'tipo', header: 'Tipo', render: (c) => <Pill status={c.tipo === 'devengado' ? 'activo' : 'vencido'}>{c.tipoLabel}</Pill> },
    { key: 'forma', header: 'Cálculo', render: (c) => c.formaCalculoLabel },
    { key: 'cuenta', header: 'Cuenta contable', render: (c) => c.cuentaContable || '—' },
    { key: 'estado', header: 'Estado', render: (c) => <Pill status={c.activo ? 'activo' : 'inactivo'}>{c.activo ? 'Activo' : 'Inactivo'}</Pill> },
  ];

  return (
    <section>
      <PageHead
        title="Conceptos de nómina"
        subtitle={`${items.length} conceptos configurados`}
        action={<button className="btn btn-primary" onClick={() => router.push('/gestion-humana/conceptos/nuevo')}>+ Nuevo concepto</button>}
      />

      {!loading && items.length === 0 && (
        <div className="card">
          <h2>Empezar rápido</h2>
          <p style={{ fontSize: '.86rem', color: 'var(--mute)', marginBottom: 14 }}>
            Carga el catálogo estándar de conceptos usados en Colombia (salario, auxilio de transporte, horas extra, deducciones de ley...) y ajústalos después.
          </p>
          <button className="btn btn-secondary" onClick={cargarEstandar} disabled={cargando}>
            {cargando ? 'Cargando...' : `Cargar ${CONCEPTOS_ESTANDAR.length} conceptos estándar`}
          </button>
        </div>
      )}

      <div className="toolbar">
        <input className="search" placeholder="Buscar por código o nombre..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <span style={{ fontSize: '.78rem', color: 'var(--mute)' }}>Haz clic sobre una fila para editarla</span>
      </div>
      {loading ? (
        <div className="empty-state">Cargando...</div>
      ) : (
        <DataTable columns={columns} rows={filtered} onRowClick={(row) => router.push(`/gestion-humana/conceptos/${row.id}`)} />
      )}
    </section>
  );
}
