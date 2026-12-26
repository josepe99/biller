import { buildCdc } from './cdc'
import { paymentGroup, type Payment } from './payments'
import { buildQrUrl, type SifenEnvironment } from './qr'
import { signDocument, type SigningCredentials } from './signature'
import { escapeXml, round8, writeXml, type XmlNode } from './xml'

/**
 * Electronic invoice (iTiDE = 1) in guaraníes, paid in full at the counter.
 * DNIT, Manual Técnico SIFEN v150, §10.4, and the official XML schema.
 */
export interface Issuer {
  ruc: string
  rucCheckDigit: number
  taxpayerType: 1 | 2
  name: string
  address: string
  houseNumber: number
  departmentCode: number
  departmentName: string
  cityCode: number
  cityName: string
  phone: string
  email: string
  activities: { code: string; description: string }[]
}

export interface Timbrado {
  number: number
  /** YYYY-MM-DD */
  startDate: string
  establishment: string
  expeditionPoint: string
}

export type Receiver =
  | { kind: 'anonymous' }
  | { kind: 'taxpayer'; ruc: string; checkDigit: number; taxpayerType: 1 | 2; name: string }
  | { kind: 'identity-card'; number: string; name: string }

export interface InvoiceItem {
  code: string
  description: string
  quantity: number
  /** VAT included. */
  unitPrice: number
  vatRate: 0 | 5 | 10
}

export interface InvoiceInput {
  environment: SifenEnvironment
  issuer: Issuer
  timbrado: Timbrado
  number: number
  /** Local time: YYYY-MM-DDTHH:mm:ss. */
  issueDate: string
  signatureDate: string
  securityCode: string
  receiver: Receiver
  items: InvoiceItem[]
  payments: Payment[]
}

export interface Csc {
  id: string
  secret: string
}

export interface IssuedDocument {
  cdc: string
  xml: string
  qrUrl: string
  total: number
  vatTotal: number
}

const NAMESPACE = 'http://ekuatia.set.gov.py/sifen/xsd'
// DNIT test guide (February 2026), §2: issuer name and first item in the test environment.
const TEST_LEGEND =
  'DOCUMENTO ELECTRÓNICO SIN VALOR COMERCIAL NI FISCAL - GENERADO EN AMBIENTE DE PRUEBA'
// Rule 1321: from this total on, the receiver must be identified.
const ANONYMOUS_LIMIT = 60_000_000

const sum = (values: number[]) => round8(values.reduce((total, value) => total + value, 0))

function assertInvoice(input: InvoiceInput, total: number) {
  if (input.items.length === 0) throw new Error('An invoice needs at least one item')
  if (input.receiver.kind === 'anonymous' && total >= ANONYMOUS_LIMIT) {
    throw new Error('From 60.000.000 Gs the receiver must be identified')
  }
  const paid = sum(input.payments.map((payment) => payment.amount))
  if (paid !== total) throw new Error(`Payments (${paid}) do not match the total (${total})`)
}

function receiverNode(receiver: Receiver): XmlNode {
  const country = { cPaisRec: 'PRY', dDesPaisRe: 'Paraguay' }
  if (receiver.kind === 'taxpayer') {
    return {
      iNatRec: 1,
      iTiOpe: 1,
      ...country,
      iTiContRec: receiver.taxpayerType,
      dRucRec: receiver.ruc,
      dDVRec: receiver.checkDigit,
      dNomRec: receiver.name,
    }
  }
  const anonymous = receiver.kind === 'anonymous'
  return {
    iNatRec: 2,
    iTiOpe: 2,
    ...country,
    iTipIDRec: anonymous ? 5 : 1,
    dDTipIDRec: anonymous ? 'Innominado' : 'Cédula paraguaya',
    dNumIDRec: anonymous ? '0' : receiver.number,
    dNomRec: anonymous ? 'Sin Nombre' : receiver.name,
  }
}

function priceItem(item: InvoiceItem) {
  const total = round8(item.quantity * item.unitPrice)
  const base = item.vatRate === 0 ? 0 : round8(total / (1 + item.vatRate / 100))
  const vat = round8((base * item.vatRate) / 100)
  return { ...item, total, base, vat }
}
type PricedItem = ReturnType<typeof priceItem>

function itemNode(item: PricedItem): XmlNode {
  const exempt = item.vatRate === 0
  return {
    dCodInt: item.code,
    dDesProSer: item.description,
    cUniMed: 77,
    dDesUniMed: 'UNI',
    dCantProSer: item.quantity,
    gValorItem: {
      dPUniProSer: item.unitPrice,
      dTotBruOpeItem: item.total,
      gValorRestaItem: {
        dDescItem: 0,
        dPorcDesIt: 0,
        dDescGloItem: 0,
        dAntPreUniIt: 0,
        dAntGloPreUniIt: 0,
        dTotOpeItem: item.total,
      },
    },
    gCamIVA: {
      iAfecIVA: exempt ? 3 : 1,
      dDesAfecIVA: exempt ? 'Exento' : 'Gravado IVA',
      dPropIVA: exempt ? 0 : 100,
      dTasaIVA: item.vatRate,
      dBasGravIVA: item.base,
      dLiqIVAItem: item.vat,
      dBasExe: 0,
    },
  }
}

