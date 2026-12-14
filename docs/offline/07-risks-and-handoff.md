# 07 — Riesgos, límites de los tests y traspaso

## 1. Qué NO pueden certificar los tests

Todos los tests en verde **no significan** "listo para producción". Quedan fuera y requieren a una persona:

| Tema | Por qué |
|---|---|
| Validez fiscal/legal de la numeración, huecos y tickets | Depende de tu contador / SET (timbrado o SIFEN). El plan lo deja configurable |
| Impresoras, lectores y hardware real | Los tests usan `window.print()` simulado y entradas de teclado |
| Terminal / QR Bancard | Fuera de v1 en el edge |
| Calidad de red real del local | E2E simula cortes, no un Wi-Fi inestable de verdad |
| Seguridad física del equipo del local | Los hashes de usuarios quedan en ese disco |

## 2. Riesgos técnicos

| Riesgo | Prob./Impacto | Mitigación |
|---|---|---|
| Reimplementar en Rust la lógica de carrito/cobro y que diverja del TS | Media / Alto | Vectores dorados compartidos + suite de conformidad contra ambas implementaciones; las reglas del Next quedan fijadas por tests de caracterización antes de tocar nada |
| Compartir componentes entre Next y SPA se rompe con APIs de Next | Media / Medio | Aislar `next/*` en `pos-platform`; test de dependencias prohibidas |
| Pérdida de datos si se borra la BD del edge | Baja / Alto | Outbox transaccional, respaldos diarios con rotación, `export-outbox`, `wipe` solo manual |
| Dos fuentes de verdad por una misma caja | Media / Alto | Propiedad de caja (D4) forzada en la nube + test |
| Hard-deletes que el edge nunca ve | Alta / Medio | Tombstones + test guardián |
| Mongo `@unique` opcional con nulos | Media / Medio | Idempotencia con `SyncReceipt` aparte (A4) |
| Red del entorno de desarrollo lenta (IPv6 sin salida, `ETIMEDOUT`) | Alta / Bajo | `NODE_OPTIONS=--dns-result-order=ipv4first`, reintentos de npm y cargo, caché de capas |
| Rust no instalado / compilación larga en WSL | Media / Bajo | P0.1 lo resuelve; caché de `target/` |
| Windows: compilar para MSVC localmente es difícil | Media / Bajo | Pruebas en Linux (WSL); binario Windows por CI |
| Complejidad del tamaño total | Alta / Alto | Fases con puertas, entregables útiles desde la fase 2 y 3 |

## 3. Reglas de autonomía para el agente ejecutor

**Puede, sin preguntar:** crear ramas, instalar herramientas de desarrollo en WSL/Docker, instalar dependencias necesarias, añadir/modificar modelos Prisma y `db push` en la BD de **desarrollo/prueba**, crear contenedores de prueba, hacer commits y `push` de `feat/offline-edge`.

**No puede, nunca:**
- Tocar `main`, reescribir historia, `push --force`.
- Leer, modificar o copiar el Vault (`../Vault`) ni usar credenciales reales (correo, Bancard, nube real). Solo credenciales **de prueba** creadas por el agente.
- Enviar correos reales o hacer llamadas a servicios externos distintos de registros de paquetes (npm/crates.io/Docker Hub).
- Borrar, omitir o debilitar tests; bajar umbrales de rendimiento sin registrarlo en `DECISIONS.md` con motivo.
- Dejar secretos en el repositorio, logs o respuestas HTTP.

**Cuando una puerta falla:**
1. Diagnosticar la causa raíz (no el síntoma) y corregir el código; añadir el test que faltaba.
2. Hasta **5 intentos** por la misma causa. Al quinto, escribir `docs/offline/BLOCKERS.md` (qué falla, evidencia, hipótesis, lo intentado) y **continuar con las tareas independientes** que no dependan de esa puerta; los bloqueos se resumen en el informe final.
3. Si falta algo que solo una persona puede dar (credencial real, decisión legal), implementar el **valor por defecto** de `README §2`, registrarlo en `DECISIONS.md` y añadirlo a `docs/pendings.md`.

**Contradicciones entre documentos:** `02`–`04` (especificaciones) mandan sobre `README` (resumen); si siguen ambiguas, decide el agente, lo registra en `DECISIONS.md` y sigue.

**Parada limpia:** al terminar la fase 7, o si todas las tareas restantes están bloqueadas, escribir `FINAL-REPORT.md` con: estado por fase, salida de `verify.sh all`, bloqueos, decisiones tomadas y pendientes humanos.

## 4. Checklist de piloto (lo hace una persona, no el agente)

1. Instalar el edge en un PC del local y emparejarlo con un código de la nube.
2. Con internet: abrir caja, vender 5 productos, comprobar que la venta aparece en la nube en segundos.
3. **Desconectar el router.** Vender 10 ventas (efectivo y con comprobante). Imprimir tickets. Cerrar caja.
4. Reconectar. Comprobar: las 10 ventas en la nube, mismos números, correos enviados, cierre de caja correcto.
5. Apagar el PC del edge en seco (cortar la corriente) durante una venta. Encender: ninguna venta duplicada ni a medias.
6. Cambiar una contraseña y un precio en la nube; ver que llegan al local sin reiniciar.
7. Revisar con el contador: numeración, huecos y formato de ticket.
8. Probar el respaldo y la restauración de la base local.
9. Dejarlo una semana "en sombra" (sin dejar de usar el sistema actual) antes de depender de él.

## 5. Dependencias externas a vigilar

Node 24 / Next 15.2.4 / Prisma 6.13 (Mongo en modo réplica obligatorio para transacciones), Rust estable, imagen `bitnamilegacy/minio` (archivada) en el entorno de desarrollo.
