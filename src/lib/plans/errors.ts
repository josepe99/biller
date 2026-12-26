import { CustomError } from '../error/custom-error'

export const subscriptionCancelled = () =>
  new CustomError('Tu suscripción está cancelada: podés ver y exportar tus datos, pero no modificarlos.', 'SUBSCRIPTION_CANCELLED')

export const userLimitReached = (limit: number) =>
  new CustomError(`Tu plan permite hasta ${limit} usuarios activos. Desactivá uno o cambiá de plan.`, 'USER_LIMIT_REACHED')

export const notInPlan = () => new CustomError('Tu plan no incluye esta función.', 'NOT_IN_PLAN')
