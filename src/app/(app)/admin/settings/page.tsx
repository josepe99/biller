import { SettingsPageClient } from "@/components/features/admin/settings/settings-page-client";
import { McpSection } from "@/components/features/admin/settings/mcp-section";
import { getMcpOverviewAction } from "@/lib/actions/mcpActions";
import { getEntitlements } from "@/lib/services/entitlements.service";
import { getSessionUser } from "@/lib/utils/guard";
import { getSettingsAction } from "@/lib/actions/settingActions";
import { getConnectionsAction } from "@/lib/actions/connectionActions";
import { getInactivityConfig } from "@/lib/services/inactivity.service";
import { accessFor, getServerPermissions } from "@/lib/utils/server-auth";

export const dynamic = "force-dynamic";

/** Server-rendered: every settings block (and its values) is in the first HTML. */
export default async function SettingsPage() {
  const permissions = await getServerPermissions();
  // Without read access the client shows its "no access" screen: nothing to load
  const canRead = accessFor(permissions, "settings").read;
  const [settings, inactivity, connections] = await Promise.all([
    canRead ? getSettingsAction() : [],
    getInactivityConfig(),
    canRead ? getConnectionsAction() : [],
  ]);

  // AI queries: only for admins of a plan that includes them
  const isAdmin = (await getSessionUser())?.role === "ADMIN";
  const mcp = isAdmin && (await getEntitlements()).mcp ? await getMcpOverviewAction() : null;

  return (
    <>
      <SettingsPageClient
        initialSettings={settings}
        initialConnections={connections}
        permissions={permissions}
        initialInactivity={inactivity}
      />
      {mcp && <McpSection initial={mcp} />}
    </>
  );
}
