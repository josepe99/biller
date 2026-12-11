import CategoryManagement from '@/components/features/admin/category-management';
import { getCategoriesAction } from '@/lib/actions/categoryActions';
import { getServerPermissions, getServerSessionId } from '@/lib/utils/server-auth';

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  // Rendered on the server: categories + permissions are already in the first HTML
  const sessionId = await getServerSessionId();
  const [permissions, categories] = await Promise.all([
    getServerPermissions(),
    sessionId ? getCategoriesAction(sessionId) : Promise.resolve([]),
  ]);
  return (
    <CategoryManagement
      standalone={true}
      initialCategories={categories ?? []}
      permissions={permissions}
    />
  )
}
