import { prisma } from '@/lib/prisma'
import { emailTemplateController } from '@/lib/controllers/emailTemplate.controller'
import { INVOICE_RAW_PLACEHOLDERS, INVOICE_TEMPLATE_NAME } from '@/lib/constants/email-templates'
import { formatParaguayanCurrency } from '@/lib/utils'
import { LIVE_ITEMS, LIVE_SALE } from '@/lib/constants/sale-filters'

const BUSINESS_SETTING_NAME = 'business_setting'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type InvoiceEmailSkipReason = 'SALE_NOT_FOUND' | 'NO_CUSTOMER_EMAIL' | 'TEMPLATE_NOT_FOUND'

export type PreparedInvoiceEmail =
  | {
      ready: true
      /** Customer email + the template's default destinations (deduplicated) */
      to: string[]
      html: string
      text: string
      /**
       * Not built yet: the legal (DNIT) invoice still has to be attached.
       * See docs/pendings.md ("Invoice by email").
       */
      attachments: never[]
    }
  | { ready: false; reason: InvoiceEmailSkipReason }

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/**
 * Fills {{placeholders}}. Unknown placeholders become empty. Values are HTML-escaped when
 * `escape` is true, except the keys in `rawKeys` (already-built markup).
 */
export function renderTemplate(
  template: string,
  values: Record<string, string>,
  options: { escape: boolean; rawKeys?: readonly string[] },
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const value = values[key] ?? ''
    return options.escape && !options.rawKeys?.includes(key) ? escapeHtml(value) : value
  })
}

const dateTime = new Intl.DateTimeFormat('es-PY', {
  timeZone: 'America/Asuncion',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

async function readBusiness() {
  const row = await prisma.settings.findUnique({ where: { name: BUSINESS_SETTING_NAME } })
  const v = (row?.values ?? {}) as Record<string, unknown>
  const str = (key: string) => (typeof v[key] === 'string' ? (v[key] as string) : '')
  return { name: str('name'), ruc: str('ruc'), address: str('address'), phone: str('phone') }
}

/**
 * Builds (does NOT send) the invoice email:
 *   0. only when the customer has an email, otherwise nothing is done;
 *   1. gets the `INVOICE` template by its unique name;
 *   2. fills it with the sale / business data and returns the html + text + recipients.
 */
export async function prepareInvoiceEmail(saleNumber: string): Promise<PreparedInvoiceEmail> {
  const sale = await prisma.sale.findFirst({
    where: { saleNumber, ...LIVE_SALE },
    include: {
      customer: true,
      user: { select: { name: true, lastname: true } },
      saleItems: { where: LIVE_ITEMS, include: { product: { select: { name: true } } } },
    },
  })
  if (!sale) return { ready: false, reason: 'SALE_NOT_FOUND' }

  // Only customers with an email receive the invoice
  const customerEmail = sale.customer?.email?.trim() ?? ''
  if (!customerEmail || !EMAIL_RE.test(customerEmail)) {
    return { ready: false, reason: 'NO_CUSTOMER_EMAIL' }
  }

  // 1. Template by unique name
  const template = await emailTemplateController.getByName(INVOICE_TEMPLATE_NAME)
  if (!template) return { ready: false, reason: 'TEMPLATE_NOT_FOUND' }

  // 2. HTML (and text) for sending
  const business = await readBusiness()
  const money = (n: number) => formatParaguayanCurrency(n)

  const itemsHtml = sale.saleItems
    .map(
      (item) =>
        `<tr>` +
        `<td style="border-top:1px solid #e4e4e7;">${escapeHtml(item.product?.name ?? '')}</td>` +
        `<td style="border-top:1px solid #e4e4e7;text-align:center;">${item.quantity}</td>` +
        `<td style="border-top:1px solid #e4e4e7;text-align:right;">${escapeHtml(money(item.unitPrice))}</td>` +
        `<td style="border-top:1px solid #e4e4e7;text-align:right;">${escapeHtml(money(item.total))}</td>` +
        `</tr>`,
    )
    .join('')
  const itemsText = sale.saleItems
    .map((item) => `- ${item.product?.name ?? ''} x${item.quantity}  ${money(item.total)}`)
    .join('\n')

  const values: Record<string, string> = {
    businessName: business.name,
    businessRuc: business.ruc,
    businessAddress: business.address,
    businessPhone: business.phone,
    customerName: sale.customer?.name ?? '',
    customerRuc: sale.customer?.ruc ?? '',
    saleNumber: sale.saleNumber,
    date: dateTime.format(sale.createdAt),
    cashier: [sale.user?.name, sale.user?.lastname].filter(Boolean).join(' '),
    subtotal: money(sale.subtotal),
    tax: money(sale.tax),
    total: money(sale.total),
    itemsHtml,
    itemsText,
  }

  const html = renderTemplate(template.html, values, { escape: true, rawKeys: INVOICE_RAW_PLACEHOLDERS })
  const text = renderTemplate(template.text, values, { escape: false })

  const to = Array.from(
    new Set([customerEmail, ...(template.to ?? [])].map((email) => email.trim()).filter(Boolean)),
  )

  return { ready: true, to, html, text, attachments: [] }
}
