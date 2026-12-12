import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { RoleOption } from "../types";

interface UserRoleSelectProps {
  roles: RoleOption[];
  value: string;
  onChange: (role: string) => void;
  disabled: boolean;
}

/** "Rol" picker of the user form; also posts the value as a hidden `role` field. */
export function UserRoleSelect({ roles, value, onChange, disabled }: UserRoleSelectProps) {
  return (
    <div className="space-y-2">
      <div className="font-semibold">Rol</div>
      <input type="hidden" name="role" value={value} />
      <Select value={value} onValueChange={onChange} disabled={disabled || roles.length === 0}>
        <SelectTrigger>
          <SelectValue placeholder="Seleccionar Rol" />
        </SelectTrigger>
        <SelectContent>
          {roles.map((role) => (
            <SelectItem key={role.id} value={role.name}>
              {role.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
