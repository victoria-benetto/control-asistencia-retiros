# 🩰 PROJECT_MEMORY - VULPIARE

Memoria persistente del proyecto para seguimiento de arquitectura, decisiones y estado de desarrollo.

---

## 📅 Gestión de Clases Canceladas, Reprogramación Grupal y Votación Anónima Sí/No (Desplegado en `main` y `develop`)
**Fecha**: 8 de Diciembre 2026
**Autorización**: Aprobado explícitamente por el usuario para despliegue en producción (`main` + `schema=public`).
**Hitos completados**:
1. **Modelo de Datos y Trazabilidad (`backend/prisma/schema.prisma`, `backend/prisma/apply_class_cancellations_ddl.ts`, `backend/prisma/apply_rls.ts`)**:
   - Nuevas tablas `ClassCancellation` (con estados `PENDING_RESCHEDULE`, `RESCHEDULED`, `COMPLETED`, `NO_RECOVERY`, `RESTORED`, snapshot de alumnas afectadas y estadísticas de Push) y `ClassRecoveryRsvp` (`YES`/`NO` único por alumna y cancelación).
   - Enlace opcional `AttendanceRecord.classCancellationId` para vincular asistencias de recuperación grupal (sin marcar ausencias en el día cancelado ni impactar cuotas o recuperatorios individuales).
   - DDL idempotente aplicado en `schema=dev` y `schema=public` de Supabase con RLS habilitado y permisos REST revocados para `anon`/`authenticated`.
   - **Integridad verificada en `schema=public`**: `83` alumnas, `1556` asistencias y `92` pagos 100% intactos.
2. **API REST, Reglas de Negocio y Web Push (`backend/src/utils/classCancellations.ts`, `backend/src/routes/classCancellation.routes.ts`, `attendance.routes.ts`, `pickup.routes.ts`)**:
   - **Permisos estrictos**: cancelar (`POST /api/class-cancellations`), reprogramar (`PATCH /:id/reschedule`) y restaurar (`PATCH /:id/restore`) protegidos con `requireSuperAdmin`.
   - **Notificaciones automáticas**: Web Push inmediato al cancelar, reprogramar o restaurar + liberación automática de recuperatorios individuales `PENDING` agendados justo en la clase cancelada.
   - **Votación anónima Sí/No (`POST /:id/rsvp`, `GET /student/:studentId`)**: cierra automáticamente **1 hora antes** del horario de inicio (hora Argentina UTC-3) validado en backend y frontend; porcentajes calculados estrictamente sobre quienes respondieron; privacidad total para familias (nunca expone nombres ni IDs de otras alumnas; el detalle con nombres solo se expone a admin/profes).
   - **Regla de Retiros en Recuperación**: el registro de retiros en clases reprogramadas está habilitado exclusivamente para el turno `Lunes, miércoles y viernes de 16:45 a 18` (validado en UI y en `POST /api/pickups`).
3. **Pantallas Mobile-First (`AttendanceView.tsx`, `PickupsView.tsx`, `HistoryView.tsx`, `ClassCancellationModals.tsx`, `ClassCancellationCard.tsx`, `ClassCancellationBanner.tsx`, `HomeTab.tsx`, `AttendanceTab.tsx`)**:
   - Botón `Cancelar clase` exclusivo para `SUPER_ADMIN`, modal en 1 paso (motivo, modalidad y reprogramación opcional), tarjeta de trazabilidad con reporte Push + lista de familias sin Push + botón `Copiar aviso WhatsApp`, modo asistencia de recuperación con badges de confirmación RSVP, y pestaña de auditoría `Clases Canceladas` en Historial.
   - Portal de Familias con banner persistente en `Inicio` (botones Sí/No abiertos hasta 1h antes, bloqueo automático en solo lectura pasada la hora, barras anónimas de resultados) e historial de clases canceladas en `Asistencias`.
4. **Verificación de Calidad**:
   - **Backend**: `71/71` tests pasando (`9/9` suites sobre `schema=dev`, incluyendo `class_cancellations.spec.ts`) + `tsc` con 0 errores.
   - **Frontend**: `72/72` tests pasando (`7/7` suites, incluyendo `class_cancellations.spec.tsx`) + `tsc && vite build` con 0 errores.
   - **Despliegue**: `develop` fusionado en `main` y publicado en producción (Vercel).

---

## 🔒 Blindaje Integral Anti-Manipulación por Consola, RBAC/IDOR, Scrypt, Rate Limiting y CORS (Rama `develop`)
**Fecha**: 8 de Diciembre 2026
**Hitos completados**:
1. **Cierre Total de Rutas Abiertas & Anti-IDOR (`backend/src/routes/student.routes.ts`, `attendance.routes.ts`, `pickup.routes.ts`, `payment.routes.ts`, `notification.routes.ts`)**:
   - Lectura y escritura docente protegidas con `requireAdminOrSuperAdmin`: `GET /api/students`, `GET/POST/DELETE /api/attendance*` (today, history, teachers, assistants, mark/delete), `GET/POST /api/pickups*`.
   - Rutas de portal familiar protegidas con `requireAuth` + validación de propiedad `canAccessStudent` (anti-IDOR): `GET /api/students/:id`, `POST /api/students/:id/terms`, `GET /api/payments` (`SUPER_ADMIN` total, `PARENT` restringido estrictamente a su propio `studentId`, `ADMIN` docente bloqueado con `403`), `GET /api/attendance/student/:studentId`, `POST/DELETE /api/attendance/makeup-request`, `POST /api/notifications/subscribe` y `unsubscribe`.
   - Rutas públicas estrictamente limitadas a endpoints sin PII requeridos por login/Watchdog/PWA (`/api/health`, `/api/auth/login`, `/api/payments/concepts`, `/api/students/shifts`, `/api/notifications/status`, `/api/notifications/vapid-public-key`).
2. **Cifrado de Contraseñas con Migración Transparente (`backend/src/utils/auth.ts`, `auth.routes.ts`, `admin.routes.ts`, `AdminManagement.tsx`)**:
   - Hashing con `crypto.scryptSync` + salt aleatorio de 16 bytes (cero dependencias externas) al crear/editar docentes y migración automática al iniciar sesión si la clave en DB estaba en texto plano legacy (compatibilidad 100% sin bloqueos al desplegar en `main`).
   - Eliminación total del campo `password` en las respuestas de `GET/POST/PUT /api/admin/teachers` y adaptación de `AdminManagement.tsx` (muestra `"Clave cifrada"` y hace opcional el cambio de clave al editar permisos/nombre).
3. **Rate Limiting, CORS Restringido, Cron Constant-Time y RLS (`backend/src/utils/auth.ts`, `backend/src/index.ts`, `notification.routes.ts`, `backend/prisma/apply_rls.ts`)**:
   - `loginRateLimiter` en `/api/auth/login` (HTTP `429` + `Retry-After` tras 15 intentos fallidos en 15 minutos por IP).
   - CORS restringido a mismo host (Producción + todos los Previews de Vercel), `https://vulpiareasistencias.vercel.app`, `ALLOWED_ORIGINS` opcional y `localhost` solo fuera de producción.
   - Comparación `safeStringEqual` en `verifyCronAuth` y cobertura completa de las 10 tablas en `backend/prisma/apply_rls.ts`.
4. **Compatibilidad Zero-Breakage en Frontend (`frontend/src/services/api.ts`, `frontend/src/App.tsx`)**:
   - Todas las llamadas autenticadas envían `Authorization: Bearer <token>`.
   - Auto-limpieza de sesiones `PARENT` anteriores a JWT en `localStorage` y manejo automático de HTTP `401` mediante evento `vulpiare:session-expired` para redirigir limpiamente al login sin pantallas rotas.
5. **Verificación de Calidad**:
   - **Backend**: `66/66` tests pasando (`8/8` suites, incluyendo `19/19` en `security.spec.ts`: 401 anónimo en todas las rutas, 403 RBAC/IDOR, scrypt, HTTP 429 rate-limit, CORS y SQLi) + `tsc --noEmit` con 0 errores.
   - **Frontend**: `68/68` tests pasando (`6/6` suites) + `tsc && vite build` con 0 errores.
- **Próximos pasos**: Validar en Vercel Preview (`develop`) y aguardar aprobación explícita para pasar a `main`.

---

## 🤖 Automatizaciones de Calidad, Disponibilidad 24/7 y Resiliencia (Rama `develop`)
**Fecha**: 7 de Diciembre 2026
**Hitos completados**:
1. **Healthcheck Estricto (`backend/src/utils/health.ts`, `backend/src/index.ts`, `backend/src/__tests__/health.spec.ts`)**:
   - `GET /api/health` valida conectividad real a Supabase con timeout de `5000ms` y `Cache-Control: no-store`.
   - Devuelve HTTP `200` (`status: 'ok'`, latencia DB y estado Web Push) cuando está sano, y HTTP `503` (`status: 'degraded'`) ante fallos o timeouts de DB, redactando siempre credenciales/URLs.
   - `6` pruebas unitarias y de integración añadidas en `health.spec.ts`.
2. **Uptime Watchdog 24/7 + Smoke Test Post-Despliegue (`scripts/smoke-check.mjs`, `playwright.live.config.ts`, `e2e-live/smoke.live.spec.ts`, `.github/workflows/uptime-watchdog.yml`)**:
   - Watchdog HTTP programado cada 2 horas (`0 */2 * * *`) con reintentos, vigilando Frontend `/`, `/manifest.json`, `/sw.js`, `/api/health`, `/api/payments/concepts`, `/api/notifications/status` y headers OWASP (mantiene activa Supabase y avisa si hay caídas, con soporte opcional para `ALERT_WEBHOOK_URL`).
   - Smoke test automático en navegador real (Playwright solo-lectura, sin mutaciones) tras cada deploy exitoso en `Production` de Vercel y ejecutable manualmente vía `workflow_dispatch` o `npm run smoke:live`.
