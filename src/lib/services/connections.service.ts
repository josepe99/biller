import type { Connection, ConnectionType, Prisma } from '@prisma/client'
import { connectionController } from '@/lib/controllers/connection.controller'
import {
  DEFAULT_CONNECTION_NAME,
  isEmailConfigComplete,
  normalizeEmailConfig,
  smtpDefaultsFor,
  type EmailConnectionConfig,
} from '@/lib/constants/connections'

/**
 * Server-side access to connection configs INCLUDING secrets. Everything that needs a connection
 * (SMTP sender, POS terminal, printer...) reads it from here, i.e. from the database, never from .env.
 */

/* ------------------------- default + fallback logic ------------------------ */

export interface ConnectionFailure {
  connectionId: string
  name: string
  error: string
}

export type ConnectionAttempt<T> =
  | {
      ok: true
      value: T
      /** The connection that finally worked (the default unless it failed) */
      connection: { id: string; name: string; isDefault: boolean }
      /** Connections tried before this one that failed */
      failures: ConnectionFailure[]
    }
  | { ok: false; failures: ConnectionFailure[] }

/**
 * Runs `attempt` with the ACTIVE connections of a type in priority order: the default first and,
 * if it fails (throws), the others by creation date. Returns the first success, or every failure.
 */
export async function tryConnections<T>(
  type: ConnectionType,
  attempt: (connection: Connection) => Promise<T>,
): Promise<ConnectionAttempt<T>> {
  const connections = await connectionController.listOrdered(type, { onlyActive: true })
  const failures: ConnectionFailure[] = []
  for (const connection of connections) {
    try {
      const value = await attempt(connection)
      return {
        ok: true,
        value,
        connection: { id: connection.id, name: connection.name, isDefault: connection.isDefault },
        failures,
      }
    } catch (error) {
      failures.push({
        connectionId: connection.id,
        name: connection.name,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return { ok: false, failures }
}

/* --------------------------------- EMAIL ---------------------------------- */

/** Default EMAIL connection as the admin sees it (even when inactive). */
export async function getEmailConnection() {
  const row = await connectionController.getDefault('EMAIL')
  return { row, config: normalizeEmailConfig(row?.config), active: row?.status === 'ACTIVE' }
}

/** First ACTIVE + complete EMAIL config in priority order (default first), or null. */
export async function getActiveEmailConfig(): Promise<EmailConnectionConfig | null> {
  const rows = await connectionController.listOrdered('EMAIL', { onlyActive: true })
  for (const row of rows) {
    const config = normalizeEmailConfig(row.config)
    if (isEmailConfigComplete(config)) return config
  }
  return null
}

/**
 * Runs `send` with each ACTIVE email connection until one works: the default first, then the
 * others. Incomplete connections (no host / user / password) are skipped and reported as failures.
 *
 *   const result = await sendWithEmailFallback(async (smtp) => { ...transport.sendMail(...) })
 */
export function sendWithEmailFallback<T>(send: (config: EmailConnectionConfig, connection: Connection) => Promise<T>) {
  return tryConnections('EMAIL', async (connection) => {
    const config = normalizeEmailConfig(connection.config)
    if (!isEmailConfigComplete(config)) throw new Error('Conexión de correo incompleta (host, usuario o contraseña)')
    return send(config, connection)
  })
}

/**
 * Saves the mailbox of the default EMAIL connection. An empty password keeps the stored one.
 * When the mailbox changes, host / port / TLS are re-derived from its domain.
 */
export async function saveEmailConnection(input: { email: string; password?: string }) {
  const { row, config: current } = await getEmailConnection()
  const user = input.email.trim()
  const changed = user.toLowerCase() !== current.user.toLowerCase()
  const next = normalizeEmailConfig({
    ...current,
    user,
    password: input.password ? input.password : current.password,
    ...(changed ? smtpDefaultsFor(user) : {}),
  })
  await connectionController.upsert({
    type: 'EMAIL',
    name: row?.name ?? DEFAULT_CONNECTION_NAME,
    description: row?.description ?? 'Correo remitente para enviar facturas',
    config: next as unknown as Prisma.InputJsonValue,
    status: row?.status ?? 'ACTIVE',
    isDefault: row?.isDefault ?? true,
  })
  return next
}
