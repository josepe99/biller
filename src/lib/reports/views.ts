export const REPORT_VIEWS = {
  margin: 'Margen',
  vat: 'IVA',
  stock: 'Movimientos de stock',
  comparison: 'Comparación',
} as const

export type ReportView = keyof typeof REPORT_VIEWS

export const MOVEMENT_LABELS = {
  INITIAL: 'Saldo inicial',
  SALE: 'Venta',
  RETURN: 'Devolución',
  ADJUSTMENT: 'Ajuste manual',
} as const
