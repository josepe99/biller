# 03 — Servidor local `biller-edge` (Rust)

## 1. Workspace y crates (`edge/`)

| Crate | Contenido | I/O |
|---|---|---|
| `edge-core` | Dominio puro: cálculos IVA/carrito, formato y parseo de número de factura, tipos, reglas de bloques, errores | ninguna (100 % testeable) |
| `edge-store` | SQLite (sqlx, migraciones `sqlx::migrate!`), repositorios, transacciones, outbox | SQLite |
| `edge-sync` | Cliente de la nube (reqwest + rustls), motor de sync, backoff, emparejamiento | red |
| `edge-api` | axum: rutas `/v1`, sesiones, autorización, OpenAPI (utoipa), servir SPA | HTTP |
| `biller-edge` (bin) | CLI (`run`, `pair`, `backup`, `wipe`, `status`), configuración, wiring, logs | todo |

Dependencias previstas: `axum`, `tokio`, `tower-http` (trace, compression, static), `sqlx` (features `sqlite`, `runtime-tokio`, **sin macros de compilación** para no depender de una BD en build), `serde`, `serde_json`, `reqwest` (`rustls-tls`), `bcrypt`, `uuid` (v7), `time` o `chrono`, `tracing`/`tracing-subscriber`/`tracing-appender`, `thiserror`, `anyhow`, `utoipa`, `clap`, `rust-embed` (SPA embebida), `jsonschema` (tests). Dev: `wiremock`, `proptest`, `tempfile`, `tower` (`ServiceExt::oneshot`).
Rust estable, `edition = "2021"`; `#![forbid(unsafe_code)]` en todos los crates. Clippy `-D warnings`.

## 2. Configuración y emparejamiento

- Archivo `biller-edge.toml` (solo arranque): `listen = "0.0.0.0:8080"`, `data_dir`, `log_dir`, `cloud_url`. **Los datos de negocio y la clave de API viven en SQLite**, no en variables de entorno.
- `biller-edge pair --code ABCD-EFGH`: llama a `/api/sync/pair`, guarda `edge_id`, `api_key` y las cajas en `meta`, pide los bloques iniciales y hace el primer pull. Sin emparejar, `run` solo sirve una pantalla "Servidor sin configurar".
- Configuración de tiempos/umbrales (intervalos, tamaño de bloque, límite de sesión) en `meta` con valores por defecto y override por TOML.

## 3. Esquema SQLite (migración `0001`)

PRAGMAs: `journal_mode=WAL`, `synchronous=FULL` (ventas), `foreign_keys=ON`, `busy_timeout=5000`.
Fechas como texto ISO-8601 UTC. Dinero como `REAL` (igual que la nube); los cálculos se hacen con las mismas fórmulas y se verifican con vectores dorados.

| Tabla | Columnas clave |
|---|---|
| `meta` | `key PK`, `value` (edge_id, api_key, cloud_url, schema_version…) |
| `users` | `id PK` (id de nube), `email`, `name`, `lastname`, `password_hash`, `role`, `deleted_at`, `updated_at` |
| `roles`, `permissions`, `role_permissions`, `user_roles` | espejo de nube (ids de nube) |
| `categories`, `products` | `products`: `barcode` (índice), `name`, `price`, `iva`, `discount`, `unity`, `stock`, `category_id`, `deleted_at`, `updated_at`; `products_fts` (FTS5) para búsqueda por nombre/código |
| `customers` | `id PK` (cloud id o `c_<uuid>`), `cloud_id`, `client_id UNIQUE`, `ruc`, `name`, `email`, `phone`, `address`, `dirty`, `deleted_at`, `updated_at` |
| `checkouts` | `id`, `name`, `invoice_prefix`, `invoice_middle`, `is_principal` |
| `number_blocks` | `id`, `checkout_id`, `from_seq`, `to_seq`, `next_seq`, `cloud_block_id` |
| `cash_registers` | `id PK` (uuid7 local o id de nube), `cloud_id`, `checkout_id`, `opened_by`, `closed_by`, `opened_at`, `closed_at`, `status`, `initial_cash`, `expected_money`, `missing_money`, `opening_notes`, `closing_notes`, `dirty` |
| `sales` | `id PK` (uuid7), `client_id UNIQUE`, `cloud_id`, `sale_number UNIQUE` (placeholder `DRAFT-<uuid>` en borradores), `status`, `total`, `subtotal`, `tax`, `discount`, `user_id`, `customer_id`, `checkout_id`, `cash_register_id`, `created_at`, `updated_at` |
| `sale_items` | `id`, `sale_id`, `product_id`, `quantity`, `unit_price`, `total`, `list_price`, `discount_percent`, `deleted_at`, `deleted_by`, `requested_by` |
| `transactions` | `id`, `sale_id`, `payment_method`, `movement`, `amount`, `voucher_identifier`, `user_id`, `checkout_id`, `cash_register_id`, `created_at` |
| `sessions` | `id PK` (token), `user_id`, `created_at`, `expires_at`, `refresh_before`, `last_activity_at`, `user_agent`, `ip` |
| `login_attempts` | `user_id`, `attempts`, `locked_until` |
| `settings` | `name PK`, `values` (JSON), `updated_at` |
| `outbox` | `seq INTEGER PK AUTOINCREMENT`, `id UNIQUE` (uuid7), `type`, `payload` (JSON), `occurred_at`, `status` (`pending/inflight/applied/rejected`), `attempts`, `code`, `message`, `cloud_id`, `created_at`, `depends_on` |
| `sync_state` | `entity PK`, `cursor`, `last_pull_at` |

Reglas de integridad: un borrador por `(user_id, checkout_id)`; una caja `OPEN` por `checkout_id`; `sale_number` único entre ventas no-borrador.
**Migraciones**: numeradas, solo hacia adelante; `meta.schema_version`; test que carga una BD `vN` con datos y migra a `vN+1`.

