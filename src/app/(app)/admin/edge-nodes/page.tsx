import { EdgeNodesClient } from '@/components/features/admin/edge-nodes/edge-nodes-client'
import { getAssignableCheckoutsAction, getEdgeNodesAction } from '@/lib/actions/edgeNodeActions'
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth'

export const dynamic = 'force-dynamic'

/** Local (edge) servers: server-rendered, the list is in the first HTML. */
export default async function EdgeNodesPage() {
  const access = accessFor(await getServerPermissions(), 'settings')
  const [edges, checkouts] = access.read
    ? await Promise.all([getEdgeNodesAction(), getAssignableCheckoutsAction()])
    : [[], []]

  return (
    <EdgeNodesClient
      initialEdges={edges}
      initialCheckouts={checkouts}
      canRead={access.read}
      canManage={access.update || access.manage}
    />
  )
}
