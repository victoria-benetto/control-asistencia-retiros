# VULPIARE — Plataforma de Gestión de Asistencias, Retiros, Pagos y Clases

Aplicación web **PWA Mobile-First** en producción diseñada para la gestión operativa integral de una academia de acrobacia aérea: control de asistencia diaria, trazabilidad de retiros de menores por personas autorizadas, administración de cuotas y finanzas, cancelaciones/reprogramaciones de clases con votación anónima Sí/No, notificaciones Web Push en segundo plano y portal autogestionable para familias.

---

## Arquitectura del Sistema

```mermaid
flowchart TD
    PWA["Frontend PWA\nReact 18 · TypeScript · Vite · Tailwind CSS\nService Worker (Web Push + Cache)"] -->|HTTPS REST + JWT Bearer| API["Backend API\nNode.js · Express · TypeScript\n(Vercel Serverless)"]
    API -->|Prisma ORM Singleton| DB["PostgreSQL\nSupabase (PgBouncer + RLS)"]
    API -->|VAPID Web Push| PUSH["FCM (Android) / Apple Push (iOS)"]
    CI["GitHub Actions\nCI Quality Gate · E2E Playwright\nUptime Watchdog · Cron Reminders · k6"] -->|Checks & Schedules| API
```

---

## Funcionalidades Principales

### Panel de Administración y Docentes (`SUPER_ADMIN` / `ADMIN`)
- **Control de Asistencia por Turno y Fecha:** toma de lista optimista, búsqueda instantánea, filtros por estado, profesoras acompañantes y soporte para clases de recuperación.
- **Control de Retiros de Menores:** registro con marca horaria exacta, docente responsable y selección de adultos autorizados (o carga controlada de un adulto autorizado eventual).
- **Cancelación y Reprogramación Grupal de Clases:** acción exclusiva de `SUPER_ADMIN` con trazabilidad completa (motivo, responsable, alcance de notificaciones Push, plantilla lista para WhatsApp, seguimiento de confirmaciones Sí/No y pase de lista de la recuperación).
- **Gestión Financiera y Analítica:** control de cuotas mensuales con recargo automático por vencimiento, cobro rápido en un clic, pagos parciales, clases sueltas, becas, gastos fijos replicables y reportes de ingresos/egresos.
- **ABM de Alumnas, Docentes y Conceptos de Pago:** gestión modular de planes, cronogramas por día/turno y permisos por rol.

### Portal de Familias / Alumnas (`PARENT`)
- **Acceso Mobile-First e Instalable (PWA):** consulta del estado diario de asistencia, historial mensual y trazabilidad completa de retiros (quién retiró, parentesco y horario).
- **Confirmación de Clases Reprogramadas (Votación Anónima Sí/No):** las familias pueden confirmar o modificar su asistencia hasta **1 hora antes** del inicio de la clase reprogramada, visualizando porcentajes agregados del grupo de forma estrictamente anónima; vencido el plazo pasa a solo lectura.
- **Notificaciones Web Push en Segundo Plano:** alertas nativas en Android e iOS para vencimientos de cuota, cancelaciones y reprogramaciones.
- **Autogestión de Recuperatorios y Estado de Cuenta:** solicitud/cancelación de recuperatorios dentro de ventana móvil, visualización de cuotas adeudadas, recibos y aceptación vinculante de reglamento interno.

---

## Seguridad e Ingeniería

- **Autenticación JWT (`HS256`) y RBAC:** tokens firmados con `crypto` nativo y comparación en tiempo constante (`timingSafeEqual`), separación de roles `SUPER_ADMIN`, `ADMIN` y `PARENT`, y validación anti-IDOR por propiedad de alumna (`canAccessStudent`).
- **Hashing de Contraseñas:** `crypto.scryptSync` con salt aleatorio de 16 bytes por usuario, sin contraseñas hardcodeadas ni exposición del campo `password` en respuestas de la API.
- **Endurecimiento HTTP y DB:** rate limiting en `/api/auth/login` (`HTTP 429` + `Retry-After`), cabeceras de seguridad OWASP, CORS restringido por origen, comparación constant-time en cron jobs y **Row Level Security (RLS)** habilitado en PostgreSQL.
- **Aislamiento de Entornos:** separación estricta entre `develop` (`schema=dev`) y `main` (`schema=public`), con cortafuegos automático en el setup de tests que aborta cualquier ejecución contra producción.

---

## Stack Tecnológico

| Capa | Tecnologías |
|---|---|
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, PWA / Service Worker |
| **Backend** | Node.js 20, Express, TypeScript, Prisma ORM, `web-push` (VAPID), Swagger / OpenAPI |
| **Base de Datos** | PostgreSQL (Supabase + PgBouncer Pooler + RLS) |
| **Testing** | Vitest, Supertest, Testing Library, Playwright (E2E mobile), k6 (load/spike/stress/soak) |
| **CI/CD & Ops** | Vercel Serverless, GitHub Actions (CI, Uptime Watchdog, Payment Cron, Dependabot) |

---

## Estructura del Repositorio

```text
.
├── api/                    # Entrypoint para Vercel Serverless Functions
├── backend/
│   ├── prisma/             # Esquema Prisma, seed, RLS y guía de migraciones
│   └── src/
│       ├── routes/         # Endpoints REST (auth, admin, students, attendance, pickups, payments, expenses, notifications, class-cancellations)
│       ├── utils/          # JWT/scrypt, Prisma singleton, Web Push, reglas de planes y cancelaciones
│       └── __tests__/      # Suites unitarias, de integración y seguridad (Vitest + Supertest)
├── frontend/
│   ├── public/             # Manifest PWA, Service Worker e íconos v3
│   └── src/
│       ├── components/     # Vistas Admin, Portal de Familias y componentes reutilizables
│       ├── services/       # Cliente HTTP autenticado
│       └── __tests__/      # Pruebas de componentes y flujos UI (Vitest + Testing Library)
├── e2e/                    # Pruebas E2E en navegador móvil (Playwright)
├── e2e-live/               # Smoke tests de solo lectura post-despliegue
├── perf/k6/                # Escenarios de carga, picos, estrés y soak con k6
├── scripts/                # Watchdog HTTP de disponibilidad y headers de seguridad
└── .github/workflows/      # Pipelines de CI/CD, Watchdog, Cron y performance
```
