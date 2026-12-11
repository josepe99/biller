'use server'

import type { Prisma } from '@prisma/client'
import { CONNECTION_TYPES, type ConnectionTypeName } from '@/lib/constants/connections'
import { connectionController } from '@/lib/controllers/connection.controller'
import { DuplicateConnectionError } from '@/lib/datasources/connection.datasource'
import { SECRET_MASK, maskSecrets, restoreSecrets } from '@/lib/utils/secrets'
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth'

/** Secrets (password, privateKey...) inside `config` are masked before leaving the server. */
const toClient = <T extends { config: unknown }>(row: T): T => ({ ...row, config: maskSecrets(row.config) })

const isType = (value: string): value is ConnectionTypeName =>
  (CONNECTION_TYPES as readonly string[]).includes(value)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

async function freshList() {
  return (await connectionController.list()).map(toClient)
}

type Failure = { success: false; error: string }
const fail = (error: string): Failure => ({ success: false, error })

export async function getConnectionsAction(type?: string) {
  const access = accessFor(await getServerPermissions(), 'settings')
  if (!access.read) return []
  const rows = await connectionController.list(type && isType(type) ? type : undefined)
  return rows.map(toClient)
}

/**
 * Creates (no `id`) or edits (with `id`) a connection. Masked secrets coming back from the form
 * keep the stored value, so passwords never have to travel to the browser to be edited.
 * Returns the refreshed list.
 */
export async function saveConnectionAction(input: {
  id?: string
  type: string
  name: string
  description?: string | null
  config: Record<string, unknown>
  status?: 'ACTIVE' | 'INACTIVE'
  /** true = becomes THE default of its type (any previous default is unset) */
  isDefault?: boolean
}) {
  const access = accessFor(await getServerPermissions(), 'settings')
  if (input.id ? !access.update : !access.create) return fail('No autorizado')
  if (!isType(input.type)) return fail('Tipo de conexión no válido')
  const name = input.name?.trim()
  if (!name) return fail('El nombre es obligatorio')
  if (!input.config || typeof input.config !== 'object' || Array.isArray(input.config)) {
    return fail('La configuración no es válida')
  }

  try {
    const existing = input.id ? await connectionController.getById(input.id) : null
    if (input.id && !existing) return fail('La conexión ya no existe')
    if (existing && existing.type !== input.type) return fail('No se puede cambiar el tipo de una conexión')

    const config = restoreSecrets(existing?.config, input.config) as Record<string, unknown>

    if (input.type === 'EMAIL') {
      const user = String(config.user ?? '').trim()
      if (!EMAIL_RE.test(user)) return fail('El correo no es válido')
      if (!config.password || config.password === SECRET_MASK) return fail('La contraseña es obligatoria')
    }

    const status: 'ACTIVE' | 'INACTIVE' | undefined =
      input.status === 'INACTIVE' ? 'INACTIVE' : input.status === 'ACTIVE' ? 'ACTIVE' : undefined
    const data = {
      name,
      description: input.description,
      config: config as Prisma.InputJsonValue,
      status,
      isDefault: input.isDefault,
    }
    if (existing) await connectionController.update(existing.id, data)
    else await connectionController.create({ type: input.type, ...data })
    return { success: true as const, connections: await freshList() }
  } catch (error) {
    if (error instanceof DuplicateConnectionError) return fail(error.message)
    console.error('Error saving connection:', error)
    return fail('No se pudo guardar la conexión')
  }
}

/** Enable / disable. Disabling the default hands the default to the next active connection (if any). */
export async function setConnectionStatusAction(id: string, status: 'ACTIVE' | 'INACTIVE') {
  const access = accessFor(await getServerPermissions(), 'settings')
  if (!access.update) return fail('No autorizado')
  try {
    const row = await connectionController.setStatus(id, status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE')
    if (!row) return fail('La conexión ya no existe')
    return { success: true as const, connections: await freshList() }
  } catch (error) {
    console.error('Error changing connection status:', error)
    return fail('No se pudo cambiar el estado de la conexión')
  }
}

/** Makes a connection the default of its type (the previous default stops being it). Must be ACTIVE. */
export async function setDefaultConnectionAction(id: string) {
  const access = accessFor(await getServerPermissions(), 'settings')
  if (!access.update) return fail('No autorizado')
  try {
    const row = await connectionController.setDefault(id)
    if (!row) return fail('Solo una conexión activa puede ser la principal')
    return { success: true as const, connections: await freshList() }
  } catch (error) {
    console.error('Error setting default connection:', error)
    return fail('No se pudo cambiar la conexión principal')
  }
}

/** Soft delete. If it was the default, the next active connection (oldest first) takes over. */
export async function deleteConnectionAction(id: string) {
  const access = accessFor(await getServerPermissions(), 'settings')
  if (!access.delete) return fail('No autorizado')
  try {
    await connectionController.softDelete(id)
    return { success: true as const, connections: await freshList() }
  } catch (error) {
    console.error('Error deleting connection:', error)
    return fail('No se pudo eliminar la conexión')
  }
}
