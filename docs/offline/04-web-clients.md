# 04 — Clientes web: `pos-core`, puerto `PosApi`, SPA `pos-web` y cambios en el Next

## 1. Workspaces npm

Raíz `package.json` con `"workspaces": ["pos-core", "pos-web"]`. El paquete `@biller/pos-core` se consume desde el Next con `transpilePackages: ['@biller/pos-core']`.
⚠ **Trampa conocida:** `Dockerfile.dev` copia solo `package.json` y `package-lock.json` antes de `npm ci`; con workspaces hay que copiar también `pos-core/package.json` y `pos-web/package.json`, y el cálculo del hash del lockfile debe seguir funcionando. Tiene un test de construcción en la fase 0/1 (`docker build` ok). Recordar el problema de red del entorno: `NODE_OPTIONS=--dns-result-order=ipv4first` ya está en la imagen.

## 2. `pos-core` (TypeScript puro, sin React ni Next)

Contenido (se **mueve** desde `src/lib`, dejando re-exports para no romper imports):
- `cart-calculations` (`calculateItemDetails`, `calculateCartTotals`), `invoice-generator` (solo funciones puras: generar/parsear/validar; se elimina el mock `getNextInvoiceSequence` o se deja fuera del paquete), constantes de pagos y estados.
- Tipos compartidos: `Product`, `CartItem`, `SaleView`, `DraftView`, `PaymentMethod`, `Result<T>`.
- `PosApi` (puerto) y `fixtures/cart-vectors.json` (vectores dorados).
- Regla: **cero dependencias de runtime** salvo `zod` si hace falta; sin `fetch`, sin `window`.

### 2.1 Puerto `PosApi`

```ts
export type Result<T> = { ok: true; data: T } | { ok: false; code: string; message: string }

export interface PosApi {
  auth: {
    login(email: string, password: string): Promise<Result<SessionInfo>>
    logout(): Promise<Result<void>>
    session(): Promise<Result<SessionInfo | null>>
    heartbeat(): Promise<Result<void>>
    authorizeAdmin(password: string): Promise<Result<{ adminId: string }>>
  }
  catalog: {
    productByBarcode(code: string): Promise<Result<Product | null>>
    searchProducts(q: ProductQuery): Promise<Result<Paginated<Product>>>
    suggestCustomers(q: string): Promise<Result<CustomerLite[]>>
    customerByRuc(ruc: string): Promise<Result<CustomerLite | null>>
    createCustomer(input: NewCustomer): Promise<Result<CustomerLite>>
  }
  register: {
    active(): Promise<Result<ActiveRegister | null>>
    open(input: OpenRegisterInput): Promise<Result<ActiveRegister>>
    close(input: CloseRegisterInput): Promise<Result<void>>
  }
  draft: {
    get(): Promise<Result<DraftView | null>>
    addItem(productId: string, quantity?: number): Promise<Result<DraftView>>
    setQuantity(productId: string, quantity: number, adminPassword?: string): Promise<Result<DraftView>>
    removeItem(productId: string, adminPassword: string): Promise<Result<DraftView>>
    setCustomer(customerId: string | null): Promise<Result<DraftView>>
    charge(payments: DraftPayment[]): Promise<Result<{ saleNumber: string }>>
  }
  sales: {
    view(saleNumber?: string | null): Promise<Result<SaleView | null>>
    history(page: Pagination): Promise<Result<Paginated<SaleRow>>>
  }
  settings: { publicConfig(): Promise<Result<PublicConfig>> }   // negocio, inactividad, capabilities
  sync?: { status(): Promise<Result<SyncStatus>>; run(): Promise<Result<void>>; rejected(): Promise<Result<RejectedCommand[]>> }  // solo edge
}
```
Los nombres y formas salen de las acciones actuales (`saleDraftActions`, `saleActions`, `productActions`, `customerActions`, `cashRegisterActions`, `pos`). El agente los toma de ahí; **no inventa campos**.

## 3. Cambios en el Next (comportamiento visible idéntico)

