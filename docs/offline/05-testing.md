# 05 — Estrategia de tests

Hoy el repositorio **no tiene ningún test** y `tsc` ya reporta errores en PDF, reportes y auth. Esta estrategia los introduce desde la fase 0. **Los tests son la puerta de avance**: sin verde no se pasa de fase.

## 1. Principios

1. Nunca se borra, se omite (`skip`/`#[ignore]`/`xit`) ni se debilita un test para que pase. Si el test está mal, se corrige con justificación en `DECISIONS.md`.
2. Determinismo: relojes y generadores de ids **inyectables** (`Clock`, `IdGen`) en el edge y en los servicios de nube nuevos. Nada de `sleep` reales salvo en E2E; en Rust usar `tokio::time::pause()`.
3. Los tests **no** tocan: la base de desarrollo (`pos-system`), correo real, el Vault, ni la red externa. BD de prueba: `biller_test_<id>` (se crea y se borra por archivo de test).
4. Un test que falla 1 de 10 veces es un bug a arreglar, no se resuelve con reintentos.
5. Todo bug encontrado después añade primero un test que lo reproduce.

## 2. Herramientas

| Capa | Herramienta |
|---|---|
| TS unit / hooks | Vitest (`node`; `jsdom` para hooks/componentes) + Testing Library |
| TS integración nube | Vitest + Prisma contra Mongo de prueba (réplica del compose); handlers de ruta invocados directamente con `Request` |
| Contratos | `ajv` + `ajv-formats` (TS) y `jsonschema` (Rust) sobre `sync-protocol/**` |
| Rust | `cargo test`, `tower::ServiceExt::oneshot` (API sin red), `wiremock` (nube falsa), `proptest`, `tempfile` |
| E2E sistema | `docker-compose.e2e.yml` (mongo, nube, edge, **toxiproxy**, runner) + Vitest para escenarios de API + Playwright para UI |
| Estático | `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `npm run typecheck:new` (diferencia contra línea base), ESLint en código nuevo |

Los comandos de Docker se ejecutan en WSL (`wsl -d Ubuntu -- bash script.sh`); Docker no está en el PATH de Windows. Los tests de nube que necesitan Mongo corren dentro del contenedor `app` (`docker compose -f docker-compose.dev.yml exec -T app npx vitest run …`).

## 3. Qué prueba cada capa

### 3.1 `pos-core` (unit)
- Cálculos de carrito/IVA contra **vectores dorados** (`pos-core/fixtures/cart-vectors.json`): ≥ 300 casos (IVA 5/10, descuento 0/1/50/99/100, precios 1…999 999, cantidades 1…999, medios redondeos). Un script los **genera desde el código TypeScript real**; un test verifica que regenerarlos no cambia el archivo (cambiar el cálculo obliga a regenerar a propósito). Rust consume el mismo JSON.
- Numeración: formato, parseo, validación, límites (`0000001`, `9999999`).

### 3.2 Suite de conformidad `PosApi`
`runPosApiConformance(factory)` ejecuta el **mismo comportamiento observable** contra dos implementaciones:
(a) `DirectPosApi` (controladores del Next + Mongo de prueba) y (b) `HttpPosApi` contra el binario edge real.
Casos mínimos: agregar el mismo producto dos veces → cantidad 2; bajar cantidad > 0 sin contraseña; llevar a 0 **exige admin** (`ADMIN_REQUIRED`/código existente) y deja auditoría; cliente inexistente; producto inexistente (`PRODUCT_NOT_FOUND`); cantidad inválida (`INVALID_QUANTITY`); cobrar vacío (`DRAFT_EMPTY`); cobrar sin caja (`NO_CASH_REGISTER`); cobrar asigna número con formato `PPP-MMM-SSSSSSS` y totales iguales a los vectores; precios del borrador se congelan aunque cambie el producto; pagos con y sin comprobante; ver venta con anterior/siguiente; historial paginado; permisos por rol (`CASHIER` no puede lo de `ADMIN`). Los **códigos de error** son los de `CustomError` existentes.

### 3.3 Nube — sync (integración)
- `pull`: paginación con **empates de `updatedAt`**, cursor estable, tombstones, solo cajas del edge, `users` con hash y **ninguna fuga** (`Connection`, `EmailTemplate`, `Session`, `Settings` fuera de lista blanca: test que recorre todas las entidades y busca campos prohibidos).
- `push`: idempotencia (mismo lote dos veces → mismos resultados, una sola `Sale`); cada código de rechazo; orden FIFO y resolución de `*Ref`; fusión de cliente por RUC; transacciones atómicas (si falla un `SaleItem`, no queda `Sale`).
- `number-blocks`: 20 solicitudes concurrentes → bloques sin solapamiento; tope de tamaño; solo cajas propias.
- Auth: clave faltante/errónea (401), revocado (403), código de emparejamiento de un solo uso y expirado.
- Guardas de propiedad de caja y tombstones (incluye el **test guardián** que falla si aparece `prisma.<entidad sincronizada>.delete(` fuera del helper).
- Correo post-venta: se invoca una vez por venta recibida (mock de transporte).

### 3.4 Edge Rust
- `edge-core`: unit + `proptest` (números siempre dentro del bloque y crecientes; totales = Σ líneas).
- `edge-store`: migraciones (vacío y vN→vN+1 con datos); **atomicidad** (si falla la escritura del outbox, no queda venta; si falla la venta, no queda outbox); FTS5; restricciones (un borrador por usuario/caja, una caja abierta por caja).
- `edge-api` con `oneshot`: autenticación, permisos, expiración, bloqueo por intentos, **hash generado por `bcryptjs`** verificado por Rust (fixture), cada endpoint feliz y de error, formas de respuesta == OpenAPI.
- `edge-sync` con `wiremock` y tiempo pausado: éxito; `5xx` con backoff; red caída; `401`; `403` → se detiene; resultados `REJECTED` y dependientes; reinicio con `inflight`; no pisa filas `dirty`; tombstones; top-up de bloques; deriva de reloj.
- **Test de modelo (proptest)**: una nube falsa idempotente con fallos aleatorios (timeouts antes y después de aplicar) y reinicios del edge; invariante: cada comando queda aplicado **exactamente una vez** y en orden.

### 3.5 SPA `pos-web`
Vitest (hooks y componentes con `FakePosApi`); test de **dependencias prohibidas** (ningún `next/*` fuera de `pos-platform`, ningún `http(s)://` externo en el build); Playwright: login → abrir caja → escanear → cobrar → ver ticket → cerrar caja, **con la red externa bloqueada**.

## 4. Escenarios E2E (fase 6)

Entorno: nube + Mongo + edge + SPA. "Offline" = toxiproxy `down` entre edge y nube (`up` para reconectar). Todos con `edge` real y `nube` real.

| # | Escenario | Verifica |
|---|---|---|
| S1 | Flujo en línea completo | Venta sube en < 10 s; correo mock 1 vez |
| S2 | Vender offline y reconectar | N ventas offline → tras `up`, N ventas en la nube, mismos números, cada una una vez |
| S3 | `kill -9` del edge en medio de un cobro | Sin venta a medias; tras reiniciar, una sola venta o ninguna, nunca duplicada |
| S4 | Reenvío del mismo lote (respuesta perdida) | Sin duplicados |
| S5 | Nube cae a mitad de un lote | Se reanuda sin duplicar ni saltar |
| S6 | Bloque agotado offline | `NO_INVOICE_NUMBERS` claro; ventas previas intactas; tras reconectar se recarga |
| S7 | Dos edges, cajas distintas, a la vez | Sin solapamiento de números; sin cruces de datos |
| S8 | Revocar edge | 403 → se detiene, la caja avisa, datos locales intactos |
| S9 | Reloj del edge desfasado | Aviso en pantalla; registros marcados; la nube no los rechaza |
| S10 | Cliente creado offline con RUC ya existente | Fusión; ventas apuntan al cliente existente |
| S11 | Comando rechazado | Aparece en "Requieren atención" (edge y nube); dependientes marcados |
| S12 | Quitar ítem con contraseña de admin offline | Auditoría `deletedById/requestedById` llega a la nube |
| S13 | Cambio de contraseña/baja de usuario en la nube | Tras el pull, la contraseña vieja no entra y la sesión abierta se invalida |
| S14 | Cierre de caja offline | `expectedMoney/missingMoney` en la nube == cálculo local |
| S15 | Respaldo y restauración de la BD local | El edge restaurado continúa sin perder ni repetir |
| S16 | Catálogo de 20 000 productos | Presupuestos de rendimiento (abajo) |
| S17 | Actualización del binario con BD local vieja | Migración automática sin pérdida |

## 5. Presupuestos de rendimiento

(con 2× de tolerancia en CI) búsqueda de producto p95 < 50 ms con 20 000 productos · lectura por código de barras p95 < 10 ms · agregar ítem p95 < 30 ms · cobrar p95 < 100 ms · 1 000 ventas encoladas suben en < 60 s · primer pull de 20 000 productos < 30 s · RSS del edge < 150 MB · carga inicial de la SPA en LAN < 2 s.

## 6. Línea base de TypeScript

`scripts/tsc-baseline.sh` guarda en `docs/offline/tsc-baseline.txt` los errores **actuales**. `npm run typecheck:new` falla solo ante errores nuevos. Arreglar los antiguos es opcional (si el agente lo hace, actualiza la línea base en un commit aparte).

## 7. `scripts/verify.sh`

`scripts/verify.sh <0..7|all>` ejecuta, acumulativamente, todas las puertas de las fases ≤ N y termina con código ≠ 0 ante la primera falla, imprimiendo qué puerta falló. Es **el único criterio** de "fase terminada".
