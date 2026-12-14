# 02 — Protocolo de sincronización nube ↔ edge

Fuente única del contrato: `sync-protocol/schemas/*.json` (JSON Schema 2020-12) y `sync-protocol/fixtures/**` (ejemplos reales). Tanto los tests TypeScript (ajv) como los de Rust (`jsonschema`) validan contra los **mismos archivos**.

## 1. Modelos nuevos en la nube (Prisma, MongoDB)

```prisma
enum EdgeStatus { ACTIVE REVOKED }

model EdgeNode {
  id           String     @id @default(auto()) @map("_id") @db.ObjectId
  name         String     @unique
  checkoutIds  String[]   @db.ObjectId        // cajas que le pertenecen (D4)
  apiKeyHash   String?                        // sha256 de la clave; null hasta emparejar
  status       EdgeStatus @default(ACTIVE)
  version      String?                        // versión del binario
  lastSeenAt   DateTime?
  lastPullAt   DateTime?
  lastPushAt   DateTime?
  createdAt    DateTime   @default(now())
  updatedAt    DateTime   @updatedAt
  deletedAt    DateTime?
}

model EdgePairingCode {            // código de un solo uso
  id        String    @id @default(auto()) @map("_id") @db.ObjectId
  edgeId    String    @db.ObjectId
  codeHash  String    @unique
  expiresAt DateTime
  usedAt    DateTime?
  createdAt DateTime  @default(now())
}

model SyncReceipt {                // idempotencia: 1 fila por comando recibido
  id          String   @id @default(auto()) @map("_id") @db.ObjectId
  edgeId      String   @db.ObjectId
  commandId   String                          // UUIDv7 generado por el edge
  type        String
  status      String                          // APPLIED | REJECTED
  cloudId     String?
  code        String?
  message     String?
  receivedAt  DateTime @default(now())
  @@unique([edgeId, commandId])
}

model InvoiceNumberBlock {
  id         String   @id @default(auto()) @map("_id") @db.ObjectId
  checkoutId String   @db.ObjectId
  edgeId     String   @db.ObjectId
  fromSeq    Int
  toSeq      Int
  createdAt  DateTime @default(now())
  @@index([checkoutId, fromSeq])
  @@index([edgeId])
}

model SyncTombstone {              // borrados físicos de entidades sincronizadas
  id        String   @id @default(auto()) @map("_id") @db.ObjectId
  entity    String
  entityId  String
  deletedAt DateTime @default(now())
  @@index([deletedAt])
}
// Checkout: + edgeNodeId String? @db.ObjectId
// Índice @@index([updatedAt]) en: User, Role, Permission, UserRoleAssignment, RolePermission,
//   Category, Product, Customer, Checkout, CashRegister, Settings
```

## 2. Autenticación y errores HTTP

- Todas las rutas `/api/sync/*` (salvo `pair`) exigen `Authorization: Bearer <apiKey>` y `X-Edge-Id`.
- `401` clave inválida · `403` edge revocado (el edge **se detiene** y muestra "Servidor revocado") · `400` esquema inválido · `413` lote demasiado grande (máx. 200 comandos) · `429` límite de tasa · `5xx` reintentar.
- Resultados por comando van en el cuerpo `200`; un comando rechazado **no** falla el lote.

## 3. Endpoints

### POST `/api/sync/pair` (sin clave)
`{ "code": "ABCD-EFGH", "name": "Local Centro", "version": "0.1.0" }` → `{ "edgeId", "apiKey", "checkouts": [Checkout], "serverTime" }`.
La clave se devuelve **una vez**. El código se marca usado en la misma transacción.

### GET `/api/sync/time`
`{ "serverTime": "2026-12-14T12:00:00.000Z" }`

### GET `/api/sync/pull?entity=<e>&cursor=<c>&limit=<n≤500>`
Entidades y orden de dependencia: `permissions, roles, role_permissions, users, user_roles, categories, products, customers, checkouts, settings, cash_registers, tombstones`.

