import { useState } from "react";
import { usePosApi } from "@biller/pos-core/react";
import { toast } from "@/hooks/use-toast";

export function usePaymentManager({
  user,
  checkout,
  handleGenerateInvoiceNumber,
  resetCart,
  resetCustomer,
  flushCart,
}: any) {
  const api = usePosApi();
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);

  /**
   * Charges the persisted draft: the server assigns the real invoice number, computes the totals
   * from the saved items and records the payments (nothing about the sale is trusted from here).
   */
  const handleConfirmPayment = async (
    payments: { method: string; amount: number; voucherIdentifier?: string }[]
  ) => {
    if (!user || !checkout) return;
    // Every scanned product must be saved before charging, or the invoice could miss it
    let res;
    try {
      await flushCart?.();
      res = await api.draft.charge(payments);
    } catch {
      toast({ title: "No se pudo cobrar", description: "Sin conexión con el servidor.", variant: "destructive" });
      return;
    }
    if (!res.ok) {
      toast({ title: "No se pudo cobrar", description: res.message, variant: "destructive" });
      return;
    }
    toast({ title: "Venta cobrada", description: `Factura ${res.data.saleNumber}` });
    resetCart();
    resetCustomer();
    setIsPaymentModalOpen(false);
    await handleGenerateInvoiceNumber();
    // Give the user a moment to read the toast: the reload below would wipe it right away
    await new Promise((resolve) => setTimeout(resolve, 1200));
    window.location.reload();
  };

  const handleConfirmCancel = async () => {
    resetCart();
    resetCustomer();
    setIsCancelModalOpen(false);
    await handleGenerateInvoiceNumber();
  };

  return {
    isPaymentModalOpen,
    setIsPaymentModalOpen,
    isCancelModalOpen,
    setIsCancelModalOpen,
    handleConfirmPayment,
    handleConfirmCancel,
  };
}
