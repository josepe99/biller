# Pending work

Status on 2026-12-26. Everything done so far is on the branch `josepe99/saas-multiempresa-plan`;
nothing has been merged into `main`.

## Waiting for something external

### 1. Electronic invoicing (SIFEN)

Done: document, signature and QR (`src/lib/sifen`, `docs/sifen.md`).

Needed: a shop enabled in the DNIT test environment, with its certificate.

- [ ] Store each shop's certificate and its password encrypted
- [ ] Send invoices to the DNIT and read the answer
- [ ] Cancellations
- [ ] Credit notes
- [ ] PDF for the customer (KuDE)
- [ ] Count each sent invoice against the plan quota (`recordInvoice` exists but is not connected)

Only the real sending needs the test shop; the rest can be built before.

### 2. Card payments with Bancard

Done: a retry never charges twice.

Needed: Bancard's documentation and test credentials.

- [ ] Bancard integration

### 3. Offline till on real phones

Done: tested in desktop Chrome with the network cut (`docs/pwa-offline.md`).

Needed: the system published with HTTPS, an Android phone and an iPhone.

- [ ] Install, pair, sell offline and synchronize on Android
- [ ] The same on iPhone (add to the home screen before pairing)
- [ ] Scan with the camera and print a receipt

## Can start at any time

- [ ] Encrypt the POS and email keys (`Connection`), which are not encrypted today. Suggested first:
      the certificate can use the same mechanism.
- [ ] Click through the reports and AI screens in a real browser
- [ ] When voiding a sale charged by card, warn that the money must also be returned on the terminal

## Last step

- [ ] Merge all phases into `main` together, only with the owner's approval
