import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, ShieldAlert } from 'lucide-react';
import type { PendingRemoval } from '@/hooks/billing/useCartManager';

interface AdminAuthorizationDialogProps {
  request: PendingRemoval | null;
  /** Returns an error message, or null when the removal was applied. */
  onConfirm: (adminPassword: string) => Promise<string | null>;
  onCancel: () => void;
}

/**
 * Asks for an administrator's password before removing products from the sale.
 * Required for everyone (admins included); any admin's password is accepted and recorded.
 */
export function AdminAuthorizationDialog({ request, onConfirm, onCancel }: AdminAuthorizationDialogProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setPassword('');
    setError(null);
  }, [request]);

  if (!request) return null;

  const removing = request.toQuantity === 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || submitting) return;
    setSubmitting(true);
    const message = await onConfirm(password);
    setSubmitting(false);
    if (message) {
      setError(message);
      setPassword('');
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting) onCancel(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-orange-500" />
              Autorización de administrador
            </DialogTitle>
            <DialogDescription>
              {removing ? (
                <>Quitar <strong className="text-foreground">{request.name}</strong> de la venta.</>
              ) : (
                <>
                  Bajar <strong className="text-foreground">{request.name}</strong> de {request.fromQuantity} a{' '}
                  {request.toQuantity}.
                </>
              )}{' '}
              Ingresa la contraseña de un administrador. Quedará registrado quién lo autorizó.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Input
              type="password"
              autoFocus
              autoComplete="off"
              placeholder="Contraseña de administrador"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(null); }}
              aria-invalid={!!error}
              aria-describedby={error ? 'admin-auth-error' : undefined}
              disabled={submitting}
            />
            {error && (
              <p id="admin-auth-error" role="alert" className="text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={!password || submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {removing ? 'Quitar producto' : 'Confirmar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
