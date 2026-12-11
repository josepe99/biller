'use client'

import { useRef, useState } from 'react'
import { Building2, ImageUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FieldError, invalidInput } from '@/components/ui/field-error'
import { toast } from '@/hooks/use-toast'
import { createSettingsAction, updateSettingsAction } from '@/lib/actions/settingActions'
import { friendlyActionError } from '@/lib/utils/action-error'
import { cn } from '@/lib/utils'
import { LOGO } from '@/settings'

const BUSINESS_SETTING_NAME = 'business_setting'

interface BusinessValues {
  name: string
  logo: string
  ruc: string
  address: string
  phone: string
  email: string
  currency: string
  timbrado: string
  [key: string]: unknown // keep any extra keys stored in the row
}

const EMPTY: BusinessValues = {
  name: '',
  logo: '',
  ruc: '',
  address: '',
  phone: '',
  email: '',
  currency: 'PYG',
  timbrado: '',
}

interface Props {
  canEdit: boolean
  /** The `business_setting` row, if it exists */
  setting?: { id: string; values: unknown } | null
  /** Called after a successful save so the page can reload its list */
  onSaved?: () => void
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
const isRuc = (v: string) => /^\d{5,9}-\d$/.test(v)

type ErrorKey = 'name' | 'ruc' | 'address' | 'email' | 'timbrado'

function validate(v: BusinessValues): Partial<Record<ErrorKey, string>> {
  const errors: Partial<Record<ErrorKey, string>> = {}
  if (!v.name.trim()) errors.name = 'El nombre del negocio es obligatorio.'
  if (!v.ruc.trim()) errors.ruc = 'El RUC es obligatorio.'
  else if (!isRuc(v.ruc.trim())) errors.ruc = 'RUC no válido. Formato: 80012345-6.'
  if (!v.address.trim()) errors.address = 'La dirección es obligatoria.'
  if (v.email && !isEmail(v.email.trim())) errors.email = 'El correo no es válido.'
  if (v.timbrado && !/^\d{8}$/.test(v.timbrado.trim())) errors.timbrado = 'El timbrado debe tener 8 dígitos.'
  return errors
}

/** Friendly editor for the business data (replaces editing raw JSON). */
export function BusinessSettingsCard({ canEdit, setting, onSaved }: Props) {
  const [values, setValues] = useState<BusinessValues>({
    ...EMPTY,
    ...((setting?.values && typeof setting.values === 'object' ? setting.values : {}) as Partial<BusinessValues>),
  })
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<ErrorKey, boolean>>>({})
  const [submitted, setSubmitted] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const set = <K extends keyof BusinessValues>(key: K, value: BusinessValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  const errors = validate(values)
  // An error is only shown once the user touched the field or tried to save
  const shown = (key: ErrorKey) => ((submitted || touched[key]) && errors[key]) || ''

  const uploadLogo = async (file: File) => {
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/upload', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No se pudo subir el logo.')
      set('logo', data.url)
      toast({ title: 'Logo subido', description: 'Guarda los datos para aplicarlo.' })
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'No se pudo subir el logo',
        description:
          error instanceof Error && !/fetch|unexpected/i.test(error.message)
            ? error.message
            : friendlyActionError(error, 'Revisa que el almacenamiento de imágenes (MinIO) esté activo.'),
      })
    } finally {
      setUploading(false)
    }
  }

  const save = async () => {
    setSubmitted(true)
    if (Object.keys(errors).length > 0) {
      toast({
        variant: 'destructive',
        title: 'Faltan datos',
        description: 'Completa los campos obligatorios marcados en rojo para continuar.',
      })
      return
    }
    setSaving(true)
    try {
      const payload = { ...values, name: values.name.trim(), ruc: values.ruc.trim() }
      const result = setting
        ? await updateSettingsAction(setting.id, { values: payload })
        : await createSettingsAction({
            name: BUSINESS_SETTING_NAME,
            description: 'Datos del negocio (nombre, logo, RUC, contacto)',
            values: payload,
          })
      if (!result) throw new Error('save failed')
      // The app shell caches this row: refresh it so the header shows the new name/logo right away
      localStorage.setItem('business_setting', JSON.stringify(result))
      window.dispatchEvent(new Event('business-setting-updated'))
      toast({ title: 'Guardado', description: 'Los datos del negocio fueron actualizados.' })
      setSubmitted(false)
      onSaved?.()
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron guardar los datos',
        description: friendlyActionError(error, 'Ocurrió un error al guardar. Inténtalo de nuevo.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const disabled = !canEdit || saving
  const field = (
    id: keyof BusinessValues & string,
    label: string,
    required = false,
    props: React.ComponentProps<typeof Input> = {},
  ) => {
    const error = shown(id as ErrorKey)
    return (
      <div className="space-y-1">
        <Label htmlFor={`biz-${id}`} className="text-xs text-muted-foreground">
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </Label>
        <Input
          id={`biz-${id}`}
          className={cn('h-9', error && invalidInput)}
          aria-invalid={!!error}
          value={String(values[id] ?? '')}
          disabled={disabled}
          onChange={(e) => set(id, e.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, [id]: true }))}
          {...props}
        />
        <FieldError message={error} />
      </div>
    )
  }

  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        <Building2 className="h-4 w-4 text-orange-500" /> Datos del negocio
      </h2>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[auto_1fr]">
        {/* Logo */}
        <div className="flex items-center gap-3 lg:flex-col lg:items-start">
          <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-lg border bg-muted/30">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={values.logo || LOGO} alt="Logo del negocio" className="max-h-full max-w-full object-contain" />
          </div>
          {canEdit && (
            <div className="space-y-1">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void uploadLogo(file)
                  e.target.value = ''
                }}
              />
              <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                <ImageUp className="mr-1 h-4 w-4" /> {uploading ? 'Subiendo…' : 'Cambiar logo'}
              </Button>
              <p className="text-xs text-muted-foreground">PNG, JPG, WEBP o SVG · máx. 5 MB</p>
            </div>
          )}
        </div>

        {/* Fields */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="sm:col-span-2 xl:col-span-2">{field('name', 'Nombre del negocio', true)}</div>
          {field('ruc', 'RUC', true, { placeholder: '80012345-6', inputMode: 'numeric' })}
          <div className="sm:col-span-2 xl:col-span-3">{field('address', 'Dirección', true)}</div>
          {field('phone', 'Teléfono', false, { placeholder: '(021) 123 456' })}
          {field('email', 'Correo de contacto', false, { type: 'email', placeholder: 'ventas@negocio.com.py' })}
          {field('timbrado', 'Timbrado', false, { placeholder: '8 dígitos', inputMode: 'numeric', maxLength: 8 })}
          <div className="space-y-1">
            <Label htmlFor="biz-currency" className="text-xs text-muted-foreground">Moneda</Label>
            <Input id="biz-currency" className="h-9" value="PYG · Guaraní (Gs)" disabled readOnly />
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3">
          <p className="text-xs text-muted-foreground">
            <span className="text-red-500">*</span> Campos obligatorios
          </p>
          <Button
            size="sm"
            className="h-9 bg-orange-500 text-white hover:bg-orange-600"
            onClick={save}
            disabled={disabled || uploading}
          >
            {saving ? 'Guardando...' : 'Guardar datos'}
          </Button>
        </div>
      )}
    </section>
  )
}
