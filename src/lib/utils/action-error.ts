/**
 * Turns whatever a failed server action threw into a message a cashier/admin can act on (Spanish).
 * Typical causes of "unexpected response": the server restarted or was redeployed while the page was
 * open (stale action id), the session expired (middleware redirect to /login) or the server crashed.
 */
export function friendlyActionError(error: unknown, fallback = 'No se pudo completar la operación.'): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  if (/unexpected response was received from the server/i.test(raw) || /failed to find server action/i.test(raw)) {
    return 'El servidor devolvió una respuesta inesperada. Recarga la página (la sesión pudo vencer o el sistema se actualizó) e inténtalo de nuevo.'
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(raw)) {
    return 'No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.'
  }
  if (/unauthorized|no autorizado|401/i.test(raw)) {
    return 'No tienes autorización para esta acción. Inicia sesión nuevamente.'
  }
  if (/timeout|timed out/i.test(raw)) {
    return 'El servidor tardó demasiado en responder. Inténtalo de nuevo.'
  }
  return fallback
}
