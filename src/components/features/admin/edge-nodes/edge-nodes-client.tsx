'use client'

import { useState } from 'react'
import { AlertTriangle, Ban, Check, Copy, Edit, Eye, KeyRound, Plus, RotateCcw, Server, Smartphone, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import { friendlyActionError } from '@/lib/utils/action-error'
import {
  createEdgeNodeAction, deleteEdgeNodeAction, getEdgeBlocksAction, getRejectedCommandsAction,
  issuePairingCodeAction, setEdgeCheckoutsAction, setEdgeRevokedAction,
  type AssignableCheckout, type BlockUsage, type EdgeNodeRow, type RejectedCommand,
} from '@/lib/actions/edgeNodeActions'

interface Props {
  initialEdges: EdgeNodeRow[]
  initialCheckouts: AssignableCheckout[]
  canRead: boolean
  canManage: boolean
}

/** "hace 5 min", "hace 2 h", "nunca" */
export function relativeTime(value: Date | string | null, now = Date.now()): string {
  if (!value) return 'nunca'
  const seconds = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000))
  if (seconds < 45) return 'hace un momento'
  if (seconds < 3600) return `hace ${Math.round(seconds / 60)} min`
  if (seconds < 86400) return `hace ${Math.round(seconds / 3600)} h`
  return `hace ${Math.round(seconds / 86400)} d`
}

type Result = { success: true; edges?: EdgeNodeRow[]; checkouts?: AssignableCheckout[] } | { success: false; error: string }

