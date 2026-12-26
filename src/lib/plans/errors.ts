import { CustomError } from '../error/custom-error'
import { formatParaguayanCurrency } from '../utils'

export const subscriptionCancelled = () =>
  new CustomError('Tu suscripción está cancelada: podés ver y exportar tus datos, pero no modificarlos.', 'SUBSCRIPTION_CANCELLED')

export const userLimitReached = (limit: number) =>
  new CustomError(`Tu plan permite hasta ${limit} usuarios activos. Desactivá uno o cambiá de plan.`, 'USER_LIMIT_REACHED')

export const EXTRA_USER_CONFIRMATION = 'EXTRA_USER_CONFIRMATION_REQUIRED'

export const extraUserConfirmation = (included: number, priceGs: number) =>
  new CustomError(
    `Tu plan incluye ${included} usuarios. En tu próximo pago mensual se sumarán ${formatParaguayanCurrency(priceGs)} por cada usuario extra.`,
    EXTRA_USER_CONFIRMATION,
  )

export const notInPlan = () => new CustomError('Tu plan no incluye esta función.', 'NOT_IN_PLAN')
