"use client"

import { Settings, Users, Tag, BarChart, Receipt, Server } from 'lucide-react'
import { GsIcon } from '@/components/ui/gs-icon'
import { useAuth } from '@/components/auth/auth-provider'
import Link from 'next/link'

interface OverviewModuleProps {
  onSelect: (module: 'reports') => void
  /** Server-resolved permissions; falls back to the client auth context when omitted */
  permissions?: string[]
}

interface Entry {
  href: string
  title: string
  description: string
  icon: React.ReactNode
  /** any of these permissions grants access */
  anyOf: string[]
}

const icon = 'h-5 w-5'

const ENTRIES: Entry[] = [
  { href: '/admin/settings', title: 'Configuración', description: 'IVA, moneda, inactividad.', icon: <Settings className={icon} />, anyOf: ['settings:read', 'settings:manage'] },
  { href: '/admin/users', title: 'Usuarios', description: 'Gestionar usuarios y accesos.', icon: <Users className={icon} />, anyOf: ['users:manage'] },
  { href: '/admin/categories', title: 'Categorías', description: 'Organizar productos.', icon: <Tag className={icon} />, anyOf: ['categories:manage'] },
  { href: '/admin/roles', title: 'Roles', description: 'Crear y editar roles de usuario.', icon: <Users className={icon} />, anyOf: ['roles:manage'] },
  { href: '/admin/reports', title: 'Reportes', description: 'Productos más vendidos, cajeros top.', icon: <BarChart className={icon} />, anyOf: ['reports:manage'] },
  { href: '/admin/credit-notes', title: 'Notas de crédito', description: 'Devoluciones y ajustes.', icon: <Receipt className={icon} />, anyOf: ['creditNotes:manage', 'creditNotes:read'] },
  { href: '/admin/checkouts', title: 'Cajas', description: 'Administrar cajas y turnos.', icon: <GsIcon circled className={icon} />, anyOf: ['cashRegister:manage', 'cashRegister:read'] },
  { href: '/admin/edge-nodes', title: 'Equipos para vender', description: 'Celulares, tablets y PC que venden sin internet.', icon: <Server className={icon} />, anyOf: ['settings:manage'] },
]

/** Minimal link tiles (icon + title + one line); no cards or fixed heights. */
export default function OverviewModule(props: OverviewModuleProps) {
  const { permissions: clientPermissions } = useAuth()
  const permissions = props.permissions ?? clientPermissions
  const visible = ENTRIES.filter((e) => e.anyOf.some((p) => permissions.includes(p)))

  return (
    <nav className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label="Secciones de administración">
      {visible.map((e) => (
        <Link
          key={e.href}
          href={e.href}
          className="flex items-center gap-3 rounded-lg border px-3 py-3 transition-colors hover:bg-muted"
        >
          <span className="text-orange-500">{e.icon}</span>
          <span className="min-w-0">
            <span className="block font-medium">{e.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{e.description}</span>
          </span>
        </Link>
      ))}
    </nav>
  )
}