export function EdgeNodesClient({ initialEdges, initialCheckouts, canRead, canManage }: Props) {
  const [edges, setEdges] = useState(initialEdges)
  const [checkouts, setCheckouts] = useState(initialCheckouts)
  const [form, setForm] = useState<{ edge: EdgeNodeRow | null } | null>(null)
  const [pairing, setPairing] = useState<{ edge: EdgeNodeRow; code: string; expiresAt: Date } | null>(null)
  const [detail, setDetail] = useState<{ edge: EdgeNodeRow; blocks: BlockUsage[]; rejected: RejectedCommand[] } | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'revoke' | 'delete'; edge: EdgeNodeRow } | null>(null)
  const [busy, setBusy] = useState(false)

  const apply = (result: Result, success: string) => {
    if (!result.success) {
      toast({ variant: 'destructive', title: 'No se pudo completar la acción', description: result.error })
      return false
    }
    if (result.edges) setEdges(result.edges)
    if (result.checkouts) setCheckouts(result.checkouts)
    toast({ title: success })
    return true
  }

  const run = async (job: () => Promise<Result>, success: string) => {
    setBusy(true)
    try {
      return apply(await job(), success)
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo completar la acción', description: friendlyActionError(error) })
      return false
    } finally {
      setBusy(false)
    }
  }

  const generateCode = async (edge: EdgeNodeRow) => {
    setBusy(true)
    try {
      const res = await issuePairingCodeAction(edge.id)
      if (res.success) setPairing({ edge, code: res.code, expiresAt: res.expiresAt })
      else toast({ variant: 'destructive', title: 'No se pudo generar el código', description: res.error })
    } finally {
      setBusy(false)
    }
  }

  const openDetail = async (edge: EdgeNodeRow) => {
    setBusy(true)
    try {
      const [blocks, rejected] = await Promise.all([getEdgeBlocksAction(edge.id), getRejectedCommandsAction(edge.id)])
      setDetail({ edge, blocks, rejected })
    } finally {
      setBusy(false)
    }
  }

  if (!canRead) {
    return (
      <div>
        <PageHeader title="Equipos para vender" backHref="/admin" />
        <p className="py-8 text-center text-muted-foreground">No tienes permiso para ver los equipos.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Equipos para vender"
        subtitle="Celulares, tablets, PC y servidores que venden sin internet y envían las ventas después."
        backHref="/admin"
        actions={
          canManage && (
            <Button size="sm" className="bg-orange-500 text-white hover:bg-orange-600" onClick={() => setForm({ edge: null })}>
              <Plus className="mr-1 h-4 w-4" /> Nuevo equipo
            </Button>
          )
        }
      />

      {edges.length === 0 ? (
        <p className="rounded-md border border-dashed py-8 text-center text-sm text-muted-foreground">
          Todavía no hay equipos. Cada caja se maneja desde la nube hasta que la asignes a uno.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {edges.map((edge) => {
            const revoked = edge.status === 'REVOKED'
            return (
              <li key={edge.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
                {edge.isBrowser ? <Smartphone className="h-4 w-4 shrink-0 text-orange-500" /> : <Server className="h-4 w-4 shrink-0 text-orange-500" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{edge.name}</span>
                    {revoked ? <Badge variant="destructive">Revocado</Badge> : edge.paired ? <Badge className="bg-green-600 text-white hover:bg-green-600">Emparejado</Badge> : <Badge variant="outline">Sin emparejar</Badge>}
                    {edge.rejectedCount > 0 && (
                      <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="mr-1 h-3 w-3" /> {edge.rejectedCount} rechazado{edge.rejectedCount === 1 ? '' : 's'}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {edge.checkouts.length ? edge.checkouts.map((c) => c.name).join(' · ') : 'Sin cajas asignadas'}
                    {' — '}último contacto {relativeTime(edge.lastSeenAt)}
                    {edge.version ? ` · v${edge.version}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" title="Ver bloques de números y rechazados" aria-label={`Detalle de ${edge.name}`} disabled={busy} onClick={() => openDetail(edge)}>
                    <Eye className="h-4 w-4" />
                  </Button>
                  {canManage && (
                    <>
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="Código de emparejamiento" aria-label={`Código de emparejamiento de ${edge.name}`} disabled={busy || revoked} onClick={() => generateCode(edge)}>
                        <KeyRound className="h-4 w-4 text-blue-500" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="Cajas asignadas" aria-label={`Editar cajas de ${edge.name}`} disabled={busy} onClick={() => setForm({ edge })}>
                        <Edit className="h-4 w-4 text-blue-500" />
                      </Button>
                      {revoked ? (
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Reactivar" aria-label={`Reactivar ${edge.name}`} disabled={busy} onClick={() => run(() => setEdgeRevokedAction(edge.id, false), 'Equipo reactivado')}>
                          <RotateCcw className="h-4 w-4 text-green-600" />
                        </Button>
                      ) : (
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Revocar" aria-label={`Revocar ${edge.name}`} disabled={busy} onClick={() => setConfirm({ kind: 'revoke', edge })}>
                          <Ban className="h-4 w-4 text-amber-600" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="Eliminar" aria-label={`Eliminar ${edge.name}`} disabled={busy} onClick={() => setConfirm({ kind: 'delete', edge })}>
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <EdgeForm
        state={form}
        checkouts={checkouts}
        busy={busy}
        onClose={() => setForm(null)}
        onSubmit={async (name, ids, browser) => {
          const edge = form?.edge
          const ok = await run(() => (edge ? setEdgeCheckoutsAction(edge.id, ids) : createEdgeNodeAction({ name, checkoutIds: ids, browser })), edge ? 'Cajas actualizadas' : 'Equipo creado')
          if (ok) setForm(null)
        }}
      />

      <Dialog open={!!pairing} onOpenChange={(open) => !open && setPairing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Código de emparejamiento</DialogTitle>
            <DialogDescription>
              {pairing?.edge.isBrowser ? (
                <>En «{pairing.edge.name}» abre <strong>{window.location.origin}/caja</strong> y escribe este código. </>
              ) : (
                <>Escríbelo en el equipo de «{pairing?.edge.name}» con <code>biller-edge pair --code …</code>. </>
              )}
              Sirve una sola vez y vence en 15 minutos;
              no se puede volver a ver.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-center gap-2 rounded-md bg-muted py-6">
            <span className="font-mono text-3xl font-bold tracking-widest" data-testid="pairing-code">{pairing?.code}</span>
            <Button variant="ghost" size="icon" aria-label="Copiar código" onClick={() => { navigator.clipboard?.writeText(pairing?.code ?? ''); toast({ title: 'Código copiado' }) }}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-center text-xs text-muted-foreground">Vence a las {pairing ? new Date(pairing.expiresAt).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' }) : ''}.</p>
          <DialogFooter><Button onClick={() => setPairing(null)}>Listo</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail?.edge.name}</DialogTitle>
            <DialogDescription>
              Último envío {relativeTime(detail?.edge.lastPushAt ?? null)} · última descarga {relativeTime(detail?.edge.lastPullAt ?? null)}
            </DialogDescription>
          </DialogHeader>
          <section>
            <h3 className="mb-1 text-sm font-semibold">Bloques de números de factura</h3>
            {detail?.blocks.length ? (
              <ul className="divide-y rounded-md border text-sm">
                {detail.blocks.map((b) => (
                  <li key={b.id} className="px-3 py-2">
                    <p className="font-medium">{b.checkoutName}: {b.prefix}-{b.middle}-{String(b.fromSeq).padStart(7, '0')} a {String(b.toSeq).padStart(7, '0')}</p>
                    <p className="text-xs text-muted-foreground">{b.used} usados · {b.remaining} disponibles</p>
                    {b.gaps.length > 0 && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                        Números saltados: {b.gaps.slice(0, 12).join(', ')}{b.gaps.length > 12 ? ` y ${b.gaps.length - 12} más` : ''}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Todavía no reservó números.</p>
            )}
          </section>
          <section>
            <h3 className="mb-1 text-sm font-semibold">Rechazados por la nube</h3>
            {detail?.rejected.length ? (
              <ul className="divide-y rounded-md border text-sm">
                {detail.rejected.map((r) => (
                  <li key={r.commandId} className="px-3 py-2">
                    <p><span className="font-mono text-xs">{r.code}</span> · {r.type} · {relativeTime(r.receivedAt)}</p>
                    <p className="text-xs text-muted-foreground">{r.message}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-1 text-sm text-muted-foreground"><Check className="h-4 w-4 text-green-600" /> Nada rechazado.</p>
            )}
          </section>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'delete' ? 'Eliminar' : 'Revocar'} «{confirm?.edge.name}»</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'delete'
                ? 'Sus cajas vuelven a manejarse desde la nube. El equipo del negocio dejará de sincronizar y las ventas que no haya enviado no se podrán recibir.'
                : 'El equipo del negocio dejará de sincronizar enseguida y no podrá seguir vendiendo. Puedes reactivarlo después.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={async () => {
                const c = confirm
                setConfirm(null)
                if (!c) return
                await run(() => (c.kind === 'delete' ? deleteEdgeNodeAction(c.edge.id) : setEdgeRevokedAction(c.edge.id, true)), c.kind === 'delete' ? 'Equipo eliminado' : 'Equipo revocado')
              }}
            >
              {confirm?.kind === 'delete' ? 'Eliminar' : 'Revocar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Create (type + name + checkouts) or edit (checkouts only) a device. */
function EdgeForm({ state, checkouts, busy, onClose, onSubmit }: {
  state: { edge: EdgeNodeRow | null } | null
  checkouts: AssignableCheckout[]
  busy: boolean
  onClose: () => void
  onSubmit: (name: string, checkoutIds: string[], browser: boolean) => void
}) {
  const edge = state?.edge ?? null
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [browser, setBrowser] = useState(true)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)

  // Load the form when it opens (React key: the edge id, or "new")
  const key = state ? (edge?.id ?? 'new') : null
  if (key !== loadedFor) {
    setLoadedFor(key)
    setName(edge?.name ?? '')
    setBrowser(edge?.isBrowser ?? true)
    setSelected(edge?.checkouts.map((c) => c.id) ?? [])
  }

  const available = checkouts.filter((c) => !c.edgeNodeId || c.edgeNodeId === edge?.id)
  const toggle = (id: string, on: boolean) => setSelected((prev) => (!on ? prev.filter((x) => x !== id) : browser ? [id] : [...prev, id]))

  return (
    <Dialog open={!!state} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{edge ? `Cajas de «${edge.name}»` : 'Nuevo equipo'}</DialogTitle>
          <DialogDescription>
            Una caja se maneja desde la nube <strong>o</strong> desde un equipo, nunca desde los dos.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {!edge && (
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de equipo">
              {[{ value: true, label: 'Celular, tablet o PC' }, { value: false, label: 'Servidor local' }].map(({ value, label }) => (
                <Button key={label} type="button" role="radio" aria-checked={browser === value} variant={browser === value ? 'default' : 'outline'} disabled={busy} onClick={() => { setBrowser(value); setSelected([]) }}>
                  {label}
                </Button>
              ))}
            </div>
          )}
          {!edge && (
            <div className="space-y-1">
              <Label htmlFor="edge-name" className="text-xs text-muted-foreground">Nombre</Label>
              <Input id="edge-name" className="h-9" placeholder="Local Centro" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{browser ? 'Caja que maneja (una sola)' : 'Cajas que maneja'}</Label>
            {available.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay cajas disponibles.</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-auto rounded-md border p-2">
                {available.map((c) => (
                  <li key={c.id} className="flex items-center gap-2">
                    <Checkbox id={`co-${c.id}`} checked={selected.includes(c.id)} disabled={busy} onCheckedChange={(on) => toggle(c.id, on === true)} />
                    <Label htmlFor={`co-${c.id}`} className="text-sm font-normal">{c.name}</Label>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Las cajas no marcadas siguen en la nube.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button className="bg-orange-500 text-white hover:bg-orange-600" disabled={busy || (!edge && !name.trim()) || (browser && selected.length !== 1)} onClick={() => onSubmit(name, selected, browser)}>
            {busy ? 'Guardando…' : edge ? 'Guardar' : 'Crear'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
