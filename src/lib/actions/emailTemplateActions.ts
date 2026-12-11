'use server'

import { cookies } from 'next/headers'
import { emailTemplateController } from '@/lib/controllers/emailTemplate.controller'

async function hasSession() {
  return Boolean((await cookies()).get('sessionId')?.value)
}

/** Template by its unique name (e.g. "INVOICE"); null when it doesn't exist. */
export async function getEmailTemplateByNameAction(name: string) {
  if (!(await hasSession())) return null
  return emailTemplateController.getByName(name)
}

export async function getEmailTemplatesAction() {
  if (!(await hasSession())) return []
  return emailTemplateController.getAll()
}

export async function saveEmailTemplateAction(input: {
  name: string
  html: string
  text: string
  to?: string[]
}) {
  if (!(await hasSession())) return { success: false as const, error: 'No autorizado' }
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
