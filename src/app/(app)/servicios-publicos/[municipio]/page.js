'use client';

import FacturasView from '@/features/serviciosPublicos/FacturasView';
import { municipioDeSlug, tituloMunicipio } from '@/features/serviciosPublicos/service';

/** /servicios-publicos/todos = todos los municipios juntos; si no, el espacio de un municipio. */
export default function MunicipioPage({ params }) {
  const esTodos = params.municipio === 'todos';
  const municipioKey = esTodos ? null : municipioDeSlug(params.municipio);
  return <FacturasView municipioKey={municipioKey} municipioLabel={esTodos ? null : tituloMunicipio(municipioKey)} />;
}