function totalsNode(items: PricedItem[], total: number, vatTotal: number): XmlNode {
  const at = (rate: number) => items.filter((item) => item.vatRate === rate)
  const base5 = sum(at(5).map((item) => item.base))
  const base10 = sum(at(10).map((item) => item.base))
  return {
    dSubExe: sum(at(0).map((item) => item.total)),
    dSubExo: 0,
    dSub5: sum(at(5).map((item) => item.total)),
    dSub10: sum(at(10).map((item) => item.total)),
    dTotOpe: total,
    dTotDesc: 0,
    dTotDescGlotem: 0,
    dTotAntItem: 0,
    dTotAnt: 0,
    dPorcDescTotal: 0,
    dDescTotal: 0,
    dAnticipo: 0,
    dRedon: 0,
    dTotGralOpe: total,
    dIVA5: sum(at(5).map((item) => item.vat)),
    dIVA10: sum(at(10).map((item) => item.vat)),
    dTotIVA: vatTotal,
    dBaseGrav5: base5,
    dBaseGrav10: base10,
    dTBasGraIVA: round8(base5 + base10),
  }
}

function documentNode(input: InvoiceInput, items: PricedItem[], total: number, vatTotal: number) {
  const { issuer, timbrado } = input
  return {
    dFecFirma: input.signatureDate,
    dSisFact: 1,
    gOpeDE: { iTipEmi: 1, dDesTipEmi: 'Normal', dCodSeg: input.securityCode },
    gTimb: {
      iTiDE: 1,
      dDesTiDE: 'Factura electrónica',
      dNumTim: timbrado.number,
      dEst: timbrado.establishment,
      dPunExp: timbrado.expeditionPoint,
      dNumDoc: String(input.number).padStart(7, '0'),
      dFeIniT: timbrado.startDate,
    },
    gDatGralOpe: {
      dFeEmiDE: input.issueDate,
      gOpeCom: {
        iTipTra: 1,
        dDesTipTra: 'Venta de mercadería',
        iTImp: 1,
        dDesTImp: 'IVA',
        cMoneOpe: 'PYG',
        dDesMoneOpe: 'Guarani',
      },
      gEmis: {
        dRucEm: issuer.ruc,
        dDVEmi: issuer.rucCheckDigit,
        iTipCont: issuer.taxpayerType,
        dNomEmi: input.environment === 'test' ? TEST_LEGEND : issuer.name,
        dDirEmi: issuer.address,
        dNumCas: issuer.houseNumber,
        cDepEmi: issuer.departmentCode,
        dDesDepEmi: issuer.departmentName,
        cCiuEmi: issuer.cityCode,
        dDesCiuEmi: issuer.cityName,
        dTelEmi: issuer.phone,
        dEmailE: issuer.email,
        gActEco: issuer.activities.map((activity) => ({
          cActEco: activity.code,
          dDesActEco: activity.description,
        })),
      },
      gDatRec: receiverNode(input.receiver),
    },
    gDtipDE: {
      gCamFE: { iIndPres: 1, dDesIndPres: 'Operación presencial' },
      gCamCond: {
        iCondOpe: 1,
        dDCondOpe: 'Contado',
        gPaConEIni: input.payments.map(paymentGroup),
      },
      gCamItem: items.map((item, index) =>
        itemNode(
          input.environment === 'test' && index === 0
            ? { ...item, description: TEST_LEGEND }
            : item
        )
      ),
    },
    gTotSub: totalsNode(items, total, vatTotal),
  } satisfies XmlNode
}

/** Builds, signs and adds the QR. The signature covers DE; the QR goes outside it. */
export function issueInvoice(
  input: InvoiceInput,
  credentials: SigningCredentials,
  csc: Csc
): IssuedDocument {
  const items = input.items.map(priceItem)
  const total = sum(items.map((item) => item.total))
  const vatTotal = sum(items.map((item) => item.vat))
  assertInvoice(input, total)

  const cdc = buildCdc({
    documentType: 1,
    ruc: input.issuer.ruc,
    rucCheckDigit: input.issuer.rucCheckDigit,
    establishment: input.timbrado.establishment,
    expeditionPoint: input.timbrado.expeditionPoint,
    number: input.number,
    taxpayerType: input.issuer.taxpayerType,
    issueDate: input.issueDate,
    emissionType: 1,
    securityCode: input.securityCode,
  })
  const content = writeXml({ dDVId: cdc.slice(-1), ...documentNode(input, items, total, vatTotal) })
  const unsigned =
    `<rDE xmlns="${NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
    `xsi:schemaLocation="${NAMESPACE} siRecepDE_v150.xsd">` +
    `<dVerFor>150</dVerFor><DE Id="${cdc}">${content}</DE></rDE>`
  const signed = signDocument(unsigned, credentials)

  const { receiver } = input
  const qrUrl = buildQrUrl({
    environment: input.environment,
    cdc,
    issueDate: input.issueDate,
    receiver:
      receiver.kind === 'taxpayer'
        ? { isTaxpayer: true, id: receiver.ruc }
        : { isTaxpayer: false, id: receiver.kind === 'anonymous' ? '0' : receiver.number },
    total,
    vatTotal,
    itemCount: items.length,
    digestValue: signed.digestValue,
    cscId: csc.id,
    csc: csc.secret,
  })
  const xml = signed.xml.replace(
    /<\/rDE>$/,
    `<gCamFuFD><dCarQR>${escapeXml(qrUrl)}</dCarQR></gCamFuFD></rDE>`
  )

  return { cdc, xml, qrUrl, total, vatTotal }
}
