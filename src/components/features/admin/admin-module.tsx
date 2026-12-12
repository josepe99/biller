'use client'

import { PageHeader } from '@/components/layout/page-header'
import OverviewModule from './overview-module'
import ReportsModule from './reports-module'
import { useState } from 'react'

export default function AdminModule({ permissions }: { permissions?: string[] }) {
  const [adminSubModule, setAdminSubModule] = useState<'overview' | 'reports'>('overview')

  if (adminSubModule === 'reports') {
    return <ReportsModule onBack={() => setAdminSubModule('overview')} />
  }

  return (
    <div className="p-3">
      <PageHeader title="Administración" subtitle="Gestiona el sistema, usuarios y reportes" />
      <OverviewModule onSelect={setAdminSubModule} permissions={permissions} />
    </div>
  )
}
