'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Connection } from '@prisma/client'
import { AlertTriangle, Edit, Plug, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from '@/hooks/use-toast'
import { CONNECTION_TYPE_LABELS, type ConnectionTypeName } from '@/lib/constants/connections'
import {
  deleteConnectionAction,
  saveConnectionAction,
  setConnectionStatusAction,
} from '@/lib/actions/connectionActions'
import { describeConnectionImpact } from '@/lib/utils/connection-impact'
import { friendlyActionError } from '@/lib/utils/action-error'
import { ConnectionFormDialog, type ConnectionFormValues } from './connection-form-dialog'

interface Props {
  initialConnections: Connection[]
  canCreate: boolean
  canUpdate: boolean
  canDelete: boolean
}

type Result = { success: true; connections: Connection[] } | { success: false; error: string }
type Pending = { kind: 'delete' | 'disable'; connection: Connection }

const typeLabel = (type: string) => CONNECTION_TYPE_LABELS[type as ConnectionTypeName] ?? type

/**
 * Minimal list of connections (mailbox, POS, printer...). Each row: name, type, status switch,
 * edit and remove. Removing / disabling shows what changes (new default, or no default left).
 * No type needs to have a connection.
 */
export function ConnectionsSection({ initialConnections, canCreate, canUpdate, canDelete }: Props) {
  const router = useRouter()
  const [connections, setConnections] = useState<Connection[]>(initialConnections)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Connection | null>(null)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)

  const impact = useMemo(
    () => (pending ? describeConnectionImpact(pending.connection, connections) : null),
    [pending, connections],
  )

  /** Runs a server action that returns the refreshed list. */
  const run = async (action: () => Promise<Result>, success: string) => {
    try {
      const result = await action()
      if (result.success) {
        setConnections(result.connections)
        toast({ title: success })
        router.refresh() // the email / POS cards read the default connection
        return true
      }
      toast({ variant: 'destructive', title: 'No se pudo completar la acción', description: result.error })
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo completar la acción', description: friendlyActionError(error) })
    }
    return false
  }

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (connection: Connection) => {
    setEditing(connection)
    setFormOpen(true)
  }

  const submitForm = async (values: ConnectionFormValues) => {
    setSaving(true)
    const ok = await run(
      () => saveConnectionAction(values) as Promise<Result>,
      values.id ? 'Conexión actualizada' : 'Conexión creada',
    )
    setSaving(false)
    if (ok) setFormOpen(false)
  }

  const applyStatus = async (connection: Connection, status: 'ACTIVE' | 'INACTIVE') => {
    setBusyId(connection.id)
    await run(
      () => setConnectionStatusAction(connection.id, status) as Promise<Result>,
      status === 'ACTIVE' ? 'Conexión activada' : 'Conexión desactivada',
    )
    setBusyId(null)
  }

  const toggle = (connection: Connection, checked: boolean) => {
    if (checked) return applyStatus(connection, 'ACTIVE')
    // Disabling only needs a confirmation when something changes (new default / none left)
    if (describeConnectionImpact(connection, connections).messages.length > 0) {
      setPending({ kind: 'disable', connection })
    } else {
      applyStatus(connection, 'INACTIVE')
    }
  }

  const confirmPending = async () => {
    if (!pending) return
    const { kind, connection } = pending
    setPending(null)
    setBusyId(connection.id)
    if (kind === 'delete') {
      await run(() => deleteConnectionAction(connection.id) as Promise<Result>, 'Conexión eliminada')
    } else {
      await run(() => setConnectionStatusAction(connection.id, 'INACTIVE') as Promise<Result>, 'Conexión desactivada')
    }
    setBusyId(null)
  }

  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Plug className="h-4 w-4 text-orange-500" /> Lista de conexiones
          </h2>
          <p className="text-xs text-muted-foreground">
            Correo, POS, impresora y otras. Ningún tipo es obligatorio. La principal de cada tipo es la que se usa primero.
          </p>
        </div>
        {canCreate && (
          <Button size="sm" className="bg-orange-500 text-white hover:bg-orange-600" onClick={openCreate}>
            <Plus className="mr-1 h-4 w-4" /> Nueva conexión
          </Button>
        )}
      </div>

      {connections.length === 0 ? (
        <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
          No hay conexiones. {canCreate ? 'Crea la primera con «Nueva conexión».' : ''}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {connections.map((connection) => {
            const active = connection.status === 'ACTIVE'
            const busy = busyId === connection.id
            return (
              <li key={connection.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-2 ${active ? '' : 'text-muted-foreground'}`}>
                  <span className="truncate font-medium">{connection.name}</span>
                  <Badge variant="secondary" className="shrink-0">{typeLabel(connection.type)}</Badge>
                  {connection.isDefault && (
                    <Badge className="shrink-0 bg-orange-500 text-white hover:bg-orange-500">Principal</Badge>
                  )}
                  {!active && <Badge variant="outline" className="shrink-0">Desactivada</Badge>}
                </div>
                <div className="flex items-center gap-1">
                  <Switch
                    checked={active}
                    disabled={!canUpdate || busy}
                    onCheckedChange={(checked) => toggle(connection, checked)}
                    aria-label={active ? `Desactivar ${connection.name}` : `Activar ${connection.name}`}
                    title={active ? 'Desactivar' : 'Activar'}
                  />
                  {canUpdate && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      disabled={busy}
                      onClick={() => openEdit(connection)}
                      aria-label={`Editar ${connection.name}`}
                      title="Editar"
                    >
                      <Edit className="h-4 w-4 text-blue-500" />
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      disabled={busy}
                      onClick={() => setPending({ kind: 'delete', connection })}
                      aria-label={`Eliminar ${connection.name}`}
                      title="Eliminar"
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <ConnectionFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        connection={editing}
        saving={saving}
        onSubmit={submitForm}
      />

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === 'delete' ? 'Eliminar' : 'Desactivar'} conexión «{pending?.connection.name}»
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  {pending?.kind === 'delete'
                    ? '¿Seguro que quieres eliminar esta conexión? No se podrá usar más.'
                    : 'La conexión dejará de usarse hasta que la vuelvas a activar.'}
                </p>
                {impact?.messages.map((message) => (
                  <p
                    key={message}
                    className={`flex items-start gap-2 rounded-md border p-2 text-sm ${
                      impact.severe
                        ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
                        : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{message}</span>
                  </p>
                ))}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmPending} className="bg-red-600 hover:bg-red-700">
              {pending?.kind === 'delete' ? 'Eliminar' : 'Desactivar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
