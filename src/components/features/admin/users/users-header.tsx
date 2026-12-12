"use client";

import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

interface UsersHeaderActionProps {
  canCreate: boolean;
  onCreateClick: () => void;
}

/** "Nuevo usuario" button shown in the header of the users list (hidden without create permission). */
export function UsersHeaderAction({ canCreate, onCreateClick }: UsersHeaderActionProps) {
  if (!canCreate) {
    return null;
  }

  return (
    <Button
      size="sm"
      className="bg-orange-500 hover:bg-orange-600"
      onClick={onCreateClick}
    >
      <Plus className="mr-1 h-4 w-4" />
      Nuevo usuario
    </Button>
  );
}
