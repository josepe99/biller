/**
 * Spanish display labels for the enum-like values stored in the database.
 * Use the getters (they fall back to the raw value, so a new enum value never renders blank).
 */

type LabelMap = Record<string, string>

const labelOf = (map: LabelMap, value: string | null | undefined): string =>
  value ? (map[value] ?? map[value.toUpperCase()] ?? value) : '-'

/** Sale / invoice status (Prisma `SaleStatus`) */
export const SALE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'En curso',
  PENDING: 'Pendiente',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
  REFUNDED: 'Reembolsada',
}

/** Cash register status (Prisma `CashRegisterStatus`) */
export const CASH_REGISTER_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Abierto',
  CLOSED: 'Cerrado',
  SUSPENDED: 'Suspendido',
}

/** Credit note status (Prisma `CreditNoteStatus`) */
export const CREDIT_NOTE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Borrador',
  ISSUED: 'Emitida',
  CANCELLED: 'Anulada',
}

/** User role (Prisma `UserRole`) */
export const USER_ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administrador',
  MANAGER: 'Gerente',
  CASHIER: 'Cajero',
}

/** Transaction movement (Prisma `MovementType`) */
export const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  INCOME: 'Ingreso',
  OUTGOING: 'Egreso',
  TRANSFER: 'Transferencia',
}

export const getSaleStatusLabel = (v?: string | null) => labelOf(SALE_STATUS_LABELS, v)
export const getCashRegisterStatusLabel = (v?: string | null) => labelOf(CASH_REGISTER_STATUS_LABELS, v)
export const getCreditNoteStatusLabel = (v?: string | null) => labelOf(CREDIT_NOTE_STATUS_LABELS, v)
export const getUserRoleLabel = (v?: string | null) => labelOf(USER_ROLE_LABELS, v)
export const getMovementTypeLabel = (v?: string | null) => labelOf(MOVEMENT_TYPE_LABELS, v)
