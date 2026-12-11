import { SettingsPageClient } from "@/components/features/admin/settings/settings-page-client";
import { getSettingsAction } from "@/lib/actions/settingActions";
import { getPosAdminConfigAction } from "@/lib/actions/pos";
import { getEmailSenderAction } from "@/lib/actions/emailActions";
import { getInactivityConfig } from "@/lib/services/inactivity.service";
import { getServerPermissions } from "@/lib/utils/server-auth";

export const dynamic = "force-dynamic";

/** Server-rendered: every settings block (and its values) is in the first HTML. */
export default async function SettingsPage() {
  const [permissions, settings, inactivity, pos, emailSender] = await Promise.all([
    getServerPermissions(),
    getSettingsAction(),
    getInactivityConfig(),
    getPosAdminConfigAction(),
    getEmailSenderAction(),
  ]);

  return (
    <SettingsPageClient
      initialSettings={settings}
      permissions={permissions}
      initialInactivity={inactivity}
      initialPos={pos}
      initialEmailSender={emailSender}
    />
  );
}
