import ConceptoForm from '@/features/conceptos/ConceptoForm';

export default function ConceptoPage({ params }) {
  return <ConceptoForm id={params.id} />;
}