```json
{ "entity": "products",
  "items": [ { "id": "…", "name": "…", "price": 12000, "iva": 10, "discount": 0, "unity": "UN",
               "barcode": "…", "stock": 5, "categoryId": "…", "updatedAt": "…", "deletedAt": null } ],
  "nextCursor": "eyJ1IjoiMjAyNi0…In0",   // base64 de {u: updatedAt ISO, i: id}; null si no hay más
  "hasMore": false,
  "serverTime": "…" }
```
- Orden estable: `(updatedAt ASC, id ASC)`; condición `updatedAt > u OR (updatedAt = u AND id > i)`.
- Los campos son los del modelo Prisma (sin relaciones). `users` incluye `password` (hash bcrypt). **Nunca** `Connection`, `EmailTemplate`, `Session`.
- `settings`: solo la lista blanca `business_setting` y la clave de inactividad (ver `src/lib/constants/inactivity.ts`).
- `cash_registers`: solo las de las cajas del edge y solo las `OPEN` en el primer pull (después el edge es el dueño).
- `tombstones`: `{ entity, entityId, deletedAt }`; el edge borra esa fila local.
- El primer pull (cursor nulo) sube todo en páginas; el edge aplica cada página en **una transacción**.

### POST `/api/sync/number-blocks`
`{ "checkoutId": "…", "size": 200 }` → `{ "blockId", "checkoutId", "prefix": "001", "middle": "001", "fromSeq": 1201, "toSeq": 1400 }`.
Implementación: transacción Mongo que hace `checkout.invoiceSequence += size` y guarda el bloque `(old+1 .. old+size)`. Tope `size ≤ 1000`; solo cajas del edge.

### POST `/api/sync/push`
```json
{ "commands": [ { "id": "018f…(uuidv7)", "type": "sale.complete", "occurredAt": "2026-12-14T11:58:03.120Z", "payload": { } } ] }
→ { "results": [ { "id": "018f…", "status": "APPLIED|REJECTED", "cloudId": "…", "code": null, "message": null } ] }
```
Los comandos se procesan **en orden**. Si un `id` ya existe en `SyncReceipt`, se devuelve el resultado guardado (idempotente). Cada comando se aplica en su propia transacción y escribe su `SyncReceipt` dentro de ella.

## 4. Comandos (payloads)

| Tipo | Payload | Efecto en la nube |
|---|---|---|
| `customer.upsert` | `{ clientId, name, ruc?, email?, phone?, address? }` | Crea cliente. Si ya existe uno con el mismo RUC → `APPLIED` con el `cloudId` **existente** (fusión) |
| `cashRegister.open` | `{ clientId, checkoutId, openedById, initialCash, openingNotes?, openedAt }` | Crea `CashRegister` OPEN. Rechaza si ya hay una OPEN en esa caja |
| `sale.complete` | ver abajo | Crea `Sale` COMPLETED + `SaleItem` + `Transaction` en una transacción |
| `cashRegister.close` | `{ cashRegisterRef, closedById, finalAmounts, closingNotes?, closedAt, assumeExactCount? }` | Reusa `CashRegisterController.closeCheckout` (calcula `expectedMoney/missingMoney` en la nube) |

`sale.complete`:
```json
{ "clientId": "uuid", "saleNumber": "001-001-0001201", "checkoutId": "…",
  "cashRegisterRef": { "cloudId": "…" } ,           // o { "clientId": "…" } si aún no subió
  "userId": "…", "customerRef": { "cloudId": "…" } ,// o { "clientId": "…" } o null
  "createdAt": "…",
  "items": [ { "productId": "…", "quantity": 2, "unitPrice": 9000, "total": 18000,
               "listPrice": 10000, "discountPercent": 10, "removed": false,
               "removedById": null, "requestedById": null } ],
  "payments": [ { "method": "CASH", "amount": 20000, "voucherIdentifier": null } ],
  "totals": { "total": 18000, "subtotal": 16364, "tax": 1636, "discount": 2000 } }
```
`*Ref` se resuelve así: `cloudId` directo, o `clientId` → `SyncReceipt.cloudId` (por eso el orden FIFO importa).

