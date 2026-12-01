import ContratoForm from '@/features/contratos/ContratoForm';
import ContratoDetalle from '@/features/contratos/ContratoDetalle';

export default function ContratoPage({ params }) {
  if (params.id === 'nuevo') return <ContratoForm id="nuevo" />;
  return <ContratoDetalle id={params.id} />;
}
