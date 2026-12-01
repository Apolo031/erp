import ContratoForm from '@/features/contratos/ContratoForm';

export default function EditarContratoPage({ params }) {
  return <ContratoForm id={params.id} />;
}
