'use client'

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AlertTriangle, CloudOff, LogOut, RefreshCw, Wifi } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PriceInput } from '@/components/ui/price-input'
import { DeviceRefused } from '@/lib/offline/device'
import { openRegister, TillError } from '@/lib/offline/till'
import { clearSessionCookie } from '@/lib/utils/client-cookies'
import { sessionManager } from '@/lib/utils/session-manager'
import { CloseRegister } from './close-register'
import { SellScreen } from './sell-screen'
import { useTill, type Act, type TillData } from './use-till'

const SIGN_IN = `/login?redirect=${encodeURIComponent('/caja?entrar=1')}`

/** What to tell the cashier: our own messages as they are, anything else is a failed connection. */
export function errorMessage(error: unknown): string {
  if (error instanceof DeviceRefused || error instanceof TillError) return error.message
  if (error instanceof Error && error.message.startsWith('Este equipo tiene')) return error.message
  console.error('[till]', error)
  return 'No se pudo conectar. Revisa internet e intenta de nuevo.'
}

function useServiceWorker() {
  useEffect(() => {
    // In development the files change without changing their name
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    void (async () => {
      await navigator.serviceWorker.register('/sw.js', { scope: '/caja', updateViaCache: 'none' })
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
      }
      // The scanner is loaded on first use: fetch it now so it also works offline
      await import('@zxing/browser')
    })().catch((error) => console.error('[till]', error))
  }, [])
}

export function TillApp() {
  const { data, online, refusal, fatal, act, sync } = useTill()
  const [closing, setClosing] = useState(false)
  useServiceWorker()

  // Back from the login page: whoever just signed in becomes the cashier
  const paired = !!data?.credentials
  const [signInError, setSignInError] = useState<string | null>(null)
  useEffect(() => {
    if (!paired || !new URLSearchParams(window.location.search).has('entrar')) return
    window.history.replaceState(null, '', '/caja')
    act(({ device }) => device.enrollOperator()).catch((error) => setSignInError(errorMessage(error)))
  }, [paired, act])

  if (fatal) return <Panel title="No se puede usar este equipo">{fatal}</Panel>
  if (!data) return <Panel title="Biller Caja">Cargando…</Panel>
  if (!data.credentials) return <Pair act={act} />

  return (
    <div className="flex min-h-dvh flex-col">
      <StatusBar data={data} online={online} refusal={refusal ?? signInError} onSync={sync} onClose={data.register && !closing ? () => setClosing(true) : undefined} />
      {data.blocked ? (
        <Pair act={act} title="Este equipo ya no está autorizado">
          Pide al administrador que lo reactive, o ingresa un código nuevo.
          {data.pending > 0 && ` Las ${data.pending} operaciones sin enviar siguen guardadas aquí: no borres los datos del navegador.`}
        </Pair>
      ) : !data.operator ? (
        <SignIn act={act} onStart={() => setSignInError(null)} failed={!!signInError} />
      ) : !data.register ? (
        <OpenRegisterForm act={act} data={data} />
      ) : closing ? (
        <CloseRegister act={act} data={data} register={data.register} operatorId={data.operator.id} onDone={() => setClosing(false)} />
      ) : (
        <SellScreen act={act} data={data} register={data.register} operator={data.operator} checkout={data.credentials.checkout} />
      )}
    </div>
  )
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-md space-y-4 p-6">
      <h1 className="text-xl font-semibold">{title}</h1>
      <div className="space-y-4 text-sm text-muted-foreground">{children}</div>
    </main>
  )
}

/** Runs a submit once at a time and keeps its error. */
export function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (work: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, submit }
}

export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? <p role="alert" className="text-sm text-destructive">{children}</p> : null

function Pair({ act, title = 'Vincular este equipo', children }: { act: Act; title?: string; children?: ReactNode }) {
  const [code, setCode] = useState('')
  const { busy, error, submit } = useSubmit()
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit(() => act(({ device }) => device.pair(code)))
  }
  return (
    <Panel title={title}>
      <p>
        {children ?? 'En iPhone, primero agrega esta página a la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí. Después ingresa el código que genera el administrador en Administración → Equipos para vender.'}
      </p>
      <form onSubmit={onSubmit} className="space-y-3">
        <Label htmlFor="code">Código</Label>
        <Input id="code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="AAAA-BBBB" autoCapitalize="characters" autoComplete="off" className="h-12 text-center font-mono text-xl uppercase" />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" className="h-12 w-full" disabled={busy || !code.trim()}>{busy ? 'Vinculando…' : 'Vincular'}</Button>
      </form>
    </Panel>
  )
}

