"use client";

import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { DialogFooter, DialogClose } from '@/components/ui/dialog';
import { useEffect, useRef, useState } from 'react';
import { createCustomer, updateCustomer } from '@/lib/actions/customerActions';
import { lookupRucAction } from '@/lib/actions/rucActions';
import { toast } from '@/hooks/use-toast';


type CustomerFormProps = {
  initialData?: any;
  mode?: 'edit' | 'create';
  /** RUC typed elsewhere (e.g. the billing screen) to prefill a new customer. */
  initialRuc?: string;
  /** Receives the submitted data (useful to select the new customer afterwards). */
  onSuccess?: (created?: { name: string; email: string; phone: string; ruc: string }) => void;
};

type LookupState =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'found'; status: string }
  | { state: 'notfound' };

const rucTerm = (ruc: string) => ruc.trim().split('-')[0].replace(/\D/g, '');

export default function CustomerForm({ initialData, mode = 'create', initialRuc, onSuccess }: CustomerFormProps) {
  const [form, setForm] = useState({
    name: initialData?.name || '',
    email: initialData?.email || '',
    phone: initialData?.phone || '',
    ruc: initialData?.ruc || initialRuc || '',
  });
  const [lookup, setLookup] = useState<LookupState>({ state: 'idle' });
  const [saving, setSaving] = useState(false);
  const lastTerm = useRef<string>('');
  const autoFilledName = useRef<string>('');

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  // New customer: when a RUC is present, look it up and autocomplete the name.
  useEffect(() => {
    if (mode !== 'create') return;
    const term = rucTerm(form.ruc);
    if (term.length < 5) {
      lastTerm.current = '';
      setLookup({ state: 'idle' });
      return;
    }
    if (lastTerm.current === term) return;

    const timer = setTimeout(async () => {
      lastTerm.current = term;
      setLookup({ state: 'loading' });
      const result = await lookupRucAction(term);
      if (!result) {
        setLookup({ state: 'notfound' });
        return;
      }
      setForm((f) => ({
        ...f,
        ruc: result.ruc,
        // never overwrite a name the user typed themselves
        name: f.name === '' || f.name === autoFilledName.current ? result.fullName : f.name,
      }));
      autoFilledName.current = result.fullName;
      setLookup({ state: 'found', status: result.status });
    }, 600);

    return () => clearTimeout(timer);
  }, [form.ruc, mode]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const editing = mode === 'edit' && initialData?.id;
    try {
      if (editing) {
        await updateCustomer(initialData.id, form);
      } else {
        await createCustomer(form);
      }
      toast({ title: editing ? 'Cliente actualizado' : 'Cliente creado', description: form.name });
      const submitted = form;
      setForm({ name: '', email: '', phone: '', ruc: '' });
      if (onSuccess) onSuccess(submitted);
    } catch (error) {
      toast({
        variant: 'destructive',
        title: editing ? 'No se pudo actualizar el cliente' : 'No se pudo crear el cliente',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div>
        <label className="block mb-1 font-medium">RUC</label>
        <Input name="ruc" placeholder="1234567-8" value={form.ruc} onChange={handleChange} />
        {mode === 'create' && (
          <p className="mt-1 text-xs text-muted-foreground min-h-4">
            {lookup.state === 'loading' && 'Buscando datos del RUC...'}
            {lookup.state === 'found' && (
              <span className={lookup.status && lookup.status !== 'ACTIVO' ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'}>
                Datos completados automáticamente{lookup.status ? ` (${lookup.status})` : ''}
              </span>
            )}
            {lookup.state === 'notfound' && 'No se encontraron datos para este RUC. Completa el nombre manualmente.'}
          </p>
        )}
      </div>
      <div>
        <label className="block mb-1 font-medium">Nombre</label>
        <Input name="name" required placeholder="Nombre completo" value={form.name} onChange={handleChange} />
      </div>
      <div>
        <label className="block mb-1 font-medium">Email</label>
        <Input name="email" type="email" placeholder="correo@ejemplo.com" value={form.email} onChange={handleChange} />
      </div>
      <div>
        <label className="block mb-1 font-medium">Teléfono</label>
        <Input name="phone" placeholder="(0991) 123-456" value={form.phone} onChange={handleChange} />
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="secondary">Cancelar</Button>
        </DialogClose>
        <Button type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
      </DialogFooter>
    </form>
  );
}
