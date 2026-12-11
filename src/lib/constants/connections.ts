/**
 * Connections (mailbox, payment terminal, printer...) live in the `Connection` collection,
 * never in .env. Each type has its own `config` shape, defined below.
 */

export const CONNECTION_TYPES = ['EMAIL', 'POS', 'PRINTER', 'OTHER'] as const
export type ConnectionTypeName = (typeof CONNECTION_TYPES)[number]

export const CONNECTION_TYPE_LABELS: Record<ConnectionTypeName, string> = {
  EMAIL: 'Correo Electrónico',
  POS: 'POS',
  PRINTER: 'Impresora',
  OTHER: 'Otra',
}

/** What stops working when a type has no ACTIVE connection left (shown in the removal warnings). */
export const CONNECTION_TYPE_IMPACT: Record<ConnectionTypeName, string> = {
  EMAIL: 'No se podrán enviar facturas por correo.',
  POS: 'Los cobros con tarjeta / QR ya no se enviarán al terminal.',
  PRINTER: 'No se podrá imprimir.',
  OTHER: 'Lo que dependa de esta conexión dejará de funcionar.',
}

/** Name of the connection created for a type when none was named explicitly. */
export const DEFAULT_CONNECTION_NAME = 'Principal'

/* ------------------------------ EMAIL (SMTP) ------------------------------ */

export interface EmailConnectionConfig {
  host: string
  port: number
  /** true = implicit TLS (port 465); false = STARTTLS (port 587) */
  secure: boolean
  /** Mailbox / SMTP user (also the From address unless `fromEmail` is set) */
  user: string
  /** SECRET: app password. Never sent to the browser. */
  password: string
  /** Display name for the From header, e.g. the business name */
  fromName: string
  fromEmail: string
}

/** SMTP server guesses from the mailbox domain, so only email + password have to be typed. */
export function smtpDefaultsFor(email: string): Pick<EmailConnectionConfig, 'host' | 'port' | 'secure'> {
  const domain = email.split('@')[1]?.toLowerCase() ?? ''
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return { host: 'smtp.gmail.com', port: 587, secure: false }
  }
  if (/^(outlook|hotmail|live|msn)\./.test(domain)) {
    return { host: 'smtp-mail.outlook.com', port: 587, secure: false }
  }
  return { host: domain ? `smtp.${domain}` : '', port: 587, secure: false }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** Merges stored / partial values with defaults derived from the mailbox. */
export function normalizeEmailConfig(values: unknown): EmailConnectionConfig {
  const v = (values && typeof values === 'object' ? values : {}) as Record<string, unknown>
  const user = str(v.user) || str(v.email) // `email` = key used by the old settings row
  const defaults = smtpDefaultsFor(user)
  const port = Number(v.port)
  return {
    host: str(v.host) || defaults.host,
    port: Number.isFinite(port) && port > 0 ? Math.round(port) : defaults.port,
    secure: typeof v.secure === 'boolean' ? v.secure : defaults.secure,
    user,
    password: typeof v.password === 'string' ? v.password : '',
    fromName: str(v.fromName),
    fromEmail: str(v.fromEmail),
  }
}

export function isEmailConfigComplete(config: EmailConnectionConfig): boolean {
  return Boolean(config.host && config.user && config.password)
}
