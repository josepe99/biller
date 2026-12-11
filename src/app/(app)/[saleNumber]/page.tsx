import { notFound, redirect } from 'next/navigation'

/**
 * Old invoice URL (/001-001-0000012): invoices now live at /history/001-001-0000012.
 * Kept so links that were already shared keep working; anything else is a 404.
 */
export default async function LegacySaleRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ saleNumber: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ saleNumber }, query] = await Promise.all([params, searchParams])
  if (!/^\d{3}-\d{3}-\d{7}$/.test(saleNumber)) return notFound()

  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') qs.set(key, value)
  }
  const suffix = qs.toString()
  redirect(`/history/${saleNumber}${suffix ? `?${suffix}` : ''}`)
}
