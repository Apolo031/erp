'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PageHead from '@/components/ui/PageHead';
import FormMsg from '@/components/ui/FormMsg';
import { conceptosApi, emptyConcepto, TIPO_OPTIONS, FORMA_CALCULO_OPTIONS } from './service';

export default function ConceptoForm({ id }) {
  const isNew = id === 'nuevo';
  const router = useRouter();

  const [form, setForm] = useState(emptyConcepto());
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (isNew) return;
    conceptosApi.get(id).then((data) => {
      if (data) setForm({ ...emptyConcepto(), ...data });
      setLoading(false);
    });
  }, [id, isNew]);

  function set(field, value) { setForm((f) => ({ ...f, [field]: value })); }

  function selectTipo(value) {
    const opt = TIPO_OPTIONS.find((t) => t.value === value);
    setForm((f) => ({ ...f, tipo: value, tipoLabel: opt?.label || '' }));
  }

  function selectFormaCalculo(value) {
    const opt = FORMA_CALCULO_OPTIONS.find((t) => t.value === value);
    setForm((f) => ({ ...f, formaCalculo: value, formaCalculoLabel: opt?.label || '' }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.codigo.trim() || !form.nombre.trim()) {
      setMsg({ type: 'error', text: 'Completa los campos obligatorios: código y nombre.' });
      return;
    }
    setSaving(true);
    try {
      const data = { ...form, codigo: form.codigo.trim().toUpperCase() };
      if (isNew) await conceptosApi.create(data);
      else await conceptosApi.update(id, data);
      setMsg({ type: 'ok', text: isNew ? 'Concepto guardado correctamente.' : 'Concepto actualizado correctamente.' });
      setTimeout(() => router.push('/gestion-humana/conceptos'), 700);
    } catch (err) {
      setMsg({ type: 'error', text: 'Ocurrió un error al guardar. Intenta de nuevo.' });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="empty-state">Cargando...</div>;

  return (
    <section>
      <PageHead title={isNew ? 'Nuevo concepto' : `Editar ${form.codigo}`} subtitle="Concepto de nómina: cómo se calcula y a qué cuenta se distribuye" />
      <form onSubmit={handleSubmit}>
        <div className="card">
          <h2>Datos generales</h2>
          <div className="row">
            <div className="field"><label>Código<span className="req">*</span></label><input placeholder="Ej: SAL1" value={form.codigo} onChange={(e) => set('codigo', e.target.value)} /></div>
            <div className="field"><label>Nombre<span className="req">*</span></label><input placeholder="Ej: Salario" value={form.nombre} onChange={(e) => set('nombre', e.target.value)} /></div>
          </div>
          <div className="row">
            <div className="field">
              <label>Tipo</label>
              <select value={form.tipo} onChange={(e) => selectTipo(e.target.value)}>
                {TIPO_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Forma de cálculo</label>
              <select value={form.formaCalculo} onChange={(e) => selectFormaCalculo(e.target.value)}>
                {FORMA_CALCULO_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </div>
          </div>
          {form.formaCalculo === 'fijo' && (
            <div className="row"><div className="field"><label>Valor fijo por defecto</label><input placeholder="$" type="number" value={form.valorPorDefecto} onChange={(e) => set('valorPorDefecto', e.target.value)} /></div><div /></div>
          )}
          {form.formaCalculo === 'porcentaje' && (
            <div className="row"><div className="field"><label>Porcentaje por defecto</label><input placeholder="%" type="number" step="0.01" value={form.porcentajeDefecto} onChange={(e) => set('porcentajeDefecto', e.target.value)} /></div><div /></div>
          )}
          <div className="row">
            <div className="field"><label>Cuenta contable</label><input placeholder="Para distribución contable" value={form.cuentaContable} onChange={(e) => set('cuentaContable', e.target.value)} /></div>
            <div />
          </div>
          <div className="check-row">
            <div className="check">
              <input type="checkbox" id="gravado" checked={form.gravado} onChange={(e) => set('gravado', e.target.checked)} />
              <label htmlFor="gravado">Constituye salario / base para prestaciones</label>
            </div>
            <div className="check">
              <input type="checkbox" id="activo" checked={form.activo} onChange={(e) => set('activo', e.target.checked)} />
              <label htmlFor="activo">Activo</label>
            </div>
          </div>
        </div>

        <div className="card">
          <h2>Notas</h2>
          <div className="field"><textarea rows={3} value={form.notas} onChange={(e) => set('notas', e.target.value)} /></div>
        </div>

        <div className="actions">
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar concepto'}</button>
          <button className="btn btn-secondary" type="button" onClick={() => router.push('/gestion-humana/conceptos')}>Cancelar</button>
        </div>
        <FormMsg text={msg?.text} type={msg?.type} />
      </form>
    </section>
  );
}
