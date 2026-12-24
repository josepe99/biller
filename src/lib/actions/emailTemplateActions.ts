'use server'

import { requireAccess } from '@/lib/utils/guard'
import { emailTemplateController } from '@/lib/controllers/emailTemplate.controller'

/** Template by its unique name (e.g. "INVOICE"); null when it doesn't exist. */
export async function getEmailTemplateByNameAction(name: string) {
  await requireAccess('settings:read')
  return emailTemplateController.getByName(name)
}

export async function getEmailTemplatesAction() {
  await requireAccess('settings:read')
  return emailTemplateController.getAll()
}

export async function saveEmailTemplateAction(input: {
  name: string
  html: string
  text: string
  to?: string[]
}) {
  await requireAccess('settings:update')
  const name = input.name?.trim()
  if (!name) return { success: false as const, error: 'El nombre es obligatorio' }
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const invalid = (input.to ?? []).find((email) => !emailRe.test(email.trim()))
  if (invalid) return { success: false as const, error: `Correo no válido: ${invalid}` }
  try {
    const template = await emailTemplateController.upsertByName({ ...input, name })
    return { success: true as const, template }
  } catch (error) {
    console.error('Error saving email template:', error)
    return { success: false as const, error: 'No se pudo guardar la plantilla' }
  }
}
