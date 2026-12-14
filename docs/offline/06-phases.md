# 06 — Fases, tareas y puertas

Tamaños: S (pequeña) · M · L · XL. Orden **estricto**: no se empieza una fase sin la puerta de la anterior en verde (`scripts/verify.sh N`).

## Protocolo común (todas las fases)

- Rama `feat/offline-edge` (la crea la fase 0). Un commit por tarea, mensaje convencional en inglés (`feat(edge): …`). Al pasar la puerta: etiqueta `offline-phase-N` y entrada en `docs/offline/PROGRESS.md`.
- Se puede hacer `push` **solo de esa rama**; nunca a `main`, nunca historia reescrita.
- Cada decisión no prevista se registra en `docs/offline/DECISIONS.md` (contexto, opción elegida, motivo). No se pregunta al programador.
- Antes de tocar código existente, el agente **lee** el archivo y sus llamadores; no inventa campos ni formas.
- Cada tarea termina con sus tests escritos **antes o junto** al código.

---

## Fase 0 — Entorno y línea base (S)

| Tarea | Detalle |
|---|---|
| P0.1 | Verificar WSL Ubuntu, Docker, Node 24; instalar Rust estable con `rustup` en WSL si falta; red lenta: `CARGO_NET_RETRY=10`, `CARGO_HTTP_TIMEOUT=120`. Documentar en `docs/offline/ENV.md` |
| P0.2 | Crear la rama; copiar estos documentos a `docs/offline/` |
| P0.3 | Vitest + Testing Library + ajv; `vitest.config.ts`; scripts `test`, `test:int`; helper `withTestDb()` (BD `biller_test_*`, `db push`, borrado al final) |
| P0.4 | `scripts/tsc-baseline.sh` + `typecheck:new` |
| P0.5 | Tests de caracterización de funciones puras: `cart-calculations`, `invoice-generator`, `connection-impact`, `pagination` |
| P0.6 | Tests de caracterización de `SaleDraftController` (Mongo de prueba): flujo completo `addItem → setQuantity → removeItem(admin) → setCustomer → charge`; fija el comportamiento **antes** de refactorizar |
| P0.7 | `scripts/verify.sh` (fases 0–1 al inicio) y `docker-compose.e2e.yml` esqueleto |

**Puerta 0:** `verify.sh 0` verde: unit + integración, `typecheck:new` sin errores nuevos, `docker build -f Dockerfile.dev .` correcto.

---

## Fase 1 — `pos-core` y puerto `PosApi` en el Next (M)

| Tarea | Detalle |
|---|---|
| P1.1 | Workspaces npm + `@biller/pos-core`; mover funciones puras con re-exports; actualizar `Dockerfile.dev` (copiar `package.json` de cada workspace) |
| P1.2 | Script generador de vectores dorados + test de regresión |
| P1.3 | Tipos, `Result<T>`, `PosApi`; `ServerActionsPosApi`; `DirectPosApi` (controladores) |
| P1.4 | `PosApiProvider`; migrar hooks y componentes listados en `04 §3.2` |
| P1.5 | Aislar `next/*` de los componentes compartidos en `pos-platform` |
| P1.6 | `runPosApiConformance` y ejecución contra `DirectPosApi` |
| P1.7 | Tests de hooks/componentes con `FakePosApi` (agregar/quitar/cobrar, estados de error) |
| P1.8 | Smoke de páginas con sesión de prueba (script usado antes: sesión en Mongo + `curl`) y `next build` |

**Puerta 1:** todo lo de la 0 + conformidad (a) + `next build` + smoke 200 en `/`, `/history`, `/customers`, `/stock`, `/cash-registers`, `/admin/*`. Los tests de caracterización de P0.6 **siguen verdes sin modificarse**.

---

## Fase 2 — Nube: superficie de sincronización (L)

| Tarea | Detalle |
|---|---|
| P2.1 | Modelos Prisma de `02 §1`, `Checkout.edgeNodeId`, índices `updatedAt`; `db push` en la BD de prueba y en la de desarrollo |
| P2.2 | `SyncTombstone` + helper de borrado + test guardián |
| P2.3 | `sync-protocol/schemas` y `fixtures` de todas las entidades y comandos |
| P2.4 | Emparejamiento, clave hash, revocación, `lastSeenAt`, límite de tasa simple |
| P2.5 | `GET /api/sync/pull` (cursor compuesto, lista blanca, tombstones) |
| P2.6 | `POST /api/sync/number-blocks` (transacción, concurrencia) |
| P2.7 | `POST /api/sync/push` + `SaleSyncService` (reutiliza controladores), idempotencia por `SyncReceipt`, todos los códigos de rechazo, correo post-venta |
| P2.8 | Guardas de propiedad de caja (D4) con mensajes en español |
| P2.9 | Pantalla `/admin/edge-nodes` (lista, crear, código de emparejamiento, revocar, bloques/huecos, rechazados) |
| P2.10 | `GET /api/sync/time`; `sync-protocol/README.md` |

**Puerta 2:** suites de nube (unit + integración + contrato) verdes; concurrencia 20× sin solapes; sin fugas de campos prohibidos; página admin 200; `next build` correcto; puertas 0–1.

---

## Fase 3 — Edge Rust: núcleo (XL)