## 4. API REST `/v1` (todas JSON, errores `{code, message}`)

Fuente de verdad: OpenAPI generado por utoipa y commiteado en `edge/openapi.json`. Debe devolver **las mismas formas** que hoy devuelven las acciones del Next (el agente lee `saleDraftActions.ts`, `saleActions.ts` → `SaleView`, `customerActions.ts`, `productActions.ts`, `cashRegisterActions.ts` y los copia).

| Método y ruta | Permiso | Equivalente actual |
|---|---|---|
| `POST /auth/login` `{email,password}` | — | `loginAction` |
| `POST /auth/logout` | sesión | `logoutAction` |
| `GET /auth/session` | sesión | `getSessionByIdAction` + permisos |
| `POST /auth/heartbeat` | sesión | `inactivity.ts` |
| `POST /auth/authorize-admin` `{password}` | sesión | `authorizeWithAdminPassword` |
| `GET /products?search&category&stock&page&pageSize` | `products:read` | `getProductsPageAction` |
| `GET /products/by-barcode/{code}` | sesión | `getProductByBarcodeAction` |
| `GET /customers/suggest?q` · `GET /customers/by-ruc/{ruc}` | sesión | `suggestCustomersAction`, `findCustomerByRuc` |
| `POST /customers` | `customers:create` | `createCustomer` (+ outbox `customer.upsert`) |
| `GET /checkouts` | sesión | `getCheckoutList` |
| `GET /cash-registers/active` | sesión | `getActiveByUser` |
| `POST /cash-registers/open` · `POST /cash-registers/{id}/close` | `cashRegister:*` | `openCheckout`, `closeCheckout` (+ outbox) |
| `GET /draft` · `POST /draft/items` · `PATCH /draft/items/{productId}` · `DELETE /draft/items/{productId}` · `PUT /draft/customer` · `POST /draft/charge` | sesión | `SaleDraftController` (+ outbox `sale.complete` al cobrar) |
| `GET /sales/{saleNumber}` (con anterior/siguiente) · `GET /sales?page&pageSize` | `sales:read` | `getSaleViewAction`, historial |
| `GET /settings/public` | sesión | negocio, inactividad, `capabilities` (`{online, posTerminal:false, qr:false}`) |
| `GET /sync/status` · `POST /sync/run` · `GET /sync/rejected` | sesión | nuevo |
| `GET /health` | — | nuevo (`{ok, version, schema}`) |

Todas las rutas con sesión resuelven el usuario **desde la cookie** (nunca desde el cuerpo) y comprueban permisos con las mismas reglas `resource:action` / `resource:manage` que `accessFor` del Next.

## 5. Lógica de negocio que el edge debe replicar (con tests contra vectores del TS)

1. `calculateItemDetails`: IVA 5 %/10 %, descuento % → `unitPriceWithIVA = round(list × (1 − d/100))`, `unitPriceWithoutIVA = unitPrice/(1+iva)`, etc. **Redondeo**: JS `Math.round` ≡ Rust `f64::round` solo para valores ≥ 0 (los precios lo son); cubierto por vectores.
2. `linePrices` del borrador: `unitPrice = unitPriceWithIVA`, `total = lineTotalWithIVA`, `listPrice`, `discountPercent`.
3. `computeTotals` al cobrar: `total = Σ line.total`; `tax = Σ line.total / (iva==5 ? 21 : 11)`; `subtotal = total − tax`; `discount = Σ (listPrice − unitPrice) × qty`.
4. Quitar ítem = reducir cantidad a 0 exige contraseña de un **admin** (verificada localmente); la línea se marca `deleted_at` con `deleted_by` y `requested_by`.
5. Cobro: precios de las líneas guardadas (no los de hoy), un solo número del bloque, `createdAt = ahora`, pagos como `Transaction INCOME`, `voucher_identifier` solo si no es `CASH`.
6. Cierre de caja: misma fórmula de `expectedMoney`/`missingMoney` (suma de transacciones de la caja y usuario en la ventana `openedAt..closedAt` + `initialCash` en efectivo); `assumeExactCount` para el cierre automático.
7. Inactividad: misma configuración; a los N minutos la sesión expira y la caja se cierra con `assumeExactCount` (como `inactivity.service.ts`).
8. Bloqueo de cuenta por intentos fallidos: mismos umbrales que `auth.ts` (el agente los lee y los copia), en `login_attempts`.

## 6. Procesos en segundo plano (tokio tasks)

`sync_engine` · `session_reaper` (expira sesiones y cierra cajas inactivas) · `backup_job` (diario: `VACUUM INTO` + rotación de 14) · `clock_check` (cada hora). Todos cancelables con apagado ordenado (`SIGTERM`/Ctrl-C): termina la petición en curso y **no** corta una transacción.

## 7. Empaquetado y operación

- Binarios: Linux `x86_64-unknown-linux-musl` y Windows `x86_64-pc-windows-msvc` (CI con GitHub Actions o `cross`; las pruebas locales corren en WSL/Linux).
- La SPA se compila antes (`pos-web/dist`) y se **embebe** con `rust-embed`; el edge es un único archivo.
- Linux: unidad `systemd` (`deploy/biller-edge.service`, `Restart=always`). Windows: servicio con NSSM o `sc create` documentado en `RUNBOOK.md`.
- Logs en archivo rotado diario (`tracing-appender`), nivel configurable; **nunca** se loguean contraseñas, hashes ni claves.
- Comandos de emergencia: `biller-edge export-outbox --out ventas.json` (respaldo manual si algo falla), `biller-edge wipe` (borra BD local y clave), `biller-edge backup`.
