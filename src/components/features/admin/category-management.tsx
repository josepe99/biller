'use client'

import { useState, useEffect } from 'react'
import { useAuth } from '@/components/auth/auth-provider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageHeader } from '@/components/layout/page-header'
import { Plus, Edit, Trash2 } from 'lucide-react'
import { TablePagination, useClientPagination } from '@/components/ui/table-pagination'
import { Category } from '@prisma/client'
import {
  getCategoriesAction,
  createCategoryAction,
  updateCategoryAction,
  deleteCategoryAction
} from '@/lib/actions/categoryActions'


interface CategoryManagementProps {
  onBack?: () => void;
  standalone?: boolean;
  /** Loaded by the server page; when given, nothing is fetched on mount */
  initialCategories?: Category[];
  /** Server-resolved permissions; falls back to the client auth context when omitted */
  permissions?: string[];
}

export default function CategoryManagement({
  onBack,
  standalone = false,
  initialCategories,
  permissions: serverPermissions,
}: CategoryManagementProps) {
  const { permissions: clientPermissions, sessionId } = useAuth();
  const permissions = serverPermissions ?? clientPermissions;
  const canRead = permissions.includes('categories:read');
  const canCreate = permissions.includes('categories:create');
  const canUpdate = permissions.includes('categories:update');
  const canDelete = permissions.includes('categories:delete');
  const [categories, setCategories] = useState<Category[]>(initialCategories ?? []);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [loading, setLoading] = useState(!initialCategories);
  const [formLoading, setFormLoading] = useState(false);
  const { pageItems: pagedCategories, paginationProps } = useClientPagination(categories);

  useEffect(() => {
    if (initialCategories) return; // already rendered from server data
    async function fetchCategories() {
      setLoading(true);
      const result = await getCategoriesAction(sessionId!);
      setCategories(result || []);
      setLoading(false);
    }
    if (sessionId) {
      fetchCategories();
    }
  }, [sessionId]);

  const handleAddEditCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormLoading(true);
    const formData = new FormData(e.target as HTMLFormElement);
    const name = formData.get('name') as string;
    if (editingCategory) {
      const updated = await updateCategoryAction(sessionId!, editingCategory.id, { name });
      if (updated) {
        setCategories(prev => prev.map(c => (c.id === editingCategory.id ? { ...c, name } : c)));
      }
    } else {
      const created = await createCategoryAction(sessionId!, { name });
      if (created && created.data) {
        setCategories(prev => [...prev, created.data as Category]);
      }
    }
    setIsCategoryModalOpen(false);
    setEditingCategory(null);
    setFormLoading(false);
  };

  const handleDeleteCategory = async () => {
    if (categoryToDelete) {
      await deleteCategoryAction(sessionId!, categoryToDelete.id);
      setCategories(prev => prev.filter(c => c.id !== categoryToDelete.id));
      setCategoryToDelete(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Categorías"
        backHref={standalone ? '/admin' : undefined}
        onBack={!standalone ? onBack : undefined}
        actions={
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
      />

      {canRead ? (
        <div className="min-h-[12.5rem] flex-1 overflow-auto rounded-lg border">
          <Table className="min-w-full table-auto">
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap text-center">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-5 w-1/2" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                  </TableRow>
                ))
              ) : categories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={2} className="py-8 text-center text-muted-foreground">
                    No hay categorías registradas.
                  </TableCell>
                </TableRow>
              ) : (
                pagedCategories.map((category) => (
                  <TableRow key={category.id}>
                    <TableCell className="font-medium" title={category.name}>{category.name}</TableCell>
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
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="py-8 text-center text-muted-foreground">
          No tienes permiso para ver las categorías.
        </div>
      )}
      {canRead && !loading && categories.length > 0 && (
        <TablePagination {...paginationProps} noun="categoría" />
      )}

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
    </div>
  );
}
