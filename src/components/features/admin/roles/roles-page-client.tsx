"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { createRoleAction, updateRoleAction } from "@/lib/actions/roleActions";
import type { Paginated } from "@/lib/utils/pagination";
import { AdminListPage } from "@/components/features/admin/shared/admin-list-page";
import { RolesTableSection } from "@/components/features/admin/roles/roles-table-section";
import {
  RoleFormDialog,
  RoleFormValues,
} from "@/components/features/admin/roles/role-form-dialog";
import {
  PermissionOption,
  RoleWithPermissions,
} from "@/components/features/admin/roles/types";

interface RolesPageClientProps {
  /** Current page of roles, rendered on the server */
  list: Paginated<RoleWithPermissions>;
  search: string;
  /** Permission catalog for the create/edit form (empty without create/update access) */
  allPermissions: PermissionOption[];
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  loadError: string | null;
}

/** Interactive part of /admin/roles: create/edit dialog on top of the server-rendered list. */
export function RolesPageClient({
  list,
  search,
  allPermissions,
  canRead,
  canCreate,
  canUpdate,
  loadError,
}: RolesPageClientProps) {
  const router = useRouter();
  // Mutation actions still take the session id from the client-side auth context.
  const { sessionId } = useAuth();

  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithPermissions | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const handleModalChange = (open: boolean) => {
    setIsRoleModalOpen(open);
    if (!open) {
      setEditingRole(null);
    }
  };

  const handleCreateClick = () => {
    setEditingRole(null);
    setIsRoleModalOpen(true);
  };

  const handleEditRole = (role: RoleWithPermissions) => {
    setEditingRole(role);
    setIsRoleModalOpen(true);
  };

  const handleSubmitRole = async ({
    name,
    description,
    permissions,
  }: RoleFormValues) => {
    setError(null);
    try {
      if (editingRole) {
        if (!canUpdate) {
          setError("No tienes permisos para actualizar roles.");
          return;
        }

        const previousPermissions =
          editingRole.permissions?.map((permission) => permission.id) ?? [];
        const permissionsToAdd = permissions.filter(
          (permissionId) => !previousPermissions.includes(permissionId)
        );
        const permissionsToRemove = previousPermissions.filter(
          (permissionId) => !permissions.includes(permissionId)
        );

        const updated = await updateRoleAction(sessionId!, editingRole.id, {
          name,
          description,
          permissionsToAdd,
          permissionsToRemove,
        });

        if (!updated || typeof updated.id !== "string") {
          setError("Error: El rol actualizado no es válido.");
          toast({ variant: "destructive", title: "No se pudo actualizar el rol" });
          return;
        }
        toast({ title: "Rol actualizado", description: name });
      } else {
        if (!canCreate) {
          setError("No tienes permisos para crear roles.");
          return;
        }

        const created = await createRoleAction(sessionId!, {
          name,
          description,
          permissionsToAdd: permissions,
        });

        if (!created || typeof created.id !== "string") {
          setError("Error: El rol creado no es válido.");
          toast({ variant: "destructive", title: "No se pudo crear el rol" });
          return;
        }
        toast({ title: "Rol creado", description: name });
      }

      handleModalChange(false);
      // Re-render the server page so the list reflects the change.
      router.refresh();
    } catch {
      setError("Error al guardar el rol");
      toast({ variant: "destructive", title: "Error al guardar el rol" });
    }
  };

  return (
    <>
      <AdminListPage
        backwardHref="/admin"
        header={{ title: "Gestión de Roles" }}
        action={
          canCreate && (
            <Button
              className="bg-orange-500 hover:bg-orange-600"
              onClick={handleCreateClick}
            >
              <Plus className="mr-2 h-4 w-4" />
              Nuevo Rol
            </Button>
          )
        }
        search={{ value: search, placeholder: "Buscar rol" }}
        list={list}
        noun="rol"
        nounPlural="roles"
        canRead={canRead}
        error={error ?? loadError}
      >
        <RolesTableSection
          loading={false}
          error={null}
          roles={list.items}
          canRead={canRead}
          canUpdate={canUpdate}
          emptyState={
            search ? "No hay roles que coincidan con la búsqueda." : undefined
          }
          onEdit={handleEditRole}
        />
      </AdminListPage>
      <RoleFormDialog
        open={isRoleModalOpen}
        onOpenChange={handleModalChange}
        allPermissions={allPermissions}
        editingRole={editingRole}
        onSubmit={handleSubmitRole}
      />
    </>
  );
}
