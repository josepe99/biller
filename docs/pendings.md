# Pendings

Open points that need information or decisions from outside the code. Update this file as they get resolved.

## 1. POS / card terminal (Bancard) — blocked: no documentation or credentials yet

**What is already built**

- Admin → Configuraciones → "Terminal POS": enable/disable, provider, environment, API URL, public/private key,
  terminal id, max wait, and which methods go to the terminal (credit card, debit card, QR).
- "Confirmar pago" charges each enabled line on the terminal automatically, shows
  "Esperando aprobación…", stores the approval code as the voucher, and blocks the sale on decline/error
  with "Reintentar" / "Registrar manualmente" so a terminal outage never stops cashiers.
- A **simulator** provider to test the whole flow without hardware (amounts ending in `13` are declined).
- Settings secrets (private key, mailbox password…) are masked in every settings response and never sent to the browser.

**What is missing for the real Bancard connection** (`src/lib/services/pos/adapters.ts` → `BancardAdapter`, currently a safe placeholder that never fakes an approval)

- [ ] Which Bancard product applies: **vPOS 2.0 (e-commerce)**, an in-store/POS terminal API, or **Zimple** (wallet/QR)? They have different APIs.
- [ ] Bancard contract + **sandbox** and **production** credentials (public key, private key, commerce/terminal id) and the base URLs.
- [ ] API documentation: create-payment endpoint, request signature/token scheme, response format.
- [ ] How the result reaches us: synchronous response, **polling** a status endpoint, or a **webhook/callback** (needs a public HTTPS URL for this app).
- [ ] QR flow details: does the API return a QR to show on screen, or does the terminal display it?
- [ ] Terminal model and how it is paired to a cashier/checkout (one terminal per caja?).
- [ ] Refund / reversal / void API (cancelled or refunded sales must reverse the card charge).
- [ ] End-of-day reconciliation / settlement report (compare terminal totals vs. the cash register close).
- [ ] Error codes → friendly Spanish messages.
- [ ] Idempotency: avoid double charging if the cashier retries after a timeout.
- [ ] Certification / homologation steps required by Bancard before going live.

## 2. Invoice by email — notice only, sending not built

The home page and "Confirmar pago" show "la factura será enviada por correo" when the settings row `email_setting`
(`{ "email": "...", "password": "..." }`) exists **and** the customer has an email. Nothing is sent yet.

- [ ] SMTP host/port/security for the mailbox (Gmail/Outlook/custom) and whether app passwords are used.
- [ ] Email template (subject, body, business branding) and the PDF attachment (reuse the invoice PDF generator).
- [ ] When to send: on confirm, after printing, or in a background queue with retries.
- [ ] Failure handling: retry, and a way for the cashier to see/resend.

## 3. Security hardening for stored credentials

- [ ] Encrypt `email_setting` / `pos_setting` secrets at rest (e.g. AES-GCM with a key from an env var) instead of plain JSON in MongoDB.
- [ ] Restrict who can read/edit credential rows (server actions currently only check that a session exists).

## 4. Other

- [ ] Shared invoice links (`/?sale=<number>`) open any invoice for any logged-in user; decide whether that needs a permission check (`sales:read`).