3. **Blindaje Anti Pantalla Blanca (`frontend/src/components/Common/ErrorBoundary.tsx`, `frontend/src/main.tsx`, `frontend/src/__tests__/error_boundary.spec.tsx`)**:
   - `ErrorBoundary` global con estética Vulpiare y botones de recuperación (*Recargar aplicación* y *Reiniciar sesión*).
   - `4` pruebas unitarias añadidas (`68/68` tests de frontend pasando).
4. **Dependabot y Endurecimiento de CI (`.github/dependabot.yml`, `.github/workflows/ci.yml`)**:
   - Actualizaciones semanales agrupadas (root, backend, frontend y GitHub Actions) apuntando estrictamente a `develop`.
   - CI reforzado con `permissions: contents: read`, `concurrency` (cancela corridas obsoletas), validación de sintaxis del script Watchdog y subida automática de artefactos de Playwright ante fallos.
- **Próximos pasos**: Activar Branch Protection en `main` en GitHub exigiendo `Lint, Typecheck & Run Test Suite` y `E2E Browser Tests (Playwright)`, y validar en Preview antes de autorizar pase a `main`.

---

## 🛡️ Seguridad JWT + Suite E2E Playwright + Rendimiento k6 + Mejoras UX Mobile
**Fecha**: 5–6 de Diciembre 2026
**Hitos completados**:
1. **Seguridad y Autenticación JWT HS256 (`backend/src/utils/auth.ts`)**:
   - Firma y verificación RFC 7519 (`HS256`) con `crypto` nativo y `timingSafeEqual` (cero dependencias externas).
   - Eliminación del bypass por header plano `x-user-dni` y del *fail-open* en `requireSuperAdmin`.
   - Protección con `SUPER_ADMIN` JWT en `/api/admin/*`, `/api/expenses/*`, `/api/notifications/test-push` y escrituras de `/api/payments/*`.
   - Eliminación del campo `password` en respuestas de `/api/admin/teachers`, cabeceras OWASP (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS, sin `X-Powered-By`) y HTTP `500` real en manejador de errores.
   - Suite dedicada `backend/src/__tests__/security.spec.ts` (`13` pruebas: integridad JWT, `alg:none`, expiración, spoofing, escalación de privilegios, SQLi y headers) + auditoría `npm audit` en CI.
2. **Pruebas E2E en navegador real (`playwright.config.ts`, `e2e/vulpiare.e2e.spec.ts`)**:
   - `@playwright/test` en `devDependencies` raíz (`npm run test:e2e`) + job `e2e-tests` en `.github/workflows/ci.yml`.
   - `3/3` flujos críticos en viewport móvil `430×932`: familia turno `16:45 a 18` (sin recuperatorios, Retiro Confirmado, Copiar alias, filtro por mes/año, scroll-to-top), exclusión de `16:45 a 18` en modal de recuperatorios y login SuperAdmin con JWT + buscador `X`.
3. **Pruebas de Rendimiento con `k6` (`perf/k6/`)**:
   - Escenarios `load.js`, `spike.js`, `stress.js` y `soak.js` + workflow manual `.github/workflows/performance-k6.yml` (`workflow_dispatch`).
4. **Mejoras funcionales y UX mobile desplegadas (`af3fcca`..`c82122a`)**:
   - Bloqueo completo de recuperatorios para el turno `16:45 a 18` (origen y destino).
   - Alias `victoria.benetto.mp` con botón `Copiar` y título limpio `Cuota Mensual` en `PaymentsTab`.
   - Safe-area iPhone (Dynamic Island / iPhone 17 Pro Max), botón `X` en todos los buscadores, contención iOS de inputs `date`/`month`, filtro por mes/año (`Dic - 2026`, `Ene - 2027`) en `AttendanceTab` y scroll automático al tope al tocar pestañas.
- **Total de pruebas automatizadas pasando**: `117` (`52` backend + `62` frontend + `3` E2E Playwright).

---