1. `ServerActionsPosApi`: adaptador que implementa `PosApi` llamando a las acciones existentes (que siguen siendo la vía del Next, regla de `CLAUDE.md`).
2. Los hooks de caja (`useCartManager`, `usePaymentManager`, `useDraftCustomerSync`, `useCustomerManager`, `useInvoiceBrowser`, `useInvoiceEmail`) y componentes con llamadas directas (`BillingWorkspace`, `CustomerInfo`, `PaymentMethodsDialog`, `product-search-modal`) dejan de importar acciones y reciben el `PosApi` por **contexto React** (`PosApiProvider`). En el Next el provider usa `ServerActionsPosApi`.
3. Los componentes de caja que vayan a compartirse **no importan `next/*`**; donde hoy lo hacen (`next/link`, `next/navigation`) se aíslan en un archivo de "plataforma" (`pos-platform.tsx`) con dos implementaciones (Next y SPA).
4. Cobro con terminal (`chargeWithPosAction`) se expone como capacidad opcional `capabilities.posTerminal`; en el edge es `false`.
5. Guardas de nube por propiedad de caja (D4) en `openCheckout`, `SaleDraftController.context()`/`charge` y creación de borradores: error `CHECKOUT_OWNED_BY_EDGE` con mensaje en español.
6. Nube recibe ventas: servicio `SaleSyncService` que **reutiliza** controladores/datasources existentes (no duplica reglas) y dispara el correo de factura (mismo código que usa el cobro del Next; si hoy está dentro de una acción, se extrae a un servicio sin `cookies()`).
7. Hard-deletes con tombstone: `deleteProduct` y cualquier `.delete(` de entidades sincronizadas escriben `SyncTombstone` en la misma transacción. Un test busca nuevos `prisma.<entidad>.delete(` y falla si no pasan por el helper.

## 4. SPA `pos-web`

- Vite + React 18 + TS + Tailwind (mismo `tailwind.config` base y tokens que el Next, tema claro/oscuro incluido).
- Alias: `@/components/ui/*` → `../src/components/ui/*`, `@/components/features/billing/*` → `../src/components/features/billing/*`, `@/lib/utils` → utilidades puras. `next/link` → `pos-web/src/shims/next-link.tsx`; `next/navigation` → `shims/next-navigation.ts` (router de la SPA, p. ej. `wouter`).
- `HttpPosApi`: cliente `fetch` hacia `/v1` (mismo origen, `credentials: 'same-origin'`), tipos generados desde `edge/openapi.json` con `openapi-typescript`; cualquier `5xx`/red caída se traduce a `Result` con `code: 'EDGE_UNREACHABLE'`.
- Pantallas (v1): Login · Abrir caja · Caja (billing) · Historial + detalle de venta · Cerrar caja · **Estado de sincronización** (pendientes, rechazados, último sync, bloques de numeración, reloj).
- Banda global: **En línea / Sin conexión · N pendientes** (consulta `/v1/sync/status` cada 5 s); aviso rojo si quedan < 20 números de factura o si hay rechazos.
- Impresión del ticket: `window.print()` con hoja de estilos de ticket (80 mm); funciona sin internet.
- El escáner de códigos de barras por cámara (`@zxing`) se empaqueta local (sin CDN). Lectores USB funcionan como teclado.
- **Sin internet = sin CDN/fuentes remotas**: cualquier recurso externo se elimina o se empaqueta (test: la SPA se carga con la red bloqueada).

### 4.1 PWA y HTTPS (hecho importante)
Los *service workers* solo funcionan en contexto seguro: `https://…` o **`http://localhost`**. Una caja en `http://192.168.x.x:8080` **no** puede registrar un service worker. Como el edge ya sirve todos los archivos por la LAN, **no hace falta** service worker para que funcione offline. Plan:
- v1: `manifest.webmanifest` + iconos para "instalar como app"/modo kiosco; la caja principal usa `http://localhost:8080` en el mismo equipo del edge.
- Opcional (fase 7): TLS local en el edge (`--tls-cert/--tls-key`, rustls) con una CA interna documentada, y un service worker mínimo para el *app shell*.

## 5. Pantallas nuevas en el Next (nube)

Ruta `Administración → Servidores locales` (`/admin/edge-nodes`), SSR + Server Actions, permisos `settings:*`:
- Lista (nombre, cajas, estado, versión, último contacto, pendientes si los reporta) con acciones: crear, **generar código de emparejamiento** (se muestra una vez, vence en 15 min), **revocar**, reasignar cajas.
- Detalle: bloques de numeración y **huecos**, comandos rechazados (`SyncReceipt REJECTED`) con el motivo.
- Aviso en la ficha de caja: "Esta caja pertenece al servidor local X".
