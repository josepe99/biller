import { useState, useEffect } from 'react'
import { generateInvoiceNumber as buildInvoiceNumber } from '@/lib/utils/invoice-generator'

/** Preview of the next invoice number of a checkout ('' when unknown). */
const previewInvoiceNumber = (checkout: any): string =>
  checkout?.invoicePrefix && checkout?.invoiceMiddle && typeof checkout?.invoiceSequence === 'number'
    ? buildInvoiceNumber({ prefix: checkout.invoicePrefix, middle: checkout.invoiceMiddle, sequence: checkout.invoiceSequence })
    : ''

export function useInvoiceManager(checkout: any) {
  // Computed synchronously, so a server-provided checkout renders the number in the first HTML
  const [currentInvoiceNumber, setCurrentInvoiceNumber] = useState<string>(() => previewInvoiceNumber(checkout))
  const [invoiceHistory, setInvoiceHistory] = useState<any[]>([])
  const [currentHistoryIndex, setCurrentHistoryIndex] = useState<number>(-1)

  useEffect(() => {
    const initializeInvoice = async () => {
      await handleGenerateInvoiceNumber()
    }
    initializeInvoice()
    // eslint-disable-next-line
  }, [checkout])

  const handleGenerateInvoiceNumber = async () => {
    try {
      if (checkout?.invoicePrefix && checkout?.invoiceMiddle && typeof checkout?.invoiceSequence === 'number') {
        const invoiceNumber = buildInvoiceNumber({
          prefix: checkout.invoicePrefix,
          middle: checkout.invoiceMiddle,
          sequence: checkout.invoiceSequence
        })
        setCurrentInvoiceNumber(invoiceNumber)
        return
      }
    } catch (error) {
      // handle error
    }
  }

  const showPreviousInvoice = () => {
    if (currentHistoryIndex > 0) {
      setCurrentHistoryIndex(prev => prev - 1)
    } else if (currentHistoryIndex === 0) {
      setCurrentHistoryIndex(-1)
    }
  }

  const showNextInvoice = () => {
    if (currentHistoryIndex > 0) {
      setCurrentHistoryIndex(prev => prev - 1)
    } else if (currentHistoryIndex === 0) {
      setCurrentHistoryIndex(-1)
    }
  }

  return {
    currentInvoiceNumber,
    setCurrentInvoiceNumber,
    invoiceHistory,
    setInvoiceHistory,
    currentHistoryIndex,
    setCurrentHistoryIndex,
    handleGenerateInvoiceNumber,
    showPreviousInvoice,
    showNextInvoice
  }
}