## 🧾 Alerta de Meses Previos Adeudados en Portal Alumna (`PaymentsTab`)
**Fecha**: 4 de Diciembre 2026
**Detalle**:
- Se agregó un recuadro rojo (`role="alert"`) arriba de la tarjeta del período en curso en [PaymentsTab.tsx](file:///c:/Users/Cami/Documents/antigravity/friendly-curie/frontend/src/components/Parent/PaymentsTab.tsx) cuando la alumna posee cuotas impagas de meses anteriores.
- Muestra `"Adeuda mes:"` / `"Adeuda meses:"` con el listado cronológico de todos los meses previos impagos (y desglose individual si son más de 1) y el **Total adeudado hasta la fecha** (sumando únicamente meses previos vencidos con +10% de recargo o saldo restante parcial, manteniendo el mes actual separado abajo).
- Regla de inicio: evalúa desde **Noviembre 2026** (`PAYMENT_TRACKING_START_MONTH = '2026-11'`) o el mes de alta de la alumna (`student.createdAt`) si ingresó después, excluyendo planes `LIBERADO` y `CLASE_SUELTA`.
- Evita parpadeos falsos esperando a que `loadingPayments` finalice antes de mostrar deuda.

---

## 🔔 Web Push en Producción 100% Verificado (Android FCM + iOS Apple Push)
**Fecha**: 4 de Diciembre 2026
**Resolución de Causa Raíz**:
- El diagnóstico en vivo (`GET /api/notifications/status`) detectó que `VAPID_PRIVATE_KEY` en Vercel tenía 42 caracteres en lugar de 43 (`Vapid private key should be 32 bytes long when decoded`).
- Corregida la variable en Vercel + Redeploy: `vapidReady: true`, `error: null`.

### 📦 Mejoras Desplegadas en `main` y `develop` (`12c8c72`):
1. **Sanitización y Blindaje (`backend/src/utils/webPush.ts`)**:
   - Limpieza automática de espacios/comillas en env vars VAPID y auto-prefijo `mailto:` en `VAPID_SUBJECT`.
   - `getWebPushStatus()` para diagnóstico sin exponer secretos.
2. **Eliminación de N+1 en Cron (`backend/src/utils/paymentReminderCron.ts`)**:
   - Carga paralela en una sola ronda de consultas (`Promise.all`), reduciendo ejecución de ~18.5s a **1.1s**.
3. **Endpoints de Diagnóstico y Prueba (`backend/src/routes/notification.routes.ts`)**:
   - `GET /api/notifications/status` y `POST /api/notifications/test-push` (protegido para `SUPER_ADMIN`).
4. **Respaldo Programado en GitHub Actions (`.github/workflows/payment-reminders-cron.yml`)**:
   - Cron configurado los días **9, 10, 15, 20 y 25** a las **10:00 AM hora argentina** (`0 13 9,10,15,20,25 * *` UTC) contra `https://vulpiareasistencias.vercel.app/api/notifications/cron/send-payment-reminders`.
5. **Verificación Real en Dispositivos**:
   - Android (Chrome + Samsung Internet - Arabella Di Salvo): **201 Created** y confirmadas visualmente por el usuario.
   - iOS Safari (Paulina Camenforte y Florencia Martinez Aquino): **201 Created** en Apple Push (`web.push.apple.com`).
   - 38/38 tests de backend pasando.

---

## 🎨 Optimización Visual UI Mobile (Portal Alumna - HomeTab y PaymentsTab)
**Fecha**: 21 de Noviembre 2026
**Autorización**: Aprobado por el usuario explícitamente tras validar la propuesta visual ajustada.

### 📦 Resumen de Cambios Estéticos:
1. **Acceso a Pagos en Inicio (`HomeTab.tsx`)**:
   - Se eliminó el truncamiento con puntos suspensivos (`Estado de Cuenta y ...`).
   - El título ahora se muestra completo: **`Estado de Cuenta y Cuotas`** a ancho completo.
   - La pastilla de estado (`Vencida (+10% recargo)`) se mantiene en una sola línea continua (`whitespace-nowrap`) sin partirse en dos renglones.
2. **Tarjeta Período en Curso (`PaymentsTab.tsx`)**:
   - Jerarquía vertical ordenada solicitada:
     - **Arriba**: Etiqueta con el mes actual formateado (`Noviembre 2026 • Período en curso`).
     - **Abajo**: Pastilla completa de estado (`[ (!) Vencida (+10% recargo) ]`).
     - **Abajo**: Línea divisoria elegante (`border-b border-purple-100/80`).
     - **Cuerpo a ancho completo**: Título `Cuota Mensual Regular` en un solo renglón legible (ya no se quiebra en 3 líneas verticales), subtítulo de arancel y bloque de montos abonado/restante.
3. **Verificación**:
   - 47/47 tests de frontend pasando.
   - 35/35 tests de backend pasando.
   - Compilación de producción (`tsc && vite build`) completada con 0 errores.
   - Despliegue simultáneo a `develop` y `main`.

---

## 🔒 Seguridad & Remediación de Claves VAPID (GitGuardian Alert Resolution)
**Fecha**: 16 de Noviembre 2026
**Incidente**: Alerta automática de GitGuardian por clave privada VAPID expuesta en el commit `2300ed0` (`DEFAULT_VAPID_PRIVATE_KEY` en `webPush.ts`).

### 🛠️ Acciones de Remediación Ejecutadas:
1. **Erradicación de Claves Hardcodeadas en Código**:
   - Se removieron por completo `DEFAULT_VAPID_PUBLIC_KEY` y `DEFAULT_VAPID_PRIVATE_KEY` de `backend/src/utils/webPush.ts`.
   - `configureVapid()` y `getVapidPublicKey()` leen estrictamente de las variables de entorno (`process.env.VAPID_PUBLIC_KEY` y `process.env.VAPID_PRIVATE_KEY`).
   - Si no están configuradas, el servicio push se apaga silenciosamente sin arrojar errores 500 ni interrumpir el inicio de sesión o la API.
2. **Rotación Completa de Par de Claves VAPID**:
   - Clave comprometida revocada y reemplazada por un nuevo par criptográfico seguro generado con `web-push`.
   - Claves nuevas actualizadas en `backend/.env` (ignorado por git).
   - Se añadió plantilla limpia sin valores reales en `backend/.env.example`.
3. **Verificación y Sincronización de Ramas**:
   - 35/35 tests de backend pasando.
   - 47/47 tests de frontend pasando.
   - Commits aplicados y enviados a `origin/main` y `origin/develop` (`144fa0e`).

---

## 🚀 Despliegue Oficial a Producción: Web Push en Segundo Plano y Cron de Pagos (Rama `main` en Vercel)
**Fecha**: 12 de Noviembre 2026
**Autorización**: Aprobado por el usuario explícitamente tras completar las Fases 1, 2, 3 y 4 de Web Push y verificar la integridad de datos.

### 📦 Resumen de Cambios Desplegados a Producción:
1. **Web Push en Segundo Plano**:
   - Soporte completo para recibir alertas con la app cerrada y dispositivo bloqueado en Android, Windows, Mac y navegadores compatibles.
   - Generación y configuración de claves VAPID seguras y endpoints en `/api/notifications`.
   - Service Worker actualizado (`vulpiare-pwa-v5`) con listeners de eventos `push` y `notificationclick`.
   - Proyección garantizada en Android mediante `registration.showNotification(...)`.
2. **Despachador Automático Programado (Vercel Cron)**:
   - Cron diario programado a las 10:00 AM hora argentina (`0 13 * * *` UTC) en `vercel.json`.
   - Restringido estrictamente a los días estipulados: **9, 10, 15, 20 y 25** (día 11 descartado).
   - Detección precisa de saldo de cuotas impagas/pendientes por alumna (excluyendo becas/liberadas).
   - Protección de endpoint mediante `CRON_SECRET`.
3. **Integridad de Datos en Producción (Esquema `public`)**:
   - **82 alumnas** de producción 100% preservadas e intactas.
   - **54 pagos registrados** 100% preservados e intactos.
   - **1044 asistencias históricas** 100% preservadas e intactas.
   - Tabla `PushSubscription` creada y vinculada con RLS activado.

### 🧪 Verificación de Calidad Previa al Despliegue:
- **Backend Tests**: 35/35 tests pasando en `main`.
- **Frontend Tests**: 47/47 tests pasando en `main`.
- **Frontend Build**: Vite + TypeScript exitoso con 0 errores.
- **Git**: `develop` fusionado con éxito en `main` y subido a `origin/main` (commit `0d6e3ba`).

---

## 🚀 Despliegue Oficial a Producción (Rama `main` en Vercel)
**Fecha**: 9 de Noviembre 2026
**Autorización**: Aprobado por el usuario explícitamente tras completar el ciclo de desarrollo en `develop`.

### 📦 Resumen de Cambios Desplegados a Producción:
1. **Erradicación Total de Alertas y Confirmaciones Planas del Navegador**:
   - Reemplazo del 100% de `window.confirm()` y `alert()` por componentes nativos de la aplicación: `ConfirmModal` (tarjetas `rounded-3xl` con variantes púrpura y destructiva roja, spinner de proceso y notas explicativas) y `ToastNotification` (toasts no bloqueantes animados para confirmaciones y errores).
   - Aplicado en: Control de Pagos, Reportes de Ingresos, Gastos Fijos, Conceptos de Pago, Gestión de Alumnas, Gestión de Profesores, Control de Asistencias, Retiros e Historial.
2. **Clases Sueltas Repetibles**:
   - Compra múltiple de clases sueltas (ej: 5 clases = $50.000) con selector de cantidad sin límite, respetando el precio unitario del arancel.
3. **Plantilla Oficial de WhatsApp con Corazón Púrpura**:
   - Mensaje oficial de recibo y recordatorio encabezado con `💜 *VULPIARE Acrobacia Aérea*` y estructura formal.
4. **Ausencias No Acumulativas a partir de Noviembre 2026**:
   - Cómputo mensual de faltas a partir del 1 de noviembre (las faltas de meses anteriores ya no se arrastran para recuperar).
5. **Trazabilidad y Visibilidad Completa de Retiros**:
   - Visualización de retiros pasados en el portal de alumnas y padres con identificación precisa de quién retiró a la alumna (nombre, parentesco y DNI).
6. **Plan y Concepto "Liberado / Beca" ($0)**:
   - Registro con arancel de $0 que figura al día en el control de pagos sin generar deuda.
7. **Recuperatorios Flexibles en Días Alternos del Mismo Turno**:
   - Permite que una alumna con cronograma de días específicos (ej: lunes y miércoles) pueda recuperar en otro día del mismo turno (ej: viernes) o en otro turno compatible sin bloqueos.

### 🧪 Verificación de Calidad Previa al Despliegue:
- **Frontend**: 23/23 tests unitarios y de integración pasando.
- **Frontend Build**: 0 errores de tipos en compilación Vite/TypeScript.
- **Backend**: 27/27 tests de integración pasando contra Supabase.
- **Git**: `develop` fusionado con éxito en `main` y pusheado a `origin main`.

---

## 🔔 Hito: Sistema Completo de Web Push en Segundo Plano (Fases 1, 2, 3 y 4 - Rama `develop`)
**Fecha**: 12 de Noviembre 2026
**Decisión**: Aprobado por el usuario tras planificar el sistema para alertas con app cerrada / dispositivo bloqueado.

### 📦 Requerimientos e Infraestructura Implementada
1. **Librería y Seguridad VAPID (Fase 1)**:
   - Instalación de `web-push@3.6.7` (versión CommonJS estable compatible con Express y TypeScript).
   - Generación de claves VAPID criptográficas en `.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`).
   - Módulo utilitario `backend/src/utils/webPush.ts` con inicialización `webpush.setVapidDetails` y función `sendPushToStudent(studentId, payload)` con auto-limpieza de suscripciones expiradas (HTTP 410 / 404).
2. **Modelo y Base de Datos Supabase (Fase 2)**:
   - Nuevo modelo Prisma `PushSubscription` asociado a `Student` (relación 1:N con borrado en cascada).
   - Campos: `id`, `studentId`, `endpoint` (índice único), `p256dh`, `auth`, `userAgent`, `createdAt`, `updatedAt`.
   - DDL ejecutado de forma segura en esquemas `dev` y `public` de Supabase con RLS habilitado y sin alteración de datos existentes (83 alumnas intactas).
3. **Rutas y API (`/api/notifications`)**:
   - `GET /api/notifications/vapid-public-key`: expone la clave pública para que el navegador suscriba a la alumna.
   - `POST /api/notifications/subscribe`: valida y registra/actualiza (upsert) la suscripción del dispositivo de la alumna.
   - `POST /api/notifications/unsubscribe`: elimina la suscripción por endpoint.
4. **Service Worker y Flujo en Frontend PWA (Fase 3)**:
   - Actualización de Service Worker a `vulpiare-pwa-v5` en `frontend/public/sw.js`.
   - Listener de evento `'push'`: recibe payloads remotos en segundo plano, despierta el dispositivo y proyecta la notificación en la barra del sistema con vibración y tag.
   - Listener de evento `'notificationclick'`: enfoca la ventana existente de la app o abre la URL correspondiente al tocar la alerta.
   - Sincronización en `ParentPortal.tsx` y `paymentNotifications.ts`: suscripción automática mediante `subscribeStudentToPush(studentId)` al conceder permisos o al iniciar sesión si ya estaban otorgados.
   - Proyección garantizada en Android: fallback inteligente mediante `registration.showNotification(...)` que asegura que las notificaciones en primer plano también se visualicen en la bandeja del sistema operativo.
5. **Despachador Automático y Vercel Cron (Fase 4)**:
   - Módulo `backend/src/utils/paymentReminderCron.ts` con función `runPaymentRemindersCron`:
     - Zona horaria oficial: calcula fecha y hora de Argentina (`America/Argentina/Buenos_Aires`).
     - Cronograma estricto: se despacha únicamente los días **9, 10, 15, 20 y 25**. Cualquier otro día (ej: día 11) se rechaza limpiamente sin enviar avisos.
     - Cómputo inteligente de mora: consulta todas las alumnas activas, calcula su cuota esperada según arancel/plan (excluyendo liberadas/becas), deduce todos los pagos del mes en curso y despacha notificaciones Web Push únicamente a quienes adeuden saldo.
   - Endpoints `/api/notifications/cron/send-payment-reminders` (GET y POST) protegidos mediante token secreto `CRON_SECRET` (`Authorization: Bearer <CRON_SECRET>` o header `x-cron-secret`).
   - Configuración en `vercel.json`: `"schedule": "0 13 * * *"` (13:00 UTC = 10:00 AM hora argentina diaria).

### 🧪 Verificación de Calidad:
- **Backend Tests**: 35/35 tests pasando en Vitest (incluye suite ampliada `notifications.spec.ts` con pruebas de VAPID, suscripción, desuscripción, validación de días del cron y autenticación segura con token secreto).
- **Backend Typecheck**: 0 errores en `tsc --noEmit`.
- **Frontend Tests**: 47/47 tests pasando en Vitest.
- **Frontend Build**: Compilación exitosa con Vite y TypeScript (`tsc && vite build`).
- **Git**: Commits `c38135e`, `4a9274c` y `6d80727` en `develop`.

---

## 📜 Hito: Términos y Condiciones, Reglamento Interno y Política de Privacidad Vinculante (Rama `develop`)
**Fecha**: 10 de Noviembre 2026

