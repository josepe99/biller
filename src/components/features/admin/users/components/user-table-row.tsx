import { Edit, RotateCcw, UserX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import { getUserRoleLabel } from "@/lib/constants/status-labels";
import type { UserListItem } from "../types";

interface UserTableRowProps {
  user: UserListItem;
  /** Inactive row: shows the deactivation date and "Reactivar" instead of edit/deactivate */
  inactive: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onEdit: (user: UserListItem) => void;
  onDeleteRequest: (user: UserListItem) => void;
  onRestore?: (user: UserListItem) => void;
}

const date = (d?: Date) => (d ? d.toLocaleDateString("es-PY") : "—");

/** One user: name, email, role badge and the actions allowed for its status. */
export function UserTableRow({
  user,
  inactive,
  canUpdate,
  canDelete,
  onEdit,
  onDeleteRequest,
  onRestore,
}: UserTableRowProps) {
  return (
    <TableRow className={inactive ? "text-muted-foreground" : ""}>
      <TableCell className="font-medium">{user.name}</TableCell>
      <TableCell>{user.email}</TableCell>
      <TableCell>
        <Badge variant={inactive ? "outline" : "secondary"}>{getUserRoleLabel(user.role)}</Badge>
      </TableCell>
      <TableCell className="text-center">
        <div className="flex items-center justify-center gap-1">
          {inactive ? (
            <>
              <span className="mr-2 text-xs">{date(user.deletedAt)}</span>
              {canUpdate && onRestore && (
                <Button variant="outline" size="sm" className="h-8" onClick={() => onRestore(user)}>
                  <RotateCcw className="mr-1 h-4 w-4" /> Reactivar
                </Button>
              )}
            </>
          ) : (
            <>
              {canUpdate && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label="Editar usuario"
                  onClick={() => onEdit(user)}
                >
                  <Edit className="h-4 w-4 text-blue-500" />
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label="Desactivar usuario"
                  title="Desactivar usuario"
                  onClick={() => onDeleteRequest(user)}
                >
                  <UserX className="h-4 w-4 text-red-500" />
                </Button>
              )}
            </>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
