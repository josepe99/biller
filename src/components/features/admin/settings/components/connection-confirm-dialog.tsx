import type { Connection } from '@prisma/client'
import { AlertTriangle } from 'lucide-react'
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
import type { describeConnectionImpact } from '@/lib/utils/connection-impact'

/** A delete / disable waiting for confirmation. */
export type PendingConnectionAction = { kind: 'delete' | 'disable'; connection: Connection }

interface Props {
  pending: PendingConnectionAction | null
  /** What changes if it goes ahead (new default, or none left) */
  impact: ReturnType<typeof describeConnectionImpact> | null
  onCancel: () => void
  onConfirm: () => void
}

/** Confirms removing or disabling a connection and warns about its impact. */
export function ConnectionConfirmDialog({ pending, impact, onCancel, onConfirm }: Props) {
  const isDelete = pending?.kind === 'delete'
  return (
    <AlertDialog open={pending !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isDelete ? 'Eliminar' : 'Desactivar'} conexión «{pending?.connection.name}»
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                {isDelete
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
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 hover:bg-red-700">
            {isDelete ? 'Eliminar' : 'Desactivar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
