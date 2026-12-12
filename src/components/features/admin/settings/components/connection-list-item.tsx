import type { Connection } from '@prisma/client'
import { Edit, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { CONNECTION_TYPE_LABELS, type ConnectionTypeName } from '@/lib/constants/connections'

interface Props {
  connection: Connection
  busy: boolean
  canUpdate: boolean
  canDelete: boolean
  onToggle: (checked: boolean) => void
  onEdit: () => void
  onDelete: () => void
}

const typeLabel = (type: string) => CONNECTION_TYPE_LABELS[type as ConnectionTypeName] ?? type

/** One connection row: name, type, badges, status switch, edit and remove. */
export function ConnectionListItem({ connection, busy, canUpdate, canDelete, onToggle, onEdit, onDelete }: Props) {
  const active = connection.status === 'ACTIVE'
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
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
          onCheckedChange={onToggle}
          aria-label={active ? `Desactivar ${connection.name}` : `Activar ${connection.name}`}
          title={active ? 'Desactivar' : 'Activar'}
        />
        {canUpdate && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={busy}
            onClick={onEdit}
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
            onClick={onDelete}
            aria-label={`Eliminar ${connection.name}`}
            title="Eliminar"
          >
            <Trash2 className="h-4 w-4 text-red-500" />
          </Button>
        )}
      </div>
    </li>
  )
}
