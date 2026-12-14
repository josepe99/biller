'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-provider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Plus, Edit, Trash2 } from 'lucide-react'
import { Category } from '@prisma/client'
import { toast } from '@/hooks/use-toast'
import { AdminListPage } from '@/components/features/admin/shared/admin-list-page'
import { AdminFilterTabs } from '@/components/features/admin/shared/components/admin-filter-tabs'
import type { ResourceAccess } from '@/lib/utils/server-auth'
import type { Paginated } from '@/lib/utils/pagination'
import {
  createCategoryAction,
  updateCategoryAction,
  deleteCategoryAction
} from '@/lib/actions/categoryActions'

const STATUS_FILTERS = [
  { value: 'active', label: 'Activas' },
  { value: 'deleted', label: 'Eliminadas' },
]

interface CategoryManagementProps {
  /** Current page of categories, loaded by the server page from the URL */
  list: Paginated<Category>;
  /** Current `?search=` value */
  search: string;
  /** Current `?status=` value: soft-deleted categories live in "Eliminadas" */
  status: 'active' | 'deleted';
  /** Server-resolved `categories` access (`accessFor(permissions, 'categories')`) */
  access: ResourceAccess;
}

export default function CategoryManagement({
  list,
  search,
  status,
  access,
}: CategoryManagementProps) {
  const router = useRouter();
  const { sessionId } = useAuth();
  const canRead = access.read;
  const canCreate = access.create;
  // Deleted categories are read-only (the datasource only edits / deletes live rows)
  const canUpdate = access.update && status === 'active';
  const canDelete = access.delete && status === 'active';
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const categories = list.items;

  const handleAddEditCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormLoading(true);
    const formData = new FormData(e.target as HTMLFormElement);
    const name = formData.get('name') as string;
    const editing = !!editingCategory;
    try {
      if (editingCategory) {
        await updateCategoryAction(sessionId!, editingCategory.id, { name });
      } else {
        await createCategoryAction(sessionId!, { name });
      }
      toast({ title: editing ? 'Categoría actualizada' : 'Categoría creada', description: name });
      setIsCategoryModalOpen(false);
      setEditingCategory(null);
      // Reload the current URL page from the server
      router.refresh();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: editing ? 'No se pudo actualizar la categoría' : 'No se pudo crear la categoría',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setFormLoading(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (categoryToDelete) {
      try {
        await deleteCategoryAction(sessionId!, categoryToDelete.id);
        toast({ title: 'Categoría eliminada', description: categoryToDelete.name });
        setCategoryToDelete(null);
        router.refresh();
      } catch (error) {
        toast({
          variant: 'destructive',
          title: 'No se pudo eliminar la categoría',
          description: error instanceof Error ? error.message : undefined,
        });
      }
    }
  };

  const emptyMessage = search
    ? 'No se encontraron categorías.'
    : status === 'deleted'
      ? 'No hay categorías eliminadas.'
      : 'No hay categorías registradas.';

  return (
    <>
      <AdminListPage
        backwardHref="/admin"
        header={{ title: 'Categorías' }}
        action={
          canCreate && (
            <Button
              size="sm"
              className="bg-orange-500 hover:bg-orange-600"
              onClick={() => {
                setEditingCategory(null)
                setIsCategoryModalOpen(true)
              }}
            >
              <Plus className="mr-1 h-4 w-4" /> Agregar categoría
            </Button>
          )
        }
        filters={
          <AdminFilterTabs param="status" value={status} options={STATUS_FILTERS} ariaLabel="Estado de la categoría" />
        }
        search={{ value: search, placeholder: 'Buscar categoría' }}
        list={list}
        noun="categoría"
        canRead={canRead}
      >
        <div className="overflow-x-auto">
          <Table className="min-w-full table-auto">
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                {(canUpdate || canDelete) && (
                  <TableHead className="w-[1%] whitespace-nowrap text-center">Acciones</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={2} className="py-8 text-center text-muted-foreground">
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              ) : (
                categories.map((category) => (
                  <TableRow key={category.id}>
                    <TableCell className="font-medium" title={category.name}>{category.name}</TableCell>
                    {(canUpdate || canDelete) && (
                      <TableCell className="text-center">
                        <div className="flex justify-center gap-1">
                          {canUpdate && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label="Editar categoría"
                              onClick={() => {
                                setEditingCategory(category)
                                setIsCategoryModalOpen(true)
                              }}
                            >
                              <Edit className="h-4 w-4 text-blue-500" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label="Eliminar categoría"
                              onClick={() => setCategoryToDelete(category)}
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </AdminListPage>

        {/* Create / edit */}
        <Dialog open={isCategoryModalOpen} onOpenChange={setIsCategoryModalOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingCategory ? 'Editar Categoría' : 'Agregar Nueva Categoría'}</DialogTitle>
              <DialogDescription>
                {editingCategory ? 'Modifica el nombre de la categoría.' : 'Ingresa el nombre de la nueva categoría.'}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddEditCategory} className="grid gap-4 py-4">
              <Input name="name" placeholder="Nombre de la Categoría" defaultValue={editingCategory?.name || ''} required />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setIsCategoryModalOpen(false)} disabled={formLoading}>Cancelar</Button>
                <Button type="submit" className="bg-orange-500 hover:bg-orange-600" disabled={formLoading}>
                  {formLoading ? 'Cargando...' : (editingCategory ? 'Guardar Cambios' : 'Agregar')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Delete confirmation */}
        <Dialog open={!!categoryToDelete} onOpenChange={(open) => !open && setCategoryToDelete(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Confirmar Eliminación</DialogTitle>
              <DialogDescription>
                ¿Estás seguro de que deseas eliminar la categoría "{categoryToDelete?.name}"? Esta acción no se puede deshacer.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCategoryToDelete(null)}>Cancelar</Button>
              <Button onClick={handleDeleteCategory} className="bg-red-500 hover:bg-red-600">Eliminar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
    </>
  );
}
