import CategoryManagement from '@/components/features/admin/category-management';
import { getCategoriesPageAction } from '@/lib/actions/categoryActions';
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth';
import { parsePositiveInt } from '@/lib/utils/pagination';

export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string | string[];
  pageSize?: string | string[];
  search?: string | string[];
  status?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CategoriesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // Rendered on the server: the requested page + permissions are already in the first HTML
  const query = await searchParams;
  const search = first(query.search) ?? '';
  const status = first(query.status) === 'deleted' ? 'deleted' : 'active';
  const [permissions, list] = await Promise.all([
    getServerPermissions(),
    getCategoriesPageAction({
      page: parsePositiveInt(query.page),
      pageSize: parsePositiveInt(query.pageSize),
      search,
      status,
    }),
  ]);
  return (
    <CategoryManagement
      list={list}
      search={search}
      status={status}
      access={accessFor(permissions, 'categories')}
    />
  )
}
