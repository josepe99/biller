import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Settings, Eye, Edit } from "lucide-react";
import { Settings as SettingsType } from "@prisma/client";
import { TablePagination, useClientPagination } from "@/components/ui/table-pagination";

interface SettingsTableSectionProps {
  settings: SettingsType[];
  loading: boolean;
  error: string | null;
  canRead: boolean;
  canUpdate: boolean;
  onView: (setting: SettingsType) => void;
  onEdit: (setting: SettingsType) => void;
  onRetry: () => void;
  emptyState: {
    title: string;
    description: string;
    action?: React.ReactNode;
  };
}

const date = (value: Date | string) => new Date(value).toLocaleDateString("es-PY");

/** Flat, bordered list of settings (no card per setting). */
export function SettingsTableSection({
  settings,
  loading,
  error,
  canRead,
  canUpdate,
  onView,
  onEdit,
  onRetry,
  emptyState
}: SettingsTableSectionProps) {
  const { pageItems, paginationProps } = useClientPagination(settings);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
        <div className="mr-2 h-5 w-5 animate-spin rounded-full border-b-2 border-orange-500" />
        Cargando configuraciones...
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-8 text-center">
        <p className="mb-3 text-sm text-destructive">{error}</p>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Reintentar
        </Button>
      </div>
    );
  }

  if (!canRead) {
    return (
      <p className="py-4 text-sm text-muted-foreground">
        No tienes permiso para ver las configuraciones.
      </p>
    );
  }

  if (settings.length === 0) {
    return (
      <div className="rounded-lg border border-dashed py-10 text-center">
        <Settings className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <h3 className="mb-1 font-semibold">{emptyState.title}</h3>
        <p className="mb-4 text-sm text-muted-foreground">{emptyState.description}</p>
        {emptyState.action}
      </div>
    );
  }

  return (
    <>
    <ul className="divide-y rounded-lg border">
      {pageItems.map((setting) => (
        <li key={setting.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{setting.name}</span>
              <Badge variant="secondary" className="shrink-0">
                {Array.isArray(setting.values) ? "array" : typeof setting.values}
              </Badge>
            </div>
            {setting.description && (
              <p className="truncate text-sm text-muted-foreground">{setting.description}</p>
            )}
            <p className="text-xs text-muted-foreground">
              Creado {date(setting.createdAt)} · Actualizado {date(setting.updatedAt)}
            </p>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onView(setting)} title="Ver configuración">
              <Eye className="h-4 w-4" />
            </Button>
            {canUpdate && (
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onEdit(setting)} title="Editar configuración">
                <Edit className="h-4 w-4" />
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
    <TablePagination {...paginationProps} noun="configuración" nounPlural="configuraciones" />
    </>
  );
}
