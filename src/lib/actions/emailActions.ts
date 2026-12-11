'use server'

import { cookies } from 'next/headers'
import { prisma } from '@/lib/prisma'

/** Settings row holding the mailbox used to email invoices: { "email": "...", "password": "..." } */
const EMAIL_SETTING_NAME = 'email_setting'

async function readEmailSetting() {
  const row = await prisma.settings.findUnique({ where: { name: EMAIL_SETTING_NAME } })
  const values = (row?.values ?? {}) as Record<string, unknown>
  const email = typeof values.email === 'string' ? values.email.trim() : ''
  const password =
    typeof values.password === 'string'
      ? values.password
      : typeof values.emailPassword === 'string'
        ? values.emailPassword
        : ''
  return { email, password }
}

/**
 * True when the database has both the sender email and its password.
 * Only the boolean is returned: the credentials never reach the browser.
 */
export async function isInvoiceEmailConfiguredAction(): Promise<boolean> {
  try {
    const { email, password } = await readEmailSetting()
    return email.length > 0 && password.length > 0
  } catch (error) {
    console.error('Error checking email configuration:', error)
    return false
  }
}

/** Admin form data: the password is NEVER returned, only whether one is stored. */
export async function getEmailSenderAction(): Promise<{ email: string; passwordSet: boolean }> {
  try {
    const { email, password } = await readEmailSetting()
    return { email, passwordSet: password.length > 0 }
  } catch {
    return { email: '', passwordSet: false }
  }
}

/** Saves the sender mailbox. An empty password keeps the stored one. */
export async function saveEmailSenderAction(input: { email: string; password?: string }) {
  if (!(await cookies()).get('sessionId')?.value) {
    return { success: false as const, error: 'No autorizado' }
  }
  const email = (input.email ?? '').trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false as const, error: 'El correo no es válido' }
  }
  try {
    const current = await readEmailSetting()
    const values = { email, password: input.password ? input.password : current.password }
    await prisma.settings.upsert({
      where: { name: EMAIL_SETTING_NAME },
      update: { values },
      create: {
        name: EMAIL_SETTING_NAME,
        description: 'Correo remitente para enviar facturas',
        values,
      },
    })
    return { success: true as const, email, passwordSet: values.password.length > 0 }
  } catch (error) {
    console.error('Error saving email sender:', error)
    return { success: false as const, error: 'No se pudo guardar el correo' }
  }
}