### 🎯 Requerimientos Implementados
1. **Contenido Obligatorio del Reglamento (Punto Crítico del Seguro)**:
   - Cláusula destacada e intransigible: obligatoriedad estricta del seguro de accidentes personales / cobertura médica. Sin el seguro abonado, queda terminantemente prohibido realizar actividades acrobáticas o subirse a los elementos.
   - Salud y aptitud física: certificado médico obligatorio y declaración jurada de salud.
   - Seguridad en el retiro de menores: entrega exclusiva a personas autorizadas registradas en el sistema con DNI y parentesco verificado.
   - Aranceles y vencimientos: vencimiento de cuotas el día 10, recargo administrativo del 10% a partir del día 11, ausencias no acumulables y condiciones de recuperatorios.
   - Privacidad y cesión de imagen institucional.
2. **Modalidad de Aceptación Vinculante (Opción B)**:
   - Modal bloqueante al ingresar al Portal de Alumnas/Padres si no ha aceptado la versión vigente (`2026.11`).
   - Checkbox obligatorio y botón "Confirmar y Continuar".
   - Persistencia en base de datos (`termsAcceptedAt`, `termsVersion` en modelo `Student`), sincronización en sesión (`vulpiare_session_active`) y fallback en `localStorage`.
4. **Recordatorios Progresivos de Cuota Impaga (Días 15, 20 y 25)**:
   - Si la alumna no ha abonado la cuota, a partir del vencimiento del día 10 el sistema emite notificaciones web en los días 15, 20 y 25 del mes con aviso de mora (+10% recargo) y solicitud de regularización antes del cierre de período.

3. **Apartado de Consulta Abierta Permanente**:
   - Acceso desde el Header del portal ("Reglamento"), tarjeta en Inicio ("Normativa Oficial") y pie de página en todas las pestañas ("Términos y Condiciones • Reglamento Interno • Política de Privacidad").
   - Navegación responsive mediante pestañas estilizadas acordes a la identidad visual de VULPIARE.

### 🧪 Verificación de Calidad:
- **Frontend**: 42/42 tests pasando con Vitest (incluye suite completa `terms_and_conditions.spec.tsx`).
- **Frontend Build**: 0 errores en compilación con Vite + TypeScript (`tsc && vite build`).
- **Backend**: 28/28 tests pasando contra Supabase (incluye test específico de aceptación de términos en `students.spec.ts`).
- **Base de Datos**: Esquema sincronizado con Supabase (`prisma db push`).

---

## 🎯 Hito: Trazabilidad Completa de Plan, Cuota y Cronograma en Portal de Alumnas (Rama `develop`)
**Fecha**: 10 de Noviembre 2026

### 🛠️ Problema Detectado
- En el panel de Administración una alumna con plan "Pase Libre" (ej: Luisana Córdoba) figuraba correctamente con cuota de $60.000 y todos sus turnos asignados.
- Sin embargo, al iniciar sesión desde el lado de la alumna, figuraba con cuota de $37.000, "2 veces por semana" y sin detallar los días asignados.
- **Causa Raíz**: El endpoint `/api/auth/login` omitía enviar los campos `plan`, `monthlyFee` y `schedule` al portal de alumnas, provocando un fallback al arancel base por defecto ($37.000) y al turno de texto plano legacy.

### 📦 Correcciones Aplicadas
1. **Sincronización en Login (`backend/src/routes/auth.routes.ts`)**:
   - Inclusión obligatoria de `plan`, `monthlyFee`, `schedule` y `phone` en el objeto `student` retornado al iniciar sesión como alumna/padre.
2. **Auto-actualización de Perfil (`frontend/src/services/api.ts` & `ParentPortal.tsx`)**:
   - Creación de `getStudentById(id)` y actualización proactiva en `ParentPortal` para refrescar automáticamente sesiones existentes en caché.
3. **Presentación de Plan y Cronograma en Tarjeta de Inicio (`HomeTab.tsx`)**:
   - Badge distintivo: si el plan es `PASE_LIBRE`, exhibe **"Pase Libre (Todos los turnos)"**.
   - Desglose de "Días y horarios asignados": lista ordenada de los días y turnos asignados a la alumna.
   - Cálculo dinámico de clases del mes: 20 clases para Pase Libre (5 días x 4 semanas) o la cantidad exacta según cronograma.
4. **Respeto Estricto de Cuota en Pagos (`ParentPortal.tsx` & `PaymentsTab.tsx`)**:
   - El estado de cuenta y cuotas esperadas computa `currentStudent.monthlyFee` ($60.000), erradicando el arancel genérico de $37.000.

### 🧪 Verificación de Calidad:
- **Frontend**: 36/36 tests pasando.
- **Frontend Build**: Vite + TypeScript exitoso en 0 errores.
- **Backend**: 27/27 tests pasando contra Supabase.
- **Git**: Commit `f99de29` desplegado en `origin develop`.

---

## ⚡ Hito: Cobro Rápido en 1 Clic, Pastilla "Pagado" Verde, Recargo desde Día 11 y Recordatorios Persistentes (Rama `develop`)
**Fecha**: 9 de Noviembre 2026

### 🎯 Objetivos Implementados
1. **Cobro Rápido en 1 Clic sin Salir de la Vista (`PaymentControlView.tsx`)**:
   - Reemplazo del confuso botón `[ ✓ Pagado ]` por **`[ ⚡ Cobro Rápido ]`**.
   - Al tocarlo, no saca a la administradora de la pantalla ni la redirige al formulario general: despliega un `ConfirmModal` directo con el importe de la cuota del mes precargado ($37.000 / cuota mensual personalizada) y medio por defecto ("Transferencia").
   - Con un solo toque en **"Sí, registrar cobro"**, se guarda el cobro en la base de datos y la tarjeta pasa instantáneamente a **`Pagado` en verde** en menos de un segundo, permitiendo continuar con la siguiente alumna sin demoras.
   - Botón de ajustes `[ ⚙️ ]` al lado para quienes abonaron en efectivo, desean editar el importe o adjuntar foto del comprobante sin salir de la vista.
   - Botón `[ ⚡ Saldar ]` para pagos parciales con saldo pendiente.
2. **Pastilla "Pagado" en Verde y Borde Emerald**:
   - Cuando una alumna abona su cuota, la pastilla cambia a **`Pagado` en verde esmeralda** (`bg-emerald-100 text-emerald-800 border-emerald-200` con `CheckCircle`).
3. **Recargo del 10% Estricto desde el Día 11**:
   - Hasta las 23:59 del día 10 del mes en curso se abona estrictamente el precio base. El 10% de recargo se aplica automáticamente a partir de las 00:00 del día 11 (`currentDay > 10`).
4. **Notificaciones y Recordatorios de Vencimiento de Cuota (Días 9 y 10)**:
   - Días 9: "Vence mañana (10)".
   - Días 10: "Vence hoy (10)".
   - Utilidad de Web Notifications nativas y modal obligatorio en el portal de alumnas para activar permisos en el celular al iniciar sesión.
   - Persistencia constante del aviso de cuota en el portal de alumnas excluyendo conceptos que no sean cuotas (como Inscripción).
5. **Cómputo Inmediato de Clases Sueltas como "Pagado"**:
   - Alumnas registradas con plan "Clase suelta" o que abonen una o más clases sueltas en el mes ahora figuran automáticamente como **`Pagado` en verde** (resuelto el caso de Pia Silva donde compras de clases sueltas quedaban erróneamente en "Vence el 10").
6. **Cierre Automático Inmediato del Modal de Cobro Rápido**:
   - Al presionar **"Sí, registrar cobro"**, el modal se cierra instantáneamente (`setConfirmModal(null)`), liberando la pantalla, refrescando la lista y emitiendo el toast de éxito.

### 🧪 Verificación de Calidad:
- **Frontend**: 30/30 tests pasando con Vitest (incluye test específico de clases sueltas y cierre de modal).
- **Frontend Build**: Compilación exitosa en 0 errores con `tsc && vite build`.
- **Git**: Commits `adafabe` y `066a40e` subidos a `origin develop`. Pendiente de validación antes del pase a producción.

---

## 💜 Hito: Clases Sueltas Múltiples, Mensajes Oficiales, Ausencias No Acumulativas desde Noviembre, Retiros Históricos y Plan Liberado (Rama `develop`)
**Fecha**: 9 de Noviembre 2026

### 🎯 Objetivos Implementados
1. **Clases Sueltas Repetibles con Selector de Cantidad**:
   - Selector dinámico de cantidad en `RegisterPaymentView.tsx` (ej: comprar 5 clases sueltas = $50.000 total a $10.000 cada una).
   - No bloquea ni consume cuotas mensuales ordinarias (`isNonCuotaConcept`).
2. **Plantilla Oficial de Recibo por WhatsApp con Corazón Púrpura**:
   - Unificación de los mensajes de recibo y recordatorio con el encabezado oficial: `💜 *VULPIARE Acrobacia Aérea*\n*RECIBO DE PAGO OFICIAL*...`.
3. **Ausencias No Acumulativas a partir de Noviembre 2026**:
   - En backend (`/makeup-request`) y en frontend (`HomeTab`, `ParentPortal`, `AttendanceTab`), las faltas y recuperatorios se computan estrictamente por mes calendario a partir del 1 de noviembre de 2026 (`date >= '2026-11-01'`). Faltas de septiembre u octubre ya no se acumulan.
4. **Trazabilidad y Visibilidad de Retiros en Portal Alumno/Padre**:
   - Inclusión de la relación `pickups: { include: { authorizedPerson: true, recordedBy: true } }` en el endpoint `GET /api/attendance/student/:studentId`.
   - Se visualizan todos los retiros históricos en el perfil de la alumna y de los padres.
5. **Identificación Explícita de Quién Retira a la Alumna**:
   - Se muestra nombre completo, parentesco y DNI del adulto que retira tanto en el portal de la alumna como en la lista de asistencia docente (`AttendanceView.tsx` y `PickupsView.tsx`).
6. **Pop-ups y Modales con Estilo Propio Vulpiare**:
   - Creación de `ConfirmModal.tsx` y `ToastNotification.tsx` reutilizables para reemplazar diálogos nativos del navegador (`window.confirm`, `window.alert`).
