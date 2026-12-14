# Biller Offline — servidor local (edge) en Rust + sincronización con la nube

> **Estado: PLAN PARA APROBACIÓN. No hay nada implementado.**
> Tamaño estimado: proyecto grande (varias semanas de trabajo de un agente). Ver `06-phases.md`.
> Los documentos están pensados para que un agente de desarrollo (Claude Opus 5.5) los ejecute **sin consultar al programador**, avanzando fase por fase solo cuando todos los tests de la fase pasan.

## 1. Objetivo

Un negocio sigue vendiendo cuando se cae internet: abrir caja, escanear, cobrar, imprimir y cerrar caja.
Un **servidor local en Rust** corre en el local, guarda todo en SQLite y, cuando vuelve la conexión, **sincroniza solo** con `biller.com.py`.

## 2. Decisiones por defecto (confirmar antes de la luz verde)

El agente NO preguntará: usará estos valores. Si quieres cambiar alguno, cámbialo aquí antes de aprobar.

| # | Decisión | Por defecto | Alternativa descartada y por qué |
|---|---|---|---|
| D1 | Topología | Las cajas **siempre** hablan con el servidor local (con y sin internet). Offline = "sincronización en pausa", no un modo aparte | Nube cuando hay internet y local solo en caídas: dos orígenes, dos sesiones y datos que se separan. Mucho más frágil |
| D2 | Base de datos local | **SQLite** (modo WAL), un solo archivo | Mongo local: hay que instalar y mantener un servicio más |
| D3 | Interfaz de la caja | **SPA nueva `pos-web`** (Vite + React) servida por el edge. La app Next sigue para administración, reportes y negocios sin servidor local | Next en el local: necesitaría Node + Mongo en el negocio (no es Rust) |
| D4 | Propiedad de cada caja | Cada `Checkout` pertenece **a la nube O a un servidor local**, nunca a ambos. La nube rechaza abrir/cobrar en una caja que pertenece a un edge | Edición en ambos lados: conflictos constantes |
| D5 | Numeración de facturas | **Bloques de números por caja** reservados desde la nube (200 por defecto; se recarga cuando quedan menos de 50). Los huecos se permiten y quedan registrados | Número provisional + renumerar al sincronizar: el ticket impreso ya tiene número |
| D6 | Pagos offline | Efectivo, y los demás medios con **comprobante manual** (flujo que ya existe). QR y terminal Bancard no están disponibles offline (ni en v1 en el edge) | Integrar Bancard en el edge: sin documentación aún |
| D7 | Stock | El cobro **hoy no descuenta stock**. En v1 el edge solo lee el stock como referencia. Si algún día se descuenta, hay que rediseñar con deltas | — |
| D8 | Login offline | Los hashes bcrypt de usuarios se sincronizan; el edge verifica la contraseña localmente y emite sesiones propias. La contraseña de admin para quitar ítems también se verifica local | PIN aparte: más superficie de seguridad |
| D9 | API de sincronización | **Route Handlers** en la nube bajo `/api/sync/*` (excepción documentada a la regla "Server Actions primero" de `CLAUDE.md`: el consumidor es un cliente externo). Clave de API por edge | Server Actions: no sirven para clientes que no son un navegador |
| D10 | Correo de factura | Lo envía **la nube** cuando recibe la venta sincronizada, no el edge | Enviar desde el edge: guardar credenciales SMTP en el local |
| D11 | Idioma | Interfaz y mensajes al usuario en español; logs, código y commits en inglés | — |

⚠ **Pendiente legal (no lo resuelven los tests):** si usarás factura electrónica (SIFEN) o con timbrado, hay que confirmar con tu contador que los **bloques de numeración y los huecos** son aceptables. El plan los trata como configurable.

## 3. Alcance v1 (funciona sin internet)

Iniciar sesión · abrir y cerrar caja · buscar y escanear productos · buscar/crear clientes · armar el carrito (con borrador persistente) · quitar ítems con contraseña de admin (con auditoría) · cobrar en efectivo y con comprobante manual · imprimir el ticket · ver el historial de ventas hechas en ese local · ver el estado de sincronización · cierre automático por inactividad.

## 4. Fuera de alcance v1

Cobro con QR/terminal Bancard en el edge · notas de crédito, anulaciones y reembolsos offline · reportes offline · administrar usuarios/productos/categorías offline (solo lectura; se editan en la nube) · descuento de stock · factura electrónica SIFEN · varios locales compartiendo inventario · alta disponibilidad del edge (un solo equipo por local).

## 5. Mapa de documentos

| Archivo | Contenido |
|---|---|
| `01-architecture.md` | Topología, componentes, flujos, seguridad |
| `02-sync-protocol.md` | Contrato de sincronización nube ↔ edge (endpoints, payloads, idempotencia, conflictos, numeración) |
| `03-edge-server.md` | Servidor Rust: crates, esquema SQLite, API REST, sesiones, empaquetado |
| `04-web-clients.md` | `pos-core`, el puerto `PosApi`, SPA `pos-web`, cambios en la app Next, pantallas de administración |
| `05-testing.md` | Estrategia de tests, herramientas, fixtures, escenarios E2E, presupuestos de rendimiento |
| `06-phases.md` | **Fases, tareas y puertas (gates)** que el agente debe cumplir en orden |
| `07-risks-and-handoff.md` | Riesgos, límites de lo que prueban los tests, checklist de piloto, reglas de autonomía |
| `EXECUTOR-PROMPT.md` | Prompt listo para pegarle al agente ejecutor |

## 6. Estructura final del repositorio

```
biller/
  src/            app Next (nube) — existente
  pos-core/       NUEVO  TypeScript puro: cálculos, numeración, tipos, puerto PosApi, fixtures
  pos-web/        NUEVO  SPA de la caja (Vite) — la sirve el edge
  edge/           NUEVO  workspace Rust (servidor local)
  sync-protocol/  NUEVO  JSON Schemas + fixtures compartidos por nube y edge
  scripts/verify.sh   NUEVO  ejecuta todas las puertas
  docs/offline/   NUEVO  copia de estos docs + DECISIONS.md, BLOCKERS.md, RUNBOOK.md
```
