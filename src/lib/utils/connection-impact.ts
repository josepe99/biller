import {
  CONNECTION_TYPE_IMPACT,
  CONNECTION_TYPE_LABELS,
  type ConnectionTypeName,
} from '@/lib/constants/connections'

export interface ConnectionLike {
  id: string
  type: string
  name: string
  status: string
  isDefault: boolean
  createdAt: Date | string
}

export interface ConnectionImpact {
  /** Human readable consequences, shown before removing / disabling */
  messages: string[]
  /** true when the type would be left without any usable connection */
  severe: boolean
  /** Connection that will become the default instead (oldest ACTIVE by createdAt), if any */
  successor: ConnectionLike | null
}

const time = (value: Date | string) => new Date(value).getTime()

/**
 * What happens when `target` is removed or disabled. Mirrors the server rule: if the default goes
 * away, the oldest remaining ACTIVE connection of the same type becomes the default; if there is
 * none, the type has no default.
 */
export function describeConnectionImpact(target: ConnectionLike, all: ConnectionLike[]): ConnectionImpact {
  const none: ConnectionImpact = { messages: [], severe: false, successor: null }
  if (target.status !== 'ACTIVE') return none // an inactive connection is neither default nor in use

  const label = CONNECTION_TYPE_LABELS[target.type as ConnectionTypeName] ?? target.type
  const impact = CONNECTION_TYPE_IMPACT[target.type as ConnectionTypeName] ?? ''
  const others = all
    .filter((c) => c.type === target.type && c.id !== target.id && c.status === 'ACTIVE')
    .sort((a, b) => time(a.createdAt) - time(b.createdAt))

  if (others.length === 0) {
    return {
      messages: [
        `«${target.name}» es la única conexión activa de ${label}: no quedará ninguna conexión principal.`,
        impact,
      ].filter(Boolean),
      severe: true,
      successor: null,
    }
  }
  if (target.isDefault) {
    return {
      messages: [
        `«${target.name}» es la conexión principal de ${label}. «${others[0].name}» pasará a ser la principal.`,
      ],
      severe: false,
      successor: others[0],
    }
  }
  return none
}