7. **Opción "Liberado / Beca" con Costo $0**:
   - Agregada como Plan de Alumna (`LIBERADO`, arancel $0) y como Concepto de Pago (`Liberado / Beca`, importe $0). En Control de Pagos figura al día sin generar deuda.
8. **Recuperatorios en Días No Habituales (ej. Viernes para Alumnas de 2 Días)**:
   - Uso de `studentAttendsShift` en backend y en `MakeupClassModal.tsx` para verificar el día específico en vez de excluir el turno completo. Permite a alumnas con cronograma de 2 días agendar su clase recuperatoria el viernes en el turno de 3 días.

### 🧪 Verificación de Calidad:
- **Frontend**: 23/23 tests pasando.
- **Frontend Build**: TypeScript + Vite exitoso en 0 errores.
- **Backend**: 27/27 tests pasando en Supabase.
- **Aislamiento**: Todo implementado exclusivamente en la rama `develop`. Sin despliegue a producción hasta recibir autorización explícita.

---

## 🎨 Hito: Unificación Estética Minimalista - Reemplazo de Degradés por Color Liso de Marca (Rama `develop`)
**Fecha**: 3 de Noviembre 2026

### 🎯 Objetivos Implementados
1. **Reemplazo de Degradés por Color Liso Propio de la Marca (Violeta Vulpiare `bg-purple-900` / `bg-purple-700`)**:
   - Se eliminaron los degradés multicolores dispersos (violeta a rosa, ámbar a naranja, ámbar a índigo, azul a índigo) en todas las plantillas y tarjetas principales de la aplicación:
     - **Tomar Asistencia** (`AttendanceView.tsx`): Encabezado superior unificado en `bg-purple-900 border border-purple-800/80`, y banner de recuperatorio en tono suave `bg-purple-50 border border-purple-200`.
     - **Control de Retiros** (`PickupsView.tsx`): Encabezado principal y botones de acción en `bg-purple-900` y `bg-purple-700`.
     - **Control de Pagos** (`PaymentControlView.tsx`): Banner Hero financiero unificado en elegante `bg-purple-900`, removiendo efectos de manchas/blur distractores; botones de acción en `bg-purple-700 hover:bg-purple-800`.
     - **Registrar Pago** (`RegisterPaymentView.tsx`): Cabecera en `bg-purple-900` y botón de confirmación en sólido `bg-purple-700`.
     - **Reportes de Ingresos y Analítica** (`RevenueReportsView.tsx`): Header analítico en `bg-purple-900`, barras del gráfico en `bg-purple-700` y `bg-purple-600`, y tarjeta de exportación contable en `bg-purple-50/70 border border-purple-100`.
     - **Gestión de Alumnas** (`StudentManagement.tsx`): Se reemplazó el degradé anaranjado/ámbar por `bg-purple-900` y detalles de planes en púrpura suave corporativo.
     - **Gestión de Conceptos de Pago (ABM)** (`PaymentConceptsManagement.tsx`): Header y botones convertidos al púrpura de Vulpiare.
     - **Gastos Fijos e Inversiones** (`FixedExpensesView.tsx`): Header unificado a `bg-purple-900`.
     - **Gestión de Profesores** (`AdminManagement.tsx`): Header en `bg-purple-900`.
     - **Historial** (`HistoryView.tsx`): Header unificado a `bg-purple-900`.
     - **Barra de Navegación** (`Navbar.tsx`): Pestaña de Control de Pagos armonizada con el resto de la botonera en `bg-purple-600`.
     - **Portal de Alumnas / Padres** (`HomeTab.tsx`, `AttendanceTab.tsx`, `PaymentsTab.tsx`, `MakeupClassModal.tsx`): Botones de recuperación, avatares y secciones de recuperatorios convertidos a tonos púrpuras limpios y sólidos.
     - **Pantalla de Inicio de Sesión** (`LoginView.tsx`): Fondo neutro suave (`#f8f5fc`), halo del logo corporativo y botones de acceso en `bg-purple-700 hover:bg-purple-800`.

2. **Beneficios de Diseño**:
   - Mayor sobriedad, elegancia y estética minimalista de estudio de danza y acrobacia aérea.
   - Consistencia visual del 100% en todas las pantallas tanto para administradores/docentes como para alumnas/padres.
   - Eliminación de ruido visual generado por degradés y blobs multicolores.

3. **Verificación de Calidad**:
   - 23/23 tests de frontend pasando.
   - 27/27 tests de backend pasando.
   - Compilación con TypeScript y Vite build exitosa en 0 errores.

---

## 🚀 Hito: Modal Personalizado de Cancelación y Vista Completa de Recuperatorios en Asistencias (Rama `develop`)
**Fecha**: 3 de Noviembre 2026

### 🎯 Objetivos Implementados
1. **Diseño Propio para Alertas y Confirmaciones (CancelMakeupModal & ToastNotification)**:
   - Se eliminaron las alertas nativas y diálogos del navegador (`window.confirm()` y `window.alert()`).
   - Se diseñó el componente `CancelMakeupModal.tsx` con la estética Vulpiare:
     - Card con bordes redondeados (`rounded-3xl`), sombra profunda y backdrop blur suave.
     - Icono destacado de advertencia suave (`AlertTriangle` en tono rose).
     - Detalle contextual de la fecha y turno agendado a cancelar.
     - Mensaje explicativo: *"Al cancelar, tu cupo volverá a quedar disponible inmediatamente para que puedas elegir otra fecha u horario en su lugar"*.
     - Botón principal de acción: *"Sí, cancelar clase"* con feedback de carga/spinner mientras procesa.
     - Botón secundario: *"Volver / Mantener clase"*.
   - Notificación in-app elegante flotante (`ToastNotification`) para informar el éxito o error de la operación sin interrumpir el flujo del usuario.

2. **Visualización de TODAS las Clases de Recuperación en la Pestaña de Asistencias (`AttendanceTab.tsx`)**:
   - Sección dedicada y destacada: **"Clases de Recuperación Agendadas"** (`allMakeupRecords`) ubicada arriba del historial general.
   - Detalle de cada clase de recuperación con badge dinámico:
     - `🟡 Pendiente de asistencia`
     - `🟢 Asistida / Completada`
     - `🔴 No asistió`
   - Para las clases en estado pendiente, se incluye el botón directo **"Cancelar / Cambiar Fecha"** que dispara el nuevo modal personalizado.

3. **Inhabilitación y Estado Gris del Botón de Recuperar Clase**:
   - En `AttendanceTab.tsx` y `HomeTab.tsx`, el botón de recuperación evalúa la disponibilidad real:
     - Si `toRecoverClasses === 0`: el botón se muestra en gris e inhabilitado (`disabled`, `cursor-not-allowed`, `bg-slate-100 text-slate-400`), con el texto **"Sin clases a recuperar (0)"**.
     - Si la alumna ya tiene un recuperatorio agendado pendiente (`hasPendingMakeup === true`): el botón se inhabilita con el texto **"Recuperatorio ya agendado"**.
     - Si tiene clases disponibles (`toRecoverClasses > 0 && !hasPendingMakeup`): el botón se activa con el gradiente violeta/fucsia característico permitiendo abrir el modal de reserva.

4. **Blindaje de Tests y Calidad**:
   - 23 tests de frontend pasando con `vitest`.
   - 27 tests de backend pasando con `vitest`.
   - Build de producción con TypeScript (`tsc && vite build`) compilado con 0 errores.
   - Sincronización en tiempo real con `localStorage` (`vulpiare_session_active`) y refetch directo a la API de asistencias.

---

## 🚀 Hito: Mejoras en Recuperatorios, Trazabilidad de Pagos y Filtro Único de Inscripción (Rama develop)
**Fecha**: 3 de Noviembre 2026

### 🎯 Objetivos Implementados
1. **Unificación de Filtros (Seguro + Inscripción = Inscripción)**:
   - Eliminado el chip duplicado de "Seguro" en `PaymentControlView.tsx`.
   - El filtro **"Inscripción"** unifica conceptos de matrícula, inscripción y seguro bajo una misma categoría, con conteo exacto de alumnas que abonaron.
2. **Trazabilidad Total de Pagos en Control de Pagos**:
   - Corrección en `computedList` para incluir siempre el historial completo `allPayments` en cada alumna (incluso cuando la cuota mensual figure pendiente o vencida).
   - Visualización explícita en tarjetas y filas de pagos de Inscripción/Seguro con monto, medio de pago (💵 Efectivo / 💳 Transferencia), fecha y acceso directo al comprobante.
3. **Límite Estricto de 1 Recuperatorio y Prevención de Duplicados**:
   - En backend (`POST /api/attendance/makeup-request`) y frontend (`MakeupClassModal.tsx` / `HomeTab.tsx`):
     - Prohibido agendar más recuperatorios que la cantidad real de ausencias que tiene la alumna.
     - Prohibido agendar un segundo recuperatorio si ya tiene uno en estado pendiente.
4. **Cancelación y Desanotación de Clases de Recuperación**:
   - Endpoint `DELETE /api/attendance/makeup-request/:id` para dar de baja clases de recuperación agendadas por error.
   - Botón directo **"Cancelar / Cambiar Fecha"** en `HomeTab.tsx` y `AttendanceTab.tsx` con confirmación y sincronización inmediata sin recarga de página.
5. **Estado Visual de Recuperatorios (Nunca como Ausente)**:
   - Las clases de recuperación solicitadas se registran y muestran con estado `PENDING` bajo la etiqueta **"Recuperatorio Agendado (Pendiente)"**.
   - En la vista de asistencia docente (`AttendanceView.tsx`), se resalta con el badge **"🟡 Recuperatorio Pendiente (Marcá si asistió o faltó)"** para que la profesora marque fácilmente "Presente" o "Ausente" según corresponda.

