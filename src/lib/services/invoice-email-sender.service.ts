import nodemailer from 'nodemailer'
import pdfController from '@/lib/controllers/pdf.controller'
import { sendWithEmailFallback, type ConnectionFailure } from './connections.service'
import { prepareInvoiceEmail, type InvoiceEmailSkipReason } from './invoice-email.service'

export type InvoiceEmailResult =
  | { status: 'sent'; to: string[]; connection: string }
  | { status: 'skipped'; reason: InvoiceEmailSkipReason }
  | { status: 'failed'; failures: ConnectionFailure[] }

/**
 * Sends the invoice of a sale by email with its PDF attached:
 *   1. builds the message from the INVOICE template (skipped when the customer has no email);
 *   2. generates the same invoice PDF as "Descargar PDF";
 *   3. sends it through the ACTIVE email connections, the default first.
 * Never throws: the result says what happened.
 */
export async function sendInvoiceEmail(saleNumber: string): Promise<InvoiceEmailResult> {
  const email = await prepareInvoiceEmail(saleNumber)
  if (!email.ready) return { status: 'skipped', reason: email.reason }

  const { pdfBuffer } = await pdfController.generateInvoiceDetail(saleNumber)
  const fileName = `factura-${saleNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`

  const result = await sendWithEmailFallback(async (smtp) => {
    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.password },
    })
    await transport.sendMail({
      from: { name: smtp.fromName || smtp.user, address: smtp.fromEmail || smtp.user },
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: [{ filename: fileName, content: pdfBuffer, contentType: 'application/pdf' }],
    })
  })

  if (!result.ok) return { status: 'failed', failures: result.failures }
  return { status: 'sent', to: email.to, connection: result.connection.name }
}
