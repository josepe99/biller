'use client'

import { useState } from 'react'
import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FieldError, invalidInput } from '@/components/ui/field-error'
import { toast } from '@/hooks/use-toast'
import { saveEmailSenderAction } from '@/lib/actions/emailActions'
import { friendlyActionError } from '@/lib/utils/action-error'
import { cn } from '@/lib/utils'

interface Props {
  canEdit: boolean
  initial: { email: string; passwordSet: boolean }
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)

/** Mailbox used to email invoices to customers. The password is write-only (never read back). */
export function EmailSenderCard({ canEdit, initial }: Props) {
  const [email, setEmail] = useState(initial.email)
  const [password, setPassword] = useState('')
  const [passwordSet, setPasswordSet] = useState(initial.passwordSet)
  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [touched, setTouched] = useState({ email: false, password: false })

  // Both are needed together: one without the other can't send anything.
  const anyProvided = !!email.trim() || !!password || passwordSet
  const errors = {
    email: !anyProvided
      ? ''
      : !email.trim()
        ? 'El correo remitente es obligatorio.'
        : !isEmail(email.trim())
          ? 'El correo no es válido.'
          : '',
    password:
      email.trim() && !password && !passwordSet ? 'La contraseña es obligatoria para poder enviar correos.' : '',
  }
  const shown = (k: 'email' | 'password') => ((submitted || touched[k]) && errors[k]) || ''

  const save = async () => {
    setSubmitted(true)
    if (errors.email || errors.password) {
      toast({
        variant: 'destructive',
        title: 'Faltan datos',
        description: 'Completa los campos obligatorios marcados en rojo para continuar.',
      })
      return
    }
    setSaving(true)
    try {
      const result = await saveEmailSenderAction({ email, password })
      if (result.success) {
        setPasswordSet(result.passwordSet)
        setPassword('')
        setSubmitted(false)
        toast({ title: 'Guardado', description: 'El correo remitente fue actualizado.' })
      } else {
        toast({ variant: 'destructive', title: 'No se pudo guardar el correo', description: result.error })
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el correo',
        description: friendlyActionError(error),
      })
    } finally {
      setSaving(false)
    }
  }

  const active = !!email && passwordSet

  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Mail className="h-4 w-4 text-orange-500" /> Envío de facturas por correo
          </h2>
          <p className="text-xs text-muted-foreground">
            Cuando el correo y la contraseña están guardados, se avisa al cobrar que la factura se enviará al cliente
            (si tiene correo).
          </p>
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            active
              ? 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          {active ? 'Configurado' : 'Sin configurar'}
        </span>
      </div>

      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
        <div className="space-y-1">
          <Label htmlFor="sender-email" className="text-xs text-muted-foreground">Correo remitente</Label>
          <Input
            id="sender-email"
            type="email"
            className={cn('h-9', shown('email') && invalidInput)}
            aria-invalid={!!shown('email')}
            placeholder="facturas@negocio.com.py"
            value={email}
            disabled={!canEdit || saving}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
          />
          <FieldError message={shown('email')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="sender-password" className="text-xs text-muted-foreground">
            Contraseña {passwordSet && <span className="text-green-600 dark:text-green-400">· guardada</span>}
          </Label>
          <Input
            id="sender-password"
            type="password"
            autoComplete="new-password"
            className={cn('h-9', shown('password') && invalidInput)}
            aria-invalid={!!shown('password')}
            placeholder={passwordSet ? 'Dejar vacío para mantener la actual' : 'Contraseña o clave de aplicación'}
            value={password}
            disabled={!canEdit || saving}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, password: true }))}
          />
          <FieldError message={shown('password')} />
        </div>
        {canEdit && (
          <Button size="sm" className="h-9 bg-orange-500 text-white hover:bg-orange-600 sm:mt-5" onClick={save} disabled={saving}>
            {saving ? 'Guardando...' : 'Guardar'}
          </Button>
        )}
      </div>
    </section>
  )
}
