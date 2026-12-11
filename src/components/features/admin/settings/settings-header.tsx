import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { Plus } from "lucide-react";

interface SettingsHeaderProps {
  canCreate: boolean;
  onBack: () => void;
  onCreateClick: () => void;
}

export function SettingsHeader({
  canCreate,
  onBack,
  onCreateClick
}: SettingsHeaderProps) {
  return (
    <PageHeader
      title="Configuraciones del Sistema"
      onBack={onBack}
      actions={
        canCreate && (
          <Button size="sm" onClick={onCreateClick}>
            <Plus className="mr-1 h-4 w-4" />
            Nueva configuración
          </Button>
        )
      }
    />
  );
}
