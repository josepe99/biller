import type { PaymentMethod } from '@prisma/client'
import type { XmlNode } from './xml'

export interface Payment {
  method: PaymentMethod
  amount: number
}

// iTiPago and dDesTiPag (Manual Técnico 150, group E7.1). 99 takes a free description.
const PAYMENT_TYPES: Record<PaymentMethod, [number, string]> = {
  CASH: [1, 'Efectivo'],
  CREDIT_CARD: [3, 'Tarjeta de crédito'],
  DEBIT_CARD: [4, 'Tarjeta de débito'],
  BANK_TRANSFER: [5, 'Transferencia'],
  TIGO_MONEY: [7, 'Billetera electrónica'],
  PERSONAL_PAY: [7, 'Billetera electrónica'],
  QR_PAYMENT: [21, 'Pago Electrónico'],
  // Code 2 requires the cheque number and bank, which Biller does not record.
  CHEQUE: [99, 'Cheque'],
  CRYPTO: [99, 'Criptomoneda'],
  OTHER: [99, 'Otro medio de pago'],
}

export function paymentGroup({ method, amount }: Payment): XmlNode {
  const [code, description] = PAYMENT_TYPES[method]
  const isCard = method === 'CREDIT_CARD' || method === 'DEBIT_CARD'
  return {
    iTiPago: code,
    dDesTiPag: description,
    dMonTiPag: amount,
    cMoneTiPag: 'PYG',
    dDMoneTiPag: 'Guarani',
    // The card brand is not recorded; 1 = paid through a POS terminal.
    gPagTarCD: isCard ? { iDenTarj: 99, dDesDenTarj: 'Otra', iForProPa: 1 } : undefined,
  }
}
