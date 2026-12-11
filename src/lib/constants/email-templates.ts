/**
 * Email templates stored in the `EmailTemplate` collection and fetched by their unique `name`.
 * Placeholders use {{name}}. Values are HTML-escaped in `html`, except the "raw" ones below
 * (already-built markup), so user data can never inject HTML into the email.
 */

export const INVOICE_TEMPLATE_NAME = 'INVOICE'

/** Placeholders available to the INVOICE template. */
export const INVOICE_PLACEHOLDERS = [
  'businessName',
  'businessRuc',
  'businessAddress',
  'businessPhone',
  'customerName',
  'customerRuc',
  'saleNumber',
  'date',
  'cashier',
  'subtotal',
  'tax',
  'total',
  'itemsHtml', // raw: <tr> rows for the items table (html only)
  'itemsText', // raw: one line per item (text only)
] as const

/** Placeholders whose value is already markup / formatted lines and must not be escaped. */
export const INVOICE_RAW_PLACEHOLDERS = ['itemsHtml', 'itemsText'] as const

export const DEFAULT_INVOICE_HTML = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;">
      <tr>
        <td style="background:#f97316;color:#ffffff;padding:20px 24px;">
          <h1 style="margin:0;font-size:20px;">{{businessName}}</h1>
          <p style="margin:4px 0 0;font-size:13px;">RUC {{businessRuc}} · {{businessAddress}} · {{businessPhone}}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <p style="margin:0 0 12px;font-size:15px;">Hola {{customerName}},</p>
          <p style="margin:0 0 16px;font-size:15px;">Gracias por tu compra. Este es el detalle de tu factura <strong>{{saleNumber}}</strong> del {{date}}.</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-size:14px;">
            <thead>
              <tr style="background:#f4f4f5;text-align:left;">
                <th>Producto</th>
                <th style="text-align:center;">Cant.</th>
                <th style="text-align:right;">Precio</th>
                <th style="text-align:right;">Total</th>
              </tr>
            </thead>
            <tbody>
              {{itemsHtml}}
            </tbody>
          </table>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="4" style="margin-top:12px;font-size:14px;">
            <tr><td style="text-align:right;color:#52525b;">Subtotal</td><td style="text-align:right;width:130px;">{{subtotal}}</td></tr>
            <tr><td style="text-align:right;color:#52525b;">IVA</td><td style="text-align:right;">{{tax}}</td></tr>
            <tr><td style="text-align:right;font-weight:bold;">Total</td><td style="text-align:right;font-weight:bold;">{{total}}</td></tr>
          </table>
          <p style="margin:24px 0 0;font-size:12px;color:#71717a;">Cliente: {{customerName}} · RUC {{customerRuc}} · Atendido por {{cashier}}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`

export const DEFAULT_INVOICE_TEXT = `{{businessName}}
RUC {{businessRuc}} - {{businessAddress}} - {{businessPhone}}

Hola {{customerName}},

Gracias por tu compra. Detalle de tu factura {{saleNumber}} del {{date}}:

{{itemsText}}

Subtotal: {{subtotal}}
IVA: {{tax}}
Total: {{total}}

Cliente: {{customerName}} - RUC {{customerRuc}}
Atendido por {{cashier}}
`
