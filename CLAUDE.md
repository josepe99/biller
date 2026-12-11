# Biller — project instructions

## Rendering and data access

- **Prefer server-side rendering over client-side rendering.** Load a page's data in its server component (`src/app/**/page.tsx`, a service in `src/lib/services`, or a controller) and pass it to the client as initial props, so the first HTML arrives complete. Use `'use client'` only for the interactive part (state, events, browser APIs), keep those components as small as possible, and seed them with the server data instead of fetching on mount.
- **Prefer Server Actions over API requests.** Mutations and client-triggered reads go through Server Actions (`src/lib/actions`, `'use server'`) that call controllers, not through `fetch` to `src/app/api` routes. Add an API route only when a Server Action can't be used (e.g. file uploads/streams consumed by external clients, webhooks).
- Server Actions are public endpoints: resolve the user from the session cookie on the server (never trust ids sent by the client) and check permissions there.