---

## 🛡️ Hito Crítico: Aislamiento Total de Entornos (Dev vs Producción) & Cortafuegos de Seguridad
**Fecha**: 3 de Noviembre 2026

### 🚨 Diagnóstico de Causa Raíz
- **Problema previo:** develop y main compartían la misma cadena de conexión a Supabase (schema=public). Modificaciones, pruebas o ejecuciones de tests automáticos en local o develop impactaban de forma directa sobre la base de datos de producción utilizada por el cliente.
- **Verificación de Datos:** Se realizó auditoría directa y de solo lectura sobre Supabase confirmando que las **82 alumnas** y **808 registros de asistencia** están 100% seguros e intactos.

### 🔒 Medidas de Seguridad Implementadas
1. **Esquema Aislado dev en Supabase:**
   - Se creó y sincronizó el esquema PostgreSQL dev en Supabase.
   - Se clonaron de forma segura las 82 alumnas, 73 tutores, 808 asistencias, pagos y administradores como **espejo exacto** para pruebas.
   - El entorno local (backend/.env) quedó configurado permanentemente con schema=dev.
2. **Cortafuegos Inquebrantable de Tests (setup.ts & vitest.config.mts):**
   - Se implementó un cortafuegos en backend/src/__tests__/setup.ts que intercepta cada ejecución de pruebas.
   - Si DATABASE_URL o DIRECT_URL intenta conectarse a schema=public o a producción sin schema=dev, **la ejecución se aborta de inmediato con error fatal antes de ejecutar una sola consulta**.
   - Verificado con test real: 27/27 tests de backend pasan en dev y abortan de inmediato si se intenta apuntar a public.
3. **Flujo Estricto de Pase a Producción (Regla Obligatoria):**
   - **Regla 1:** Todo desarrollo, prueba y commit se realiza exclusivamente en la rama develop.
   - **Regla 2:** El deploy en Vercel Preview para develop se conecta al esquema dev.
   - **Regla 3:** El cliente valida en Preview sobre datos espejo.
   - **Regla 4:** **PROHIBIDO** hacer merge o push a main sin la confirmación explícita y por escrito del usuario (Aprobado para producción).

---

## 📅 Hito: Módulo de Control de Pagos, Registro de Pago Detallado y ABM Pagos (Rama `develop`)
**Fecha**: Noviembre 2026

### 🎯 Objetivos Implementados
1. **Simplificación de la Navbar & Selector de Gestiones**:
   - Pestaña unificada **"Gestiones"** en Navbar Desktop y Mobile.
   - Selector emergente modal con 3 opciones para Super Admin:
     1. *"Gestión de Alumnas"*
     2. *"Gestión de Profesores"*
     3. *"Gestión de Conceptos de Pago (ABM Pagos)"* (Aranceles, cuotas, matrículas y clases sueltas).
   - Acceso directo a la pestaña **"Control de Pagos"** (`payments`).

2. **Módulo de Control de Pagos (`PaymentControlView.tsx`)**:
   - Botón blanco superior **"+ Registrar Nuevo Pago"** que transiciona a `RegisterPaymentView`.
   - Exclusión de alumnas inactivas (solo `ACTIVE`).
   - Estados de cuota: "Al día", "Pendientes" (hasta el 10 del mes), "Vencidas" (con 10% de recargo automático).
   - Soporte para visualización de "Pago Parcial" con deuda restante.
   - Resumen mensual y mini modal de recaudación.

3. **Nueva Pantalla de Registro de Pago (`RegisterPaymentView.tsx` - `registrar_pago.html`)**:
   - **Buscador interactivo con lupa y autocompletado**: Permite escribir nombre, apellido o DNI para seleccionar la alumna activa de forma ágil.
   - **Conceptos de Pago dinámicos**: Se nutren del ABM de Conceptos de Pago (Cuota Mensual, Matrícula Anual, Clase Suelta, Pase Libre). Al seleccionarlos, autocompletan el monto esperado.
   - **Monto con botón de lápiz**: Permite editar el monto efectivamente cobrado. Si el monto recibido es menor al del concepto, se computa de forma automática como **"Pago Parcial"** y calcula la deuda restante.
   - **Medios de Pago estrictos**: Únicamente **Transferencia** (con Nro. de operación y subida de imagen de comprobante) o **Efectivo**.
   - **Recibo automático por WhatsApp**: Switch toggle que al confirmar genera y abre `https://wa.me/...` con el recibo oficial formateado y datos de la alumna y tutor.
   - **Sincronización inmediata**: Al confirmar, guarda en la base de datos y retorna a `Control de Pagos` con los cálculos y listas actualizados.

4. **ABM de Conceptos de Pago (`PaymentConceptsManagement.tsx`)**:
   - Vista para crear, listar, editar y eliminar conceptos de pago y sus importes esperados.

5. **Teléfono de Contacto en Alumnas (Opcional - WhatsApp para Pagos y Avisos)**:
   - Campo `phone` opcional (`String?`) sincronizado en PostgreSQL Supabase y Prisma (`db push` no destructivo).
   - Verificado con 80 alumnas intactas en base de datos.
   - Formulario de alta/edición de `StudentManagement.tsx` con campo opcional.
   - `PaymentControlView.tsx` y `RegisterPaymentView.tsx` toman prioritariamente el teléfono directo de la alumna o recurren al tutor autorizado.

6. **Backend, Prisma y Resiliencia**:
   - Modelos `PaymentRecord` y `PaymentConcept` en `schema.prisma`.
   - Rutas API en `/api/payments` y `/api/payments/concepts`.
   - Soporte para fallback local ante latencia de red en base de datos.

7. **Acumulación de Pagos Múltiples por Mes (Cuotas Saldadas con Pagos Parciales)**:
   - Removida restricción única rígida `[studentId, month]` y reemplazada por índice en `schema.prisma` y Supabase.
   - Soporte para múltiples pagos por alumna en el mismo mes (ej. $20.000 por transferencia + $2.000 en efectivo).
   - `PaymentControlView.tsx` y `RegisterPaymentView.tsx` acumulan todos los pagos del mes: cuando la suma alcanza o supera el valor del concepto, la cuota pasa automáticamente a estado "Al día" (saldada con deuda $0).
   - Cada pago conserva su propio método de pago, comprobante y fecha, garantizando métricas precisas de recaudación en Efectivo vs Transferencia.

8. **Acreditación Automática de Excedentes al Mes Siguiente**:
   - Cuando se ingresa un monto superior a la cuota o deuda pendiente del mes actual, el backend y el frontend distribuyen automáticamente el pago:
     - El mes actual se salda al 100% (deuda restante $0, estado "Al día").
     - El monto sobrante (excedente) se guarda y acredita de forma automática para el mes que le sigue (`getNextMonth(currentMonth)`) como saldo a favor / pago correspondiente a ese mes.
   - En la interfaz de `RegisterPaymentView.tsx`:
     - Badge dinámico "Pago con Excedente".
     - Alerta explicativa detallando cuánto cubre el mes corriente y qué monto se acredita para el próximo mes.
     - Recibo de WhatsApp formateado automáticamente especificando que el mes actual quedó saldado y el excedente acreditado para el mes siguiente.

9. **Trazabilidad Completa, Modificación, Anulación a $0 y Eliminación en Cascada de Excedentes**:
   - Vinculación explícita e indestructible entre pagos principales y sus créditos sobrantes mediante `[ORIGIN:<primary_id>]` y `operationNumber: SURPLUS:<primary_id>`.
   - **Eliminación en Cascada (`DELETE /api/payments/:id`)**: Si se anula o elimina un pago que generó excedente en el mes posterior, el excedente hijo se elimina automáticamente, volviendo ambos meses a $0 / impagos.
   - **Edición Quirúrgica (`PUT /api/payments/:id`)**:
     - Si se modifica el monto a un valor menor que la cuota (ej. $15.000): el mes actual queda como pago parcial y el excedente del mes siguiente se borra de inmediato (vuelve a 0).
     - Si se edita a $0: se anula el pago por completo y se elimina cualquier excedente.
     - Si se edita con otro excedente: se recalcula y ajusta el monto acreditado en el mes siguiente.
   - **Anulación Masiva de Cuota (`DELETE /api/payments/reset-month`)**: Botón rojo directo en el modal de `PaymentControlView.tsx` ("Anular todos los pagos de este mes (Volver a $0 / Impago)") para corregir errores humanos de selección de alumna en un solo clic.

10. **Portal Alumna: Estado de Clase, Cuotas, Trazabilidad e Historial Desplegable (`ParentPortal.tsx`)**:
    - Diseño adaptado a la estética y especificación de `portal_alumna_pagos_y_asistencias.html` / `portal_alumna_estado_de_pagos_y_asistencia.html`.
    - **Header y Perfil de Alumna**: Logo oficial de la app `/vulpiare_logo.png`, Turno oficial asignado, Nombre completo, DNI, avatar circular con gradiente e iniciales, fecha actual formateada en español y botón "Salir".
    - **Estado de la clase de hoy o más reciente**:
      - Si existe asistencia hoy: estado "¡PRESENTE en clase!" o "AUSENTE", hora de registro, horario del turno, docente a cargo, y detalle de retiro (persona autorizada o "Presente y listo - No requiere persona a cargo para retiro").
      - Si no existe hoy: muestra automáticamente la última clase registrada correspondiente a su turno (ayer o fecha anterior más reciente) con aviso de que la clase de hoy aún no ha sido registrada.
    - **Estado de Cuenta y Cuotas**:
      - Trazabilidad en tiempo real conectada a los pagos registrados.
      - Período en curso, concepto, valor regular ($22.000 o según arancel activo).
      - Estados dinámicos: "Cuota al día" (verde con fecha y medio de pago), "Pago Parcial" (monto abonado y restante a saldar), "Pendiente" (primeros 10 días) o "Vencida (+10% recargo)" (pasados los 10 días).
      - Banner de saldo a favor si el pago generó excedente acreditado al mes siguiente.
      - Botón "Ver Recibo Oficial" con modal emergente para previsualizar comprobantes cargados.
      - Tarjeta informativa de próximo vencimiento (1 al 10 del mes siguiente) con aclaración: *"Para informar pagos o consultas sobre facturación, comunicate con la profesora Victoria."*
    - **Historial de Cuotas (Agrupado por Mes)**:
      - Incluye todos los meses registrados (tanto el mes corriente abonado como meses anteriores y futuros con saldo a favor por excedente).
      - Muestra el mes que generó el excedente (Noviembre con cuota al día) y el mes beneficiario (Diciembre con saldo a favor).
      - Muestra las 2 cuotas más recientes en la vista principal con botón "Ver más" que despliega la pantalla completa con retorno.
    - **Historial de Asistencias**: Muestra las últimas 2 asistencias por defecto, con botón "Ver más" que despliega la pantalla completa de asistencias históricas y flechita de retorno.
    - **Exclusión Estricta**: Se omitió por completo el botón de WhatsApp y la tarjeta de secretaría / atención a familias según requerimiento.

