/**
 * Session lifetime settings (shared by server and client code).
 *
 * Sessions are "sliding": every time the app validates the session (on load and every
 * 30 min while open) and `refreshBefore` has passed, `expiresAt` is pushed forward by
 * SESSION_DURATION_MS and the cookie is renewed. A user who opens the app at least once
 * every SESSION_DURATION_MS stays logged in indefinitely.
 */
const DAY_MS = 24 * 60 * 60 * 1000

/** How long a session stays valid without activity. */
export const SESSION_DURATION_MS = 30 * DAY_MS

/** Renew the session (and cookie) when it was last renewed more than this long ago. */
export const SESSION_REFRESH_AFTER_MS = 1 * DAY_MS

/** Cookie max-age in seconds (matches the session duration). */
export const SESSION_COOKIE_MAX_AGE_S = SESSION_DURATION_MS / 1000
