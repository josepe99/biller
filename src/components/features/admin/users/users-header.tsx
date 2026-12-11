"use client";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { Plus } from "lucide-react";

interface UsersHeaderProps {
  canCreate: boolean;
  onBack: () => void;
  onCreateClick: () => void;
}

export function UsersHeader({
  canCreate,
  onBack,
  onCreateClick,
}: UsersHeaderProps) {
  return (
    <PageHeader
      title="Usuarios"
      onBack={onBack}
      actions={
        canCreate && (
          <Button
            size="sm"
            className="bg-orange-500 hover:bg-orange-600"
            onClick={onCreateClick}
          >
            <Plus className="mr-1 h-4 w-4" />
            Nuevo usuario
          </Button>
        )
      }
    />
  );
}
