'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PAISES, paisDe, paisDesdeParam } from '@/lib/paises';
import Flag from './Flag';

/** País seleccionado en la URL (?pais=Chile). Por defecto, Colombia. */
export function usePaisSeleccionado() {
  const searchParams = useSearchParams();
  return paisDesdeParam(searchParams.get('pais'));
}

/**
 * Pestañas de país con el conteo de registros de cada uno. Cambiar de pestaña
 * actualiza ?pais= en la URL, así el país elegido se mantiene al recargar o
 * al volver desde un detalle, y el menú lateral lo marca como activo.
 */
export default function PaisTabs({ items = [] }) {
  const pais = usePaisSeleccionado();
  const router = useRouter();
  const pathname = usePathname();

  function select(value) {
    router.replace(`${pathname}?pais=${encodeURIComponent(value)}`, { scroll: false });
  }

  return (
    <div className="pais-tabs" role="tablist">
      {PAISES.map((p) => {
        const count = items.filter((x) => paisDe(x) === p.value).length;
        return (
          <button
            key={p.value}
            type="button"
            role="tab"
            aria-selected={pais === p.value}
            className={`pais-tab${pais === p.value ? ' active' : ''}`}
            onClick={() => select(p.value)}
          >
            <Flag pais={p.value} />
            {p.value}
            <span className="count">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
