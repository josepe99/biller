# SIFEN electronic invoicing

## Sources

- DNIT, Manual Técnico SIFEN v150: https://www.dnit.gov.py/web/e-kuatia/documentacion-tecnica
- DNIT, Nota Técnica 028 (2026-12-04), on the same page.
- DNIT, Guía de Pruebas e-Kuatia (February 2026): https://www.dnit.gov.py/documents/20123/424160/Guia+de+Pruebas+para+e-kuatia.pdf
- XML schemas: https://ekuatia.set.gov.py/sifen/xsd/ (copies in `tests/fixtures/sifen-xsd`).

## Done (`src/lib/sifen`)

| File | What it does | Manual |
|---|---|---|
| `cdc.ts` | Control code (CDC), check digit, security code | §10.1-§10.3 |
| `invoice.ts`, `payments.ts`, `xml.ts` | Invoice XML in guaraníes, paid at the counter | §10.4 |
| `signature.ts` | Enveloped RSA-SHA256 signature | §7.6-§7.7 |
| `qr.ts` | QR code content | §13.8 |

The CDC, its check digit and the QR hash reproduce the worked examples of the manual.
The signed invoice is valid against the official schema.

## Testing against DNIT

From the test guide, §2 and §4.1:

- Timbrado: the RUC without check digit (a leading `0` may be added), valid from the date of
  enablement as electronic issuer in Marangatu.
- Generic CSC: `0001` / `ABCD0000000000000000000000000000` (also `0002` / `EFGH...`).
- A qualified certificate from a PSC, with the RUC and the `clientAuth` key usage.
- Issuer data must match Marangatu; the issuer name and the first item carry the test legend.

## Pending

Fiscal profile and encrypted certificate per company, sending and queries, cancellation,
number voiding (inutilización), credit notes, KuDE and the POS integration.

## Not verified

- Nothing has been sent to DNIT. It needs a RUC, a timbrado, a certificate and the test CSC.
  Schema validity does not cover the business validations of the manual.
- Notes 001 to 027 have not been reviewed one by one against the manual.
- Canonicalization of `SignedInfo`: the example of §7.6 uses inclusive C14N (followed here);
  §7.7 only mentions exclusive C14N.
- Check digit of a RUC with letters (ASCII code): the algorithm document the manual links to was
  not retrieved.
- QR portal host: the manual writes it both with and without `www`.
- Test legend: Manual §12 (rule D105, 2019) requires a different issuer name ("DE generado en
  ambiente de prueba - sin valor comercial ni fiscal") than the 2026 guide (followed here).
- Card brand is sent as "Otra" and every item unit as "UNI": Biller does not record the brand,
  and units are not mapped yet.
- Whether DNIT charges per document.
