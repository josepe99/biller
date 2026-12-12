'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Connection } from '@prisma/client'
import { Plug, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import {
  deleteConnectionAction,
  saveConnectionAction,
  setConnectionStatusAction,
} from '@/lib/actions/connectionActions'
import { describeConnectionImpact } from '@/lib/utils/connection-impact'
import { friendlyActionError } from '@/lib/utils/action-error'
import { ConnectionFormDialog, type ConnectionFormValues } from './connection-form-dialog'
import { ConnectionListItem } from './components/connection-list-item'
import { ConnectionConfirmDialog, type PendingConnectionAction } from './components/connection-confirm-dialog'
import { SettingsSection } from './components/settings-section'

interface Props {
  initialConnections: Connection[]
  canCreate: boolean
  canUpdate: boolean
  canDelete: boolean
}

type Result = { success: true; connections: Connection[] } | { success: false; error: string }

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
  const [pending, setPending] = useState<PendingConnectionAction | null>(null)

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
    <SettingsSection
      icon={Plug}
      title="Lista de conexiones"
      description="Correo, POS, impresora y otras. Ningún tipo es obligatorio. La principal de cada tipo es la que se usa primero."
      actions={
        canCreate && (
          <Button size="sm" className="bg-orange-500 text-white hover:bg-orange-600" onClick={openCreate}>
            <Plus className="mr-1 h-4 w-4" /> Nueva conexión
          </Button>
        )
      }
    >
      {connections.length === 0 ? (
        <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
          No hay conexiones. {canCreate ? 'Crea la primera con «Nueva conexión».' : ''}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {connections.map((connection) => (
            <ConnectionListItem
              key={connection.id}
              connection={connection}
              busy={busyId === connection.id}
              canUpdate={canUpdate}
              canDelete={canDelete}
              onToggle={(checked) => toggle(connection, checked)}
              onEdit={() => openEdit(connection)}
              onDelete={() => setPending({ kind: 'delete', connection })}
            />
          ))}
        </ul>
      )}

      <ConnectionFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        connection={editing}
        saving={saving}
        onSubmit={submitForm}
      />

      <ConnectionConfirmDialog
        pending={pending}
        impact={impact}
        onCancel={() => setPending(null)}
        onConfirm={confirmPending}
      />
    </SettingsSection>
  )
}
