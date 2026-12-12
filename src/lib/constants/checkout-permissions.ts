/** Permissions that may see the admin checkouts list. */
export const CHECKOUT_LIST_PERMISSIONS = ['checkout:manage', 'checkout:finalize', 'cashRegister:manage', 'cashRegister:read']

export const canListCheckouts = (permissions: string[]) =>
  CHECKOUT_LIST_PERMISSIONS.some((p) => permissions.includes(p))