| Tarea | Detalle |
|---|---|
| P3.1 | Workspace `edge/` (5 crates), `fmt`/`clippy` limpios, logging, config TOML, CLI esqueleto, `forbid(unsafe_code)` |
| P3.2 | `edge-core`: cálculos + numeración + tipos; vectores dorados; proptest |
| P3.3 | `edge-store`: migración `0001`, repositorios, FTS5, outbox transaccional; tests de atomicidad |
| P3.4 | Autenticación: bcrypt (fixture de `bcryptjs`), sesiones, bloqueo, permisos, heartbeat, expiración, `authorize-admin` |
| P3.5 | Catálogo (productos con FTS, código de barras), clientes (+ outbox), cajas (checkouts), ajustes |
| P3.6 | Caja: abrir/cerrar + outbox + `expected/missingMoney` |
| P3.7 | Borrador y cobro: endpoints, numeración desde bloques, `sale.complete` en outbox, **misma transacción** |
| P3.8 | Ventas: ver (anterior/siguiente) e historial |
| P3.9 | OpenAPI con utoipa → `edge/openapi.json` + test de deriva |
| P3.10 | Feature `test-support`: comando `dev-seed` para cargar datos de referencia de un fixture |
| P3.11 | `HttpPosApi` (en `pos-core`) y ejecución de la suite de conformidad contra el binario edge |

**Puerta 3:** `cargo fmt --check`, `clippy -D warnings`, `cargo test` verdes; vectores dorados == TS; conformidad (b) idéntica a (a); `openapi.json` sin deriva; prueba de `kill -9` durante el cobro sin venta a medias; puertas 0–2.

---

## Fase 4 — Motor de sincronización del edge (L)

| Tarea | Detalle |
|---|---|
| P4.1 | `biller-edge pair --code …` y persistencia de `edge_id`/`api_key` |
| P4.2 | Cliente HTTP (timeouts, rustls, reintentos) |
| P4.3 | Pull por cursor, aplicación transaccional por página, tombstones, no pisar filas `dirty` |
| P4.4 | Push FIFO en lotes, resultados, dependencias, estados del outbox, `inflight → pending` al arrancar |
| P4.5 | Bloques: recarga automática, `NO_INVOICE_NUMBERS`, reporte por caja |
| P4.6 | `/v1/sync/status`, `/v1/sync/run`, `/v1/sync/rejected`, deriva de reloj |
| P4.7 | Revocación (403) → modo detenido |
| P4.8 | Invalidar sesiones de usuarios eliminados o con credenciales cambiadas tras un pull |
| P4.9 | Tests `wiremock` + proptest de modelo (nube falsa idempotente con fallos aleatorios) |
| P4.10 | Tests de contrato con los **mismos fixtures** que la nube |

**Puerta 4:** todo Rust verde + integración **edge real ↔ nube real** (S1, S2, S4, S10, S11) + puertas 0–3.

---

## Fase 5 — SPA `pos-web` (L)

| Tarea | Detalle |
|---|---|
| P5.1 | Scaffold Vite, Tailwind compartido, alias y shims, build reproducible |
| P5.2 | `PosApiProvider` con `HttpPosApi`; login; sesión; layout; tema |
| P5.3 | Pantalla de caja reutilizando componentes: búsqueda, escáner, cliente, pago, ticket/impresión |
| P5.4 | Abrir y cerrar caja |
| P5.5 | Historial y detalle de venta |
| P5.6 | Estado de sincronización, banda En línea/Sin conexión, alertas (números bajos, rechazos, reloj) |
| P5.7 | Embeber `dist/` en el edge (`rust-embed`), enrutado SPA con fallback, caché correcta |
| P5.8 | Test: la SPA carga con la red externa bloqueada; test de dependencias prohibidas |
| P5.9 | Playwright: login → abrir → escanear → cobrar → ticket → cerrar |

**Puerta 5:** build de la SPA, tests Vitest, Playwright verde, reporte de tamaño de bundle, puertas 0–4.

---

## Fase 6 — E2E offline, caos y rendimiento (L)

| Tarea | Detalle |
|---|---|
| P6.1 | `docker-compose.e2e.yml` completo (mongo, nube, edge, toxiproxy, runner) |
| P6.2 | Automatizar S1–S17 de `05 §4` |
| P6.3 | Perf: 20 000 productos y 1 000 ventas encoladas; presupuestos de `05 §5` |
| P6.4 | Soak con reloj inyectable (≈ 2 h simuladas) con cortes aleatorios; invariantes: cada venta exactamente una vez, números únicos, todos los huecos registrados |
| P6.5 | Migración de esquema local vN → vN+1 con datos |
| P6.6 | Corregir lo encontrado (cada bug con su test) |

**Puerta 6:** S1–S17 verdes en **3 corridas seguidas** sin flakes; presupuestos cumplidos; soak sin violar invariantes; puertas 0–5.

---

## Fase 7 — Operación, documentación y entrega (M)

| Tarea | Detalle |
|---|---|
| P7.1 | Binarios release (Linux musl en WSL; Windows MSVC por CI/`cross`, workflow incluido) |
| P7.2 | `deploy/`: unidad systemd, instrucciones y script de servicio Windows (NSSM/`sc`) |
| P7.3 | `docs/offline/RUNBOOK.md` en español: instalación, emparejamiento, respaldos, restauración, rechazos, cambio de equipo, wipe, actualización |
| P7.4 | (Opcional) TLS local + service worker mínimo; si no se alcanza, queda documentado como pendiente |
| P7.5 | Actualizar `CLAUDE.md` (excepción API de sync) y `docs/pendings.md` |
| P7.6 | `docs/offline/FINAL-REPORT.md`: qué se hizo, resultados de tests, límites, checklist de piloto (de `07`) |
| P7.7 | Abrir PR de la rama (sin mergear) |

**Puerta 7:** `verify.sh all` verde **desde un clon limpio**, binario arranca y pasa smoke, enlaces de la documentación válidos.