## 5. Validaciones de la nube y códigos de rechazo

| Código | Cuándo |
|---|---|
| `CHECKOUT_NOT_OWNED` | La caja no está en `EdgeNode.checkoutIds` |
| `UNKNOWN_USER` / `UNKNOWN_PRODUCT` / `UNKNOWN_REF` | Id inexistente (los productos con `deletedAt` **sí** valen) |
| `NUMBER_OUT_OF_BLOCK` | `saleNumber` no cae en un bloque de ese edge+caja, o prefijo/medio no coinciden |
| `NUMBER_CONFLICT` | `Sale.saleNumber` ya existe con otro `clientId` |
| `TOTALS_MISMATCH` | `|Σ items − total| > 1` o los totales declarados no cuadran (tolerancia 1 Gs) |
| `PAYMENTS_MISMATCH` | `Σ pagos < total − 1` |
| `CASH_REGISTER_CONFLICT` | Abrir con otra OPEN, o cerrar una ya cerrada |
| `DEPENDENCY_REJECTED` | Depende de un comando que fue rechazado |
| `INVALID_PAYLOAD` | Falla el JSON Schema |

Un rechazo **no se reintenta**: queda en `outbox.status = rejected` y aparece en la pantalla "Requieren atención" del edge y en la nube (`SyncReceipt` REJECTED).

## 6. Reglas de conflicto (las únicas)

| Dato | Quién gana | Detalle |
|---|---|---|
| Referencia (usuarios, productos, categorías, ajustes, cajas, roles) | Nube | El edge sobrescribe su copia |
| Clientes | Nube, salvo fila local con cambios pendientes (`dirty`) | Tras el push, el `cloudId` devuelto reemplaza al local; si hubo fusión por RUC, las ventas locales apuntan al cliente existente |
| Ventas, pagos, aperturas/cierres de caja de sus cajas | Edge | La nube solo valida y registra |
| Número de factura | Bloque | Nunca se renumera; el rechazo se resuelve a mano |
| Stock | Nube (referencia) | El edge no lo modifica (D7) |

## 7. Motor de sync del edge (comportamiento)

- Ciclo cada **5 s** si hay outbox pendiente, cada **30 s** si no, con backoff exponencial con jitter (1 s → 5 min) ante errores de red/5xx.
- Orden: `push` → `number-blocks` (si hace falta) → `pull` → `time`.
- `inflight` se devuelve a `pending` al arrancar (por si el proceso murió en medio).
- Un comando que falla por red no cambia de estado; uno `REJECTED` es terminal.
- Si un comando fue `REJECTED`, los comandos que lo referencian se marcan `DEPENDENCY_REJECTED` localmente (sin enviarlos).
- `GET /v1/sync/status` expone: `online`, `lastPushAt`, `lastPullAt`, `pending`, `rejected`, `blocks` por caja, `clockSkewSeconds`.

## 8. Numeración de facturas (detalle)

- Formato exacto existente: `PPP-MMM-SSSSSSS` (`generateInvoiceNumber`, `isValidInvoiceNumber`).
- El edge guarda bloques `(checkout, from, to, next)`. Al cobrar: `seq = next`, `next += 1`, dentro de la misma transacción de la venta.
- Recarga automática cuando `to − next < LOW_WATER` (50) y hay internet.
- Sin números disponibles: el cobro falla con `NO_INVOICE_NUMBERS` y mensaje en español; el resto sigue funcionando.
- Reporte de huecos: números de un bloque sin venta (se calcula en la nube; pantalla de administración lo lista).