---

## 11. Módulo Financiero del Super Admin: Reportes de Ingresos, Balance Neto, Analítica PostHog y Gastos Fijos con Réplica
- **Fecha**: Noviembre 2026.
- **Objetivo**: Integrar dentro del modal unificado de **Gestiones** dos nuevas herramientas financieras para el Super Admin:
  1. **Reportes de Ingresos y Balance**: Basado en `reportes_e_ingresos.html`, conectando pagos de alumnas y egresos operativos para calcular el balance neto real en tiempo real.
  2. **Control de Gastos Fijos**: Registro de egresos operativos (alquiler de gimnasio, servicios, seguros, mantenimiento) con adjuntos (imagen o PDF) y replicación mensual (individual y por lote recurrente).
  3. **Analítica y Telemetría PostHog**: Servicio desacoplado `frontend/src/services/analytics.ts` para capturar eventos de visualización de reportes, registro de gastos, réplicas y descargas de balances.

- **Detalles de Implementación**:
  - **Prisma & Base de Datos**:
    - Modelo `FixedExpense` creado en `backend/prisma/schema.prisma` y sincronizado en Supabase con `prisma db push` preservando la integridad absoluta de las 80 alumnas.
    - Soporte de campos: `title`, `amount`, `date` (YYYY-MM-DD), `month` (YYYY-MM), `category`, `receiptUrl` (Base64 imagen o PDF), `notes`, `isRecurring`, `recordedByAdminId`.
  - **Backend API (`backend/src/routes/expense.routes.ts`)**:
    - `GET /api/expenses?month=...`: Lista de gastos con soporte para persistencia local de contingencia (`data_expenses.json`).
    - `POST /api/expenses`: Creación de gastos fijos.
    - `PUT /api/expenses/:id`: Edición y actualización.
    - `DELETE /api/expenses/:id`: Eliminación de gastos.
    - `POST /api/expenses/:id/replicate`: Réplica individual de un gasto al mes siguiente u otro especificado.
    - `POST /api/expenses/replicate-month`: Réplica masiva de todos los gastos marcados como recurrentes de un mes de origen a un mes de destino.
  - **Frontend Components**:
    - `RevenueReportsView.tsx`:
      - Header banner con degradado Vulpiare y conmutador Mensual / Anual.
      - **Selector de Período Adaptativo**:
        - En vista **Mensual**: selector y flechas mes a mes (ej. "Noviembre 2026").
        - En vista **Anual**: selector y flechas año a año (ej. "Año 2026", "Año 2025") con comparativa vs año anterior.
        - **Eliminación del botón redundante de Gastos Fijos** dentro del período seleccionado (la gestión se realiza exclusivamente desde su propia pestaña en Gestiones).
      - 6 KPIs financieros en tiempo real: Ingresos Totales (con % vs mes o año anterior), Gastos Fijos, Balance Neto (`Total Ingresos - Total Gastos`), Cobros Hechos (% efectividad sobre alumnas activas), En Mora / Pendiente, Ticket Promedio.
      - **Gráfico de Evolución de Ingresos Avanzado**:
        - En vista **Mensual**: soporte de conmutador **6 Meses / 12 Meses**, y controles de navegación hacia meses anteriores y posteriores, con botón para volver al período actual.
        - En vista **Anual**: evolución de ingresos anuales históricos por año calendario (ej. 2022 a 2026) con controles de navegación para explorar bloques de años anteriores o siguientes.
        - Barras interactivas con tooltip exacto y selección al clic para cambiar el período en foco.
      - Desglose por Medio de Pago (Transferencia Bancaria vs Efectivo en Caja) con barras porcentuales.
      - Desglose por Concepto (Cuotas Mensuales, Matrículas Anuales, Clases Sueltas).
      - Acciones de exportación: Descarga CSV oficial para Excel (con nombre dinámico mensual o anual) y generación de PDF para impresión contable.
    - `FixedExpensesView.tsx`:
      - Tarjetas de resumen: Total Egresos, Cantidad de Conceptos y Gastos Recurrentes.
      - Selector de mes con flechitas y selector directo.
      - Modal de creación y edición con validación de montos, selección de fecha automática/manual, categoría y carga de comprobante con visor integrado (imágenes y PDFs).
      - **Flujo de Réplica Flexible y Granular**:
        - Botón superior **"Replicar Gastos"**: abre modal de selección granular donde el usuario elige a qué mes replicar y marca exactamente qué gastos desea replicar mediante checkboxes individuales.
        - Acciones rápidas: "Todos" (para replicar todo el mes en un clic), "Solo recurrentes" o "Ninguno".
        - **Ajuste de montos en vivo**: cada fila seleccionada permite editar el monto si para el nuevo período hubo variaciones (ej. aumento de alquiler o servicios).
        - Botón de réplica individual en cada fila de gasto con selector de mes de destino y campo de monto ajustable.
    - **Navbar y Menú Gestiones**:
      - Modal "¿Qué deseas gestionar hoy?" ampliado a 5 opciones con sus respectivos iconos y estilos: Gestión de Alumnas, Gestión de Profesores, Gestión de Aranceles (ABM Pagos), Reportes de Ingresos y Balance, y Gastos Fijos del Estudio.

---

## 🧪 Verificación y Estado
- **Vite & TypeScript Frontend**: Compilación 100% exitosa (`tsc && vite build`).
- **Backend TypeScript**: Validación estricta sin errores (`tsc --noEmit`).
- **Tests Vitest Backend**: 8/8 tests unitarios de trazabilidad, excedentes, modificación y anulación a 0 aprobados en `backend/src/__tests__/payments.spec.ts`.
- **Tests Vitest Frontend**: 17/17 tests de integración aprobados en `frontend/src/__tests__/` (incluyendo flujo de navegación, trazabilidad de pagos, portal alumna, gastos fijos con réplica granular y reportes de ingresos).

## 12. Control de Retiros ("Otro Adulto") y Portal Alumna Responsive ("Globos de Clase")
- **Fecha**: Noviembre 2026.
- **Objetivos y Mejoras Implementadas**:
  1. **Control de Retiros con Selección de "Otro Adulto" (PickupsView.tsx y pickup.routes.ts)**:
     - Agregada la opción **"➕ Otro adulto (ingresar datos)..."** dentro del desplegable de selección de autorizados en el Control de Retiros de administración.
     - Apertura automática de un modal emergente donde se ingresan los datos del adulto que retira a la alumna:
       - Nombre y Apellido (obligatorio).
       - Vínculo / Relación con la alumna (obligatorio, ej: Tía, Abuela, Hermano/a, Vecina).
       - DNI (opcional, con fallback seguro sin romper restricciones de base de datos).
       - Teléfono (opcional).
       - Notas u observaciones adicionales (opcional, ej: autorización previa por WhatsApp).
     - Si la alumna presente no cuenta con autorizados precargados en el sistema, se muestra un botón directo para registrar el retiro con otro adulto.
     - Backend (POST /api/pickups): recibe newAuthorizedPerson, crea el registro en AuthorizedPerson vinculado a la alumna y asocia el retiro (PickupRecord) con persistencia en Supabase.
  2. **Portal Alumna: Adaptabilidad Responsive de "Estado de la clase de hoy" (ParentPortal.tsx)**:
     - Reemplazada la disposición rígida de dos columnas fijas por grid-cols-1 sm:grid-cols-2.
     - En pantallas de teléfonos móviles o con espacio horizontal reducido, los "globos" informativos de **"Horario Asignado"** y **"Docente a Cargo"** se colocan limpiamente uno debajo del otro, evitando truncamientos incómodos de los nombres largos de turnos.
     - Incorporado flex-wrap en las cabeceras de estado (¡PRESENTE en clase!, hora, badge de última clase) para garantizar ajuste fluido sin desbordes.
  3. **Tests y Verificación**:
     - Test unitario frontend en components.spec.tsx validando la apertura del modal al seleccionar "Otro", completado de formulario y envío de savePickup con newAuthorizedPerson.
     - Test unitario backend en attendance_pickup.spec.ts validando la creación de AuthorizedPerson y registro de retiro con newAuthorizedPerson.
     - 18/18 tests frontend y 8/8 tests backend pasando exitosamente.


