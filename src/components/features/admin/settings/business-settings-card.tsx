'use client'

import { useState } from 'react'
import { Building2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/hooks/use-toast'
import { createSettingsAction, updateSettingsAction } from '@/lib/actions/settingActions'
import { friendlyActionError } from '@/lib/utils/action-error'
import { SettingsSection } from './components/settings-section'
import { SettingsField } from './components/settings-field'
import { BusinessLogoUploader } from './components/business-logo-uploader'
import { BusinessTextField } from './components/business-text-field'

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
    props: Partial<React.ComponentProps<typeof BusinessTextField>> = {},
  ) => (
    <BusinessTextField
      name={id}
      label={label}
      required={required}
      error={shown(id as ErrorKey)}
      value={String(values[id] ?? '')}
      disabled={disabled}
      onChange={(value) => set(id, value)}
      onBlur={() => setTouched((t) => ({ ...t, [id]: true }))}
      {...props}
    />
  )

  return (
    <SettingsSection icon={Building2} title="Datos del negocio">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[auto_1fr]">
        <BusinessLogoUploader
          logo={values.logo}
          canEdit={canEdit}
          uploading={uploading}
          onFile={(file) => void uploadLogo(file)}
        />

        {/* Fields */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="sm:col-span-2 xl:col-span-2">{field('name', 'Nombre del negocio', true)}</div>
          {field('ruc', 'RUC', true, { placeholder: '80012345-6', inputMode: 'numeric' })}
          <div className="sm:col-span-2 xl:col-span-3">{field('address', 'Dirección', true)}</div>
          {field('phone', 'Teléfono', false, { placeholder: '(021) 123 456' })}
          {field('email', 'Correo de contacto', false, { type: 'email', placeholder: 'ventas@negocio.com.py' })}
          {field('timbrado', 'Timbrado', false, { placeholder: '8 dígitos', inputMode: 'numeric', maxLength: 8 })}
          <SettingsField id="biz-currency" label="Moneda">
            <Input id="biz-currency" className="h-9" value="PYG · Guaraní (Gs)" disabled readOnly />
          </SettingsField>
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
    </SettingsSection>
  )
}
