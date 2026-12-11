"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Settings as SettingsIcon, Plus, Edit, Eye, Save, X, ArrowLeft } from "lucide-react";
import { Settings, Connection } from "@prisma/client";
import { ConnectionsSection } from "@/components/features/admin/settings/connections-section";
import { getSettingsAction, createSettingsAction, updateSettingsAction } from "@/lib/actions/settingActions";
import { toast } from "@/hooks/use-toast";
import { friendlyActionError } from "@/lib/utils/action-error";
import { PageHeader } from "@/components/layout/page-header";
import { PosSettingsCard } from "@/components/features/admin/settings/pos-settings-card";
import { BusinessSettingsCard } from "@/components/features/admin/settings/business-settings-card";
import { EmailSenderCard } from "@/components/features/admin/settings/email-sender-card";
import type { InactivityConfig } from "@/lib/constants/inactivity";
import type { PosConfig } from "@/lib/constants/pos";
import { InactivitySettingsCard } from "@/components/features/admin/settings/inactivity-settings-card";
import { SettingsHeader } from "@/components/features/admin/settings/settings-header";
import { SettingsTableSection } from "@/components/features/admin/settings/settings-table-section";
import { SettingsFormDialog } from "@/components/features/admin/settings/settings-form-dialog";
import { SettingsViewDialog } from "@/components/features/admin/settings/settings-view-dialog";

const PERMISSION_CREATE = "settings:create";
const PERMISSION_UPDATE = "settings:update";
const PERMISSION_READ = "settings:read";
const PERMISSION_MANAGE = "settings:manage";

interface SettingsPageClientProps {
  /** Loaded on the server (secrets already masked) */
  initialSettings: Settings[];
  /** Connections (secrets masked) */
  initialConnections: Connection[];
  /** Permissions resolved on the server from the session */
  permissions: string[];
  initialInactivity: InactivityConfig;
  initialPos: { config: PosConfig; privateKeySet: boolean };
  initialEmailSender: { email: string; passwordSet: boolean };
}

export function SettingsPageClient({
  initialSettings,
  initialConnections,
  permissions,
  initialInactivity,
  initialPos,
  initialEmailSender,
}: SettingsPageClientProps) {
  const router = useRouter();

  const canManage = permissions.includes(PERMISSION_MANAGE);
  const canCreate = canManage || permissions.includes(PERMISSION_CREATE);
  const canUpdate = canManage || permissions.includes(PERMISSION_UPDATE);
  const canRead = canManage || permissions.includes(PERMISSION_READ);

  const [settings, setSettings] = useState<Settings[]>(initialSettings);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFormDialogOpen, setIsFormDialogOpen] = useState(false);
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [editingSettings, setEditingSettings] = useState<Settings | null>(null);
  const [viewingSettings, setViewingSettings] = useState<Settings | null>(null);

  const loadSettings = async () => {
    if (!canRead) {
      setError("No tienes permisos para ver las configuraciones");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const result = await getSettingsAction();
      if (result) {
        setSettings(Array.isArray(result) ? result : [result]);
        setError(null);
      } else {
        setError("Error al cargar configuraciones");
      }
    } catch (error) {
      const message = friendlyActionError(error, "Error al cargar configuraciones");
      setError(message);
      toast({ variant: "destructive", title: "No se pudieron cargar las configuraciones", description: message });
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    router.push("/admin");
  };

  const handleFormDialogChange = (open: boolean) => {
    setIsFormDialogOpen(open);
    if (!open) {
      setEditingSettings(null);
    }
  };

  const handleViewDialogChange = (open: boolean) => {
    setIsViewDialogOpen(open);
    if (!open) {
      setViewingSettings(null);
    }
  };

  const handleCreateClick = () => {
    if (!canCreate) {
      toast({
        title: "Sin permisos",
        description: "No tienes permisos para crear configuraciones",
        variant: "destructive"
      });
      return;
    }
    
    setEditingSettings(null);
    setIsFormDialogOpen(true);
  };

  const handleEditSettings = (setting: Settings) => {
    if (!canUpdate) {
      toast({
        title: "Sin permisos",
        description: "No tienes permisos para editar configuraciones",
        variant: "destructive"
      });
      return;
    }

    setEditingSettings(setting);
    setIsFormDialogOpen(true);
  };

  const handleViewSettings = (setting: Settings) => {
    setViewingSettings(setting);
    setIsViewDialogOpen(true);
  };

  const handleSubmitSettings = async (data: { name: string; description?: string; values: any }) => {
    setError(null);
    try {
      const result = editingSettings
        ? await updateSettingsAction(editingSettings.id, data)
        : await createSettingsAction(data);

      if (result) {
        toast({
          title: "Éxito",
          description: editingSettings ? "Configuración actualizada" : "Configuración creada",
        });
        setIsFormDialogOpen(false);
        loadSettings();
      } else {
        toast({
          title: "Error",
          description: "Error al guardar la configuración",
          variant: "destructive"
        });
      }
    } catch (error) {
      toast({
        title: "No se pudo guardar la configuración",
        description: friendlyActionError(error, "Error al guardar la configuración"),
        variant: "destructive"
      });
      console.error(error);
    }
  };

  if (!canRead) {
    return (
      <div>
        <PageHeader title="Configuraciones del Sistema" onBack={handleBack} />
        <div className="py-12 text-center">
          <SettingsIcon className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <h3 className="mb-1 text-lg font-semibold text-muted-foreground">Sin permisos de acceso</h3>
          <p className="text-sm text-muted-foreground">
            No tienes permisos para ver las configuraciones del sistema.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header (back arrow + title) first, at the very top of the page */}
      <SettingsHeader
        canCreate={canCreate}
        onBack={handleBack}
        onCreateClick={handleCreateClick}
      />

      <BusinessSettingsCard
        canEdit={canUpdate}
        setting={settings.find((s) => s.name === "business_setting") ?? null}
        onSaved={loadSettings}
      />

      <ConnectionsSection
        initialConnections={initialConnections}
        canCreate={canCreate}
        canUpdate={canUpdate}
        canDelete={canManage || permissions.includes("settings:delete")}
      />

      {/* These two edit the principal connection of their type; keyed so they reload when it changes */}
      <EmailSenderCard
        key={`${initialEmailSender.email}|${initialEmailSender.passwordSet}`}
        canEdit={canUpdate}
        initial={initialEmailSender}
      />

      <PosSettingsCard key={JSON.stringify(initialPos)} canEdit={canUpdate} initial={initialPos} />

      <InactivitySettingsCard canEdit={canUpdate} initial={initialInactivity} />

      <SettingsTableSection
        settings={settings}
        loading={loading}
        error={error}
        canRead={canRead}
        canUpdate={canUpdate}
        onView={handleViewSettings}
        onEdit={handleEditSettings}
        onRetry={loadSettings}
        emptyState={{
          title: "No hay configuraciones creadas",
          description: "Comienza creando tu primera configuración del sistema",
          action: canCreate ? (
            <Button onClick={handleCreateClick}>
              <Plus className="h-4 w-4 mr-2" />
              Crear primera configuración
            </Button>
          ) : undefined
        }}
      />

      {/* Form Dialog */}
      <SettingsFormDialog
        isOpen={isFormDialogOpen}
        onClose={() => handleFormDialogChange(false)}
        editingSettings={editingSettings}
        onSubmit={handleSubmitSettings}
      />

      {/* View Dialog */}
      <SettingsViewDialog
        isOpen={isViewDialogOpen}
        onClose={() => handleViewDialogChange(false)}
        settings={viewingSettings}
      />
    </div>
  );
}