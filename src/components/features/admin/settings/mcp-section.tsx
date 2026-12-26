'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from '@/hooks/use-toast'
import { friendlyActionError } from '@/lib/utils/action-error'
import { formatShortDateTime } from '@/lib/utils/date-format'
import { createMcpTokenAction, revokeMcpTokenAction, type McpOverview } from '@/lib/actions/mcpActions'

/** Keys for asking about the company from an AI client, and what was asked with them. */
export function McpSection({ initial }: { initial: McpOverview }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [created, setCreated] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
      router.refresh()
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo completar', description: friendlyActionError(error, 'Intenta de nuevo.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="m-3">
      <CardHeader>
        <CardTitle>Consultas con IA (MCP)</CardTitle>
        <CardDescription>
          Claves de solo lectura para preguntar por ventas y stock desde un asistente de IA. Dirección del servidor:{' '}
          <code>/api/mcp</code> en el mismo dominio de esta página.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            run(async () => {
              setCreated((await createMcpTokenAction(name)).token)
              setName('')
            })
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la clave" className="max-w-xs" />
          <Button type="submit" disabled={busy}>Crear clave</Button>
        </form>

        {created && (
          <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <p>Copiá la clave ahora: no se vuelve a mostrar. Cualquiera que la tenga puede ver tus ventas.</p>
            <code className="mt-1 block break-all">{created}</code>
          </div>
        )}

        <ul className="space-y-2">
          {initial.tokens.map((token) => (
            <li key={token.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <span>
                <strong>{token.name}</strong> · creada {formatShortDateTime(token.createdAt)} ·{' '}
                {token.lastUsedAt ? `último uso ${formatShortDateTime(token.lastUsedAt)}` : 'sin usar'}
              </span>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => run(async () => void (await revokeMcpTokenAction(token.id)))}>
                Revocar
              </Button>
            </li>
          ))}
          {initial.tokens.length === 0 && <li className="text-sm text-muted-foreground">No hay claves activas.</li>}
        </ul>

        {initial.queries.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-medium">Últimas consultas</h3>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {initial.queries.map((query) => (
                <li key={query.id} className="break-all">
                  {formatShortDateTime(query.createdAt)} · {query.tokenName} · {query.tool} {JSON.stringify(query.arguments)}
                  {!query.ok && ' · falló'}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