/** Leaves the current session, so the next cashier signs in with their own user. */
function signInAsAnother() {
  sessionManager.clearSession()
  clearSessionCookie()
  window.location.href = SIGN_IN
}

function SignIn({ act, onStart, failed }: { act: Act; onStart: () => void; failed: boolean }) {
  const { busy, error, submit } = useSubmit()
  const enroll = () =>
    submit(async () => {
      onStart()
      try {
        await act(({ device }) => device.enrollOperator())
      } catch (failure) {
        if (!(failure instanceof DeviceRefused && failure.status === 401)) throw failure
        window.location.href = SIGN_IN
      }
    })
  return (
    <Panel title="¿Quién va a vender?">
      <p>Inicia sesión una vez con internet. Después este equipo vende a tu nombre aunque no haya conexión.</p>
      <ErrorText>{error}</ErrorText>
      <Button className="h-12 w-full" disabled={busy} onClick={enroll}>{busy ? 'Un momento…' : 'Iniciar sesión'}</Button>
      {(error || failed) && <Button variant="outline" className="w-full" onClick={signInAsAnother}>Entrar con otro usuario</Button>}
    </Panel>
  )
}

function OpenRegisterForm({ act, data }: { act: Act; data: TillData }) {
  const [initialCash, setInitialCash] = useState(0)
  const { busy, error, submit } = useSubmit()
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit(() =>
      act(({ db }) => openRegister(db.store, { checkoutId: data.credentials!.checkout.id, openedById: data.operator!.id, initialCash })))
  }
  return (
    <Panel title={`Abrir ${data.credentials!.checkout.name}`}>
      <form onSubmit={onSubmit} className="space-y-3">
        <Label htmlFor="initial-cash">Efectivo con el que empieza la caja</Label>
        <PriceInput id="initial-cash" placeholder="0" className="h-12 text-lg" onChange={setInitialCash} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" className="h-12 w-full" disabled={busy}>Abrir caja</Button>
      </form>
    </Panel>
  )
}

function StatusBar({ data, online, refusal, onSync, onClose }: {
  data: TillData
  online: boolean
  refusal: string | null
  onSync: () => Promise<void>
  onClose?: () => void
}) {
  const [showRejected, setShowRejected] = useState(false)
  const { pending, rejected, operator } = data
  return (
    <header className="sticky top-0 z-10 border-b bg-background px-3 py-2 text-sm print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{data.credentials!.checkout.name}</span>
        <button type="button" onClick={() => void onSync()} className="flex items-center gap-1 rounded-full border px-2 py-1" data-testid="connection">
          {online ? <Wifi className="h-4 w-4 text-green-600" /> : <CloudOff className="h-4 w-4 text-amber-600" />}
          {online ? 'Con internet' : 'Sin internet'}
          {pending > 0 && ` · ${pending} por enviar`}
          <RefreshCw className="h-3 w-3" aria-label="Sincronizar" />
        </button>
        {rejected.length > 0 && (
          <button type="button" onClick={() => setShowRejected(true)} className="flex items-center gap-1 rounded-full border border-red-400 px-2 py-1 text-destructive">
            <AlertTriangle className="h-4 w-4" /> {rejected.length} con problemas
          </button>
        )}
        <span className="ml-auto flex items-center gap-2">
          {operator && (
            <button type="button" disabled={!online} onClick={signInAsAnother} title={online ? 'Cambiar de cajero' : 'Cambiar de cajero necesita internet'} className="flex items-center gap-1 disabled:opacity-60">
              {operator.name} <LogOut className="h-4 w-4" />
            </button>
          )}
          {onClose && !data.blocked && operator && <Button size="sm" variant="outline" onClick={onClose}>Cerrar caja</Button>}
        </span>
      </div>
      {refusal && <p role="alert" className="mt-1 text-destructive">{refusal}</p>}
      <Dialog open={showRejected} onOpenChange={setShowRejected}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Operaciones con problemas</DialogTitle>
            <DialogDescription>El sistema no las aceptó y no quedaron registradas. Avisa al administrador.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-80 divide-y overflow-auto text-sm">
            {rejected.map(({ command, message }) => (
              <li key={command.id} className="py-2">
                <p className="font-medium">{command.payload.saleNumber ?? 'Caja o cliente'} · {new Date(command.occurredAt).toLocaleString('es-PY')}</p>
                <p className="text-muted-foreground">{message}</p>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </header>
  )
}
