/** Shown when the user has no open cash register: the sale in progress is saved on it. */
export function NoCashRegisterNotice() {
  return (
    <p role="status" className="border-b bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
      Abre una caja para empezar a vender: la venta en curso se guarda en la caja abierta.
    </p>
  )
}