## 14. Hotfix en Producción: Pagos de Seguro/Inscripción, Turnos Múltiples por Día y Eliminación Definitiva de Gastos
- **Fecha**: Noviembre 2026.
- **Objetivos y Mejoras Implementadas**:
  1. **Seguro e Inscripciones vs Cuotas Mensuales**:
     - Función `isNonCuotaConcept`: detecta conceptos de seguro (`seguro`) e inscripción/matrícula (`inscrip`, `matrícula`, `matricula`).
     - `backend/src/routes/payment.routes.ts`:
       - `POST /api/payments`: al registrar seguro o inscripción, se almacena con `expectedAmount = parsedAmount`, `remainingDebt: 0` y `isPartial: false`. No modifica la deuda de la cuota mensual de la alumna ni crea registros de excedente de mes siguiente.
       - Al actualizar (`PUT`) o anular (`DELETE`) registros no-cuota, se manejan de forma aislada sin recalcular los saldos de cuotas.
     - `frontend/src/components/Admin/RegisterPaymentView.tsx`:
       - Input numérico de monto recibido directamente editable sin necesidad de activar edición manual previa.
       - Detección automática de no-cuota: elimina alertas falsas de "pago parcial de cuota" o "excedente detectado".
       - Recibo oficial de WhatsApp redactado con precisión ("Pago de [Concepto] registrado con éxito").
     - `frontend/src/components/Admin/PaymentControlView.tsx`:
       - Separación de `cuotaPayments` y `nonCuotaPayments`: el estado de cuota (Al día, Pago Parcial, Pendiente, Vencida) evalúa únicamente pagos de cuota.
       - Despliegue de badges específicos para pagos de Seguro (`🛡️ Seguro: $5.000`) e Inscripción (`📝 Inscripción: $20.000`) en la tarjeta de la alumna.
     - `frontend/src/components/Admin/RevenueReportsView.tsx`:
       - Renombrado "Matrículas" a "Inscripciones" en métricas, filtros y gráficos.
       - Incorporación de categoría y filtro dedicado para "Seguros Anuales".
  2. **Selección de Turnos Múltiples en el Mismo Día (e.g. Lunes mañana y Lunes tarde)**:
     - `frontend/src/components/Admin/StudentManagement.tsx`:
       - Migración del estado de cronograma de `Record<string, string>` a `ScheduleEntry[]` (`{ day, shift }[]`).
       - En la interfaz de alta/edición de alumnas, cada día despliega botones individuales para cada turno oficial disponible (ej. Lunes: `8 a 10`, `16:45 a 18`, `17:30 a 19`).
       - La administradora puede seleccionar turnos de mañana y tarde en el mismo día (ej. Lunes mañana + Lunes tarde).
       - Validación en backend (`validatePlanSchedule`) y frontend ajustada a la cantidad de clases semanales requerida por el plan.
  3. **Solución a Eliminación de Gastos Fijos (Persistencia en Supabase)**:
     - `backend/src/routes/expense.routes.ts`: `GET /` devuelve el resultado de `prisma.fixedExpense.findMany()` directamente, eliminando el fallback a `INITIAL_EXPENSES` cuando la lista de gastos en base de datos estaba vacía. Los conceptos eliminados permanecen borrados definitivamente sin resurrección visual.
- **Verificación**:
  - 26/26 tests backend aprobados.
  - 18/18 tests frontend aprobados.
  - Compilación de producción con Vite exitosa.
  - Desplegado y sincronizado en ramas `develop` y `main` (producción).


## 15. Trazabilidad y Detalle de Pagos de Seguro/Inscripciones en Reportes y Ficha de Alumna
- **Fecha**: Noviembre 2026.
- **Objetivos y Mejoras Implementadas**:
  1. **Reportes de Ingresos y Balance (`RevenueReportsView.tsx`)**:
     - Incorporada la nueva sección **"Registro Detallado de Pagos y Cobros"** que lista individualmente cada transacción del período seleccionado.
     - Al seleccionar el filtro de **"Seguros"** (o "Inscripciones", "Cuotas", etc.), muestra exactamente qué alumna pagó, el monto ($20.000), el medio de pago (`💵 Efectivo` o `💳 Transferencia`), fecha, quién lo cobró y observaciones/comprobantes.
     - Buscador reactivo integrado para buscar pagos por alumna, DNI o medio de pago.
     - Botón de anulación individual por si un cobro fue registrado por equivocación.
  2. **Control de Pagos (`PaymentControlView.tsx`)**:
     - Agregados filtros en chips para `🛡️ Seguro` y `📝 Inscripción` en la barra superior.
     - En la tarjeta de la alumna, el badge de pago de seguro o inscripción ahora detalla claramente el medio de pago (`💵 Efectivo en Caja` o `💳 Transferencia`), con acceso directo para ver comprobante o editar el pago.
  3. **Ficha de la Alumna (`StudentManagement.tsx`)**:
     - En el modal de **Historial** de cada alumna, se incorporaron dos pestañas conmutables:
       - `📅 Asistencias`: historial de asistencia y eliminación de asistencias erróneas.
       - `💳 Pagos y Seguros`: listado cronológico de todos los pagos registrados para esa alumna (Seguros, Cuotas, Inscripciones), con fecha, monto, concepto, medio de pago y notas.
- **Verificación**:
  - 26/26 tests backend aprobados.
  - 18/18 tests frontend aprobados.
  - Compilación de producción con Vite exitosa.
  - Desplegado y sincronizado en `develop` y `main` (producción).

## 16. Refactorización Modular del Portal de Alumna con Bottom Navigation Bar y Sistema de Recuperación de Clases
- **Fecha**: Noviembre 2026 (Rama `develop`).
- **Objetivos y Mejoras Implementadas**:
  1. **Configuración de Tailwind y PostCSS**:
     - `tailwind.config.js`: resuelve rutas con `path.resolve(__dirname, 'src/**/*.{js,ts,jsx,tsx}')` garantizando la compilación de clases utilitarias en cualquier entorno de ejecución.
     - `vite.config.ts`: configuración explícita de PostCSS enlazando `tailwindcss` y `autoprefixer`.
  2. **Arquitectura Modular del Portal de Alumna (3 Pestañas en `frontend/src/components/Parent/`)**:
     - **`ParentHeader.tsx`**: Encabezado superior con logo oficial de Vulpiare (`/vulpiare_logo.png`), badge "Portal Alumna", fecha actual formateada en español y botón "Salir".
     - **`BottomNav.tsx`**: Barra de navegación inferior fija (`fixed bottom-0 inset-x-0`) con efecto translúcido (`bg-white/95 backdrop-blur-md`), bordes redondeados y sombra suave. 3 pestañas táctiles:
       1. *Inicio* (icono `Home`)
       2. *Pagos* (icono `Wallet`)
       3. *Asistencias* (icono `Calendar`)
       - Pestaña activa en violeta de la marca (`text-purple-700 font-black`) con indicador superior de línea/píldora; inactivas en `text-slate-400`.
     - **`HomeTab.tsx` (Inicio)**:
       - Tarjeta principal de perfil de la alumna: badge de turno, nombre completo, DNI y avatar con iniciales y gradiente violeta/rosa.
       - **Grilla de Métricas Mensuales (3 tarjetas con fondos suaves y bordes redondeados)**:
         1. *Clases del mes* (`bg-purple-50`)
         2. *Clases asistidas* (`bg-emerald-50`)
         3. *Para recuperar* (`bg-rose-50`)
       - Aviso de vencimiento de recuperatorios en el mes corriente.
       - Botón destacado "Recuperar una clase" con icono `RotateCw` y gradiente violeta/rosa.
       - Sección interactiva "Estado de la clase de hoy" con globos apilados verticalmente en pantallas móviles (`grid-cols-1 sm:grid-cols-2`).
       - Accesos directos rápidos hacia *Pagos* y *Asistencias*.
     - **`PaymentsTab.tsx` (Pagos)**:
       - Optimización de espacio: se omite la tarjeta grande de perfil para priorizar el contenido financiero.
       - Estado de Cuenta y Cuotas: período en curso, cuota regular, monto abonado, deuda restante, banner de saldo a favor/excedente y aviso de próximo vencimiento con la profesora Victoria.
       - Historial completo de cuotas agrupadas cronológicamente por mes con medios de pago y botones para ver comprobantes.
     - **`AttendanceTab.tsx` (Asistencias)**:
       - Optimización de espacio: se omite la tarjeta grande de perfil.
       - Historial completo de asistencias: badges ¡PRESENTE! / AUSENTE / RECUPERATORIO, horario, docente a cargo y detalle de retiro por persona autorizada.
     - **`MakeupClassModal.tsx`**:
       - Modal intuitivo de 2 pasos sin tecnicismos:
         - *Paso 1: ¿A qué horario vas a asistir?*: Selección táctil entre turnos oficiales resaltando el turno elegido con borde violeta y tilde.
         - *Paso 2: ¿Qué día vas a ir?*: Selector inteligente que calcula automáticamente los días hábiles del mes que coinciden con los días del turno elegido.
         - Aviso claro: *"Al confirmar, la profesora verá a [Nombre de la alumna] en su lista de asistencia con la etiqueta RECUPERATORIO"*.
         - Botón de acción: "Confirmar clase".
     - **`ReceiptModal.tsx`**: Visualizador modal de comprobantes (imágenes y PDFs).
     - **`ParentPortal.tsx`**: Coordinador central de estado, datos y pestañas.
  3. **Backend y Persistencia**:
     - Modelo `AttendanceRecord` con estado `PENDING` en enum `AttendanceStatus` sincronizado en PostgreSQL Supabase mediante `prisma db push`.
     - Endpoint `POST /api/attendance/makeup-request`: agenda la clase recuperatoria con `isMakeup: true`, `status: 'PENDING'` y el turno seleccionado.
     - Sincronización en `AttendanceView.tsx`: la alumna con recuperatorio pendiente aparece automáticamente en la lista del turno y fecha con borde violeta (`border-purple-300`), fondo suave (`bg-purple-50/30`), badge **RECUPERATORIO** y leyenda indicando su turno habitual. La docente puede marcarle "Presente" al momento de ingresar.
- **Verificación**:
  - 18/18 tests unitarios e integración frontend aprobados.
  - 27/27 tests de integración backend aprobados.
  - Compilación de producción con Vite exitosa (`tsc && vite build`).
