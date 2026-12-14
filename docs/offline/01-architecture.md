# 01 — Arquitectura

## 1. Topología

```
                    INTERNET
                       │ HTTPS (clave de API por edge)
   ┌───────────────────┴─────────────────────┐
   │ NUBE  biller.com.py                      │
   │  Next 15 (admin, reportes, cajas propias)│
   │  /api/sync/*  ← NUEVO                    │
   │  MongoDB (réplica) + Prisma              │
   └───────────────────┬─────────────────────┘
                       │  pull (referencia) ▼   push (ventas, cajas) ▲
   ┌───────────────────┴─────────────────────┐
   │ LOCAL  biller-edge (Rust, un binario)    │
   │  API REST /v1  +  sirve pos-web (SPA)    │
   │  SQLite (WAL)  +  outbox  +  motor sync  │
   └───────┬─────────────┬─────────────┬─────┘
        navegador     navegador     navegador      ← LAN (http://caja.local:8080)
        caja 1        caja 2        etc.
```

Reglas de oro:
1. **Una sola ruta de código en la caja.** El navegador solo habla con el edge. El edge decide si hay internet.
2. **La nube es la fuente de verdad de los datos de referencia** (usuarios, productos, clientes, cajas, ajustes). El edge los copia.
3. **El edge es la fuente de verdad de lo que ocurre en sus cajas** (ventas, aperturas/cierres). La nube los recibe.
4. **Todo lo que sube es idempotente** (cada comando lleva un id único; reenviar nunca duplica).
5. **Una venta nunca se pierde**: se escribe en SQLite junto con su fila de outbox en **una sola transacción**.

## 2. Componentes

| Componente | Tecnología | Responsabilidad |
|---|---|---|
| Nube (existente) | Next 15, Prisma, MongoDB | Administración, reportes, correo, API de sync |
| `edge/` | Rust: axum, tokio, sqlx (SQLite), reqwest (rustls), bcrypt, uuid v7, tracing, utoipa | API de caja, sesiones, carrito, cobro, numeración, outbox, sync |
| `pos-core/` | TypeScript puro | Cálculos de carrito/IVA, formato de factura, tipos, puerto `PosApi` |
| `pos-web/` | Vite + React 18 + Tailwind | UI de caja contra el edge (reutiliza componentes del Next vía alias) |
| `sync-protocol/` | JSON Schema + fixtures | Contrato único validado por tests en TS y en Rust |

## 3. Flujos

### 3.1 Venta con internet
Caja → `POST /v1/draft/charge` → el edge, en una transacción SQLite: toma el siguiente número del bloque local, cierra el borrador como `COMPLETED`, escribe pagos y **una fila de outbox `sale.complete`** → responde con el número → el motor de sync (siguiente ciclo, ~5 s) sube la venta → la nube la registra (+ correo).

### 3.2 Venta sin internet
Idéntico, salvo que el motor de sync falla al conectar y reintenta con backoff. La caja muestra la banda **"Sin conexión · N ventas pendientes"**. Al volver la red, el outbox se vacía en orden.

### 3.3 Arranque / reconexión
1. Subir outbox (FIFO).
2. Si quedan < 50 números en un bloque → pedir bloque nuevo.
3. Bajar cambios de referencia por cursor.
4. Re-evaluar sesiones (usuario eliminado/bloqueado → sesión inválida).

### 3.4 Propiedad de cajas
`Checkout.edgeNodeId` (nube). Si no es nulo, las acciones de nube que abren caja, crean borradores o cobran en esa caja devuelven un error claro ("Esta caja se maneja desde el servidor local"). El admin sigue pudiendo **ver** todo en reportes.

## 4. Seguridad

| Tema | Decisión |
|---|---|
| Autenticación edge↔nube | `Authorization: Bearer <apiKey>` + `X-Edge-Id`. La nube guarda solo el hash SHA-256. Se emite al **emparejar** con un código de un solo uso y 15 min de vida. Revocable desde la nube (el edge recibe 403 y se detiene) |
| Transporte | HTTPS obligatorio hacia la nube (rustls). En la LAN, HTTP; TLS local opcional (fase 7) |
| Sesiones locales | Token aleatorio de 256 bits en cookie `HttpOnly; SameSite=Lax` (`Secure` si hay TLS). Misma política de expiración/inactividad que la nube |
| Hashes de contraseñas en el edge | Es el costo de poder iniciar sesión offline. Mitigar: archivo SQLite con permisos 600, documentar cifrado de disco, comando `wipe`, y revocación desde la nube |
| Secretos que **nunca** bajan al edge | `Connection` (SMTP, POS), claves, `EmailTemplate`. Solo una lista blanca de `Settings` |
| Confianza en datos de la caja | La nube **revalida todo** al recibir: edge activo, caja asignada, usuario existente, productos existentes, número dentro del bloque, totales recalculados (tolerancia 1 Gs) |
| Auditoría | Se conservan `deletedById/requestedById` de ítems quitados y el id del edge en cada registro recibido (`SyncReceipt`) |
| Reloj | El edge compara su hora con `GET /api/sync/time`; si difiere > 2 min lo avisa en pantalla. La nube acepta `occurredAt` con tolerancia de 24 h; fuera de eso guarda la hora de recepción y marca el registro |

## 5. Lo que cambia en el código existente (resumen)

- Nube: modelos Prisma nuevos (`EdgeNode`, `EdgePairingCode`, `SyncReceipt`, `InvoiceNumberBlock`, `SyncTombstone`), `Checkout.edgeNodeId`, índices `updatedAt`, rutas `/api/sync/*`, pantalla de administración de servidores locales, bloqueo de cajas ajenas, envío de correo al recibir ventas.
- Hard-deletes de entidades sincronizadas pasan a registrar un **tombstone** (hoy `deleteProduct` borra de verdad y el edge nunca se enteraría).
- La lógica de cobro/carrito del Next se vuelve utilizable desde un puerto (`PosApi`) para compartir pruebas y UI; su comportamiento visible **no cambia**.
- `CLAUDE.md`: se documenta la excepción "API REST para clientes externos (edge)".

## 6. ADRs resumidos

| ADR | Decisión | Consecuencia aceptada |
|---|---|---|
| A1 | Edge-first siempre (D1) | Los cambios de la nube llegan al local con retraso (≤ 30 s con internet) |
| A2 | Outbox transaccional | Cada escritura de negocio añade una fila de outbox |
| A3 | Pull por `updatedAt` + id (cursor compuesto) | Se necesita índice `updatedAt` y tombstones para hard-deletes |
| A4 | Idempotencia por `SyncReceipt` (colección aparte) en vez de `clientId` único en `Sale` | Evita `@unique` opcional en Mongo (los nulos chocan) |
| A5 | OpenAPI generado desde Rust (utoipa) y commiteado; el cliente TS se genera de ahí | El contrato de la caja tiene una sola fuente |
| A6 | SPA reutiliza componentes del Next con alias a shims de `next/*` | Hay que evitar APIs de Next nuevas en componentes compartidos (un test lo vigila) |
