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

**Double charges** (`src/lib/services/pos/charge.service.ts`): every charge is stored (`PosCharge`) against the
sale in progress. Asking again returns the approval already obtained; after a timeout the status is `unknown` and the
provider is asked what happened (`lookup`) before anything is sent again; a sale can never have more on the terminal
than its total. A real adapter must implement `lookup` by `attemptKey`, and return `error` from `charge` only when the
customer was certainly not charged.

Still pending, not blocked by Bancard:

- [ ] Voids: a charge approved on the terminal that ends up unused (the customer switches to cash) has to be voided by
      hand on the terminal, and nothing warns about it or records it yet.
- [ ] End-of-day comparison of `PosCharge` with the cash register close.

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
- [ ] Idempotency on Bancard's side: whether it accepts our `attemptKey` and can be queried by it.
- [ ] Certification / homologation steps required by Bancard before going live.

## 2. Invoice by email — sent after "Confirmar pago"

When a sale is charged (`chargeSaleDraftAction`), the invoice email is sent **after the response** (Next.js `after()`),
so the cashier never waits and a failed send never undoes the sale. Only customers with an email receive it.

- `sendInvoiceEmail(saleNumber)` (`src/lib/services/invoice-email-sender.service.ts`): builds the message with
  `prepareInvoiceEmail`, attaches the same invoice PDF as "Descargar PDF" (`pdfController.generateInvoiceDetail`) and sends
  it with `nodemailer` through `sendWithEmailFallback` (default EMAIL connection first, then the other ACTIVE ones).
  Returns `sent` / `skipped` (with the reason) / `failed` (with each connection's error); results are only logged (`[invoice-email]`).
- `prepareInvoiceEmail(saleNumber)` (`src/lib/services/invoice-email.service.ts`): only when the customer has an email ->
  gets the `INVOICE` template by name -> fills the `{{placeholders}}` and returns `{ to, subject, html, text }`.
  Subject: `Factura <saleNumber> - <business name>`. Otherwise `ready: false` (`NO_CUSTOMER_EMAIL` / `TEMPLATE_NOT_FOUND` / `SALE_NOT_FOUND`).
- Connections live in the database (`Connection` model, NOT .env), edited in Settings -> "Lista de conexiones".
- `EmailTemplate` model (`name` unique, e.g. `INVOICE`; `html`, `text`, `to[]` default recipients). Seeded with a default
  `INVOICE` template (`src/lib/constants/email-templates.ts`); edits are kept on re-seed.

Still pending:

- [ ] Retry later when every connection fails (today it is only logged), and a way for the cashier to see / resend.
- [ ] Editable subject in the template (the `EmailTemplate` model has no `subject` field).

**Attach the legal (DNIT) invoice - not known how to do it yet**

- [ ] Find out what the legal invoice is in our case: the **SIFEN electronic invoice (factura electronica / DE)** with its
      **KuDE** (the printable PDF) and the signed **XML**, or the pre-printed invoice with **timbrado** that we only print.
- [ ] If SIFEN: is it already issued by a provider / the DNIT e-kuatia API, or must this app generate and sign the XML (digital certificate, CDC code, QR)?
- [ ] Where do we get the final document for a sale (provider API, stored file in MinIO, or generated locally) and how do we link it to the sale?
- [ ] Attach the KuDE PDF (and optionally the XML) instead of / next to the current invoice PDF in `sendInvoiceEmail`.
- [ ] Decide what to send when the legal document is not available yet (send without it, wait, or retry later).

## 3. Security hardening for stored credentials

- [ ] Encrypt the secrets stored in `Connection.config` (EMAIL `password`, POS `privateKey`) at rest (e.g. AES-GCM with a key from an env var) instead of plain JSON in MongoDB.
- [ ] Restrict who can read/edit credential rows (server actions currently only check that a session exists).

## 4. Other

- [ ] Shared invoice links (`/?sale=<number>`) open any invoice for any logged-in user; decide whether that needs a permission check (`sales:read`).
