# Guía de Migraciones y Estrategia de Rollback — VULPIARE

Este documento detalla el procedimiento seguro para aplicar cambios en el esquema PostgreSQL (Supabase / Prisma) y la estrategia de rollback en caso de incidentes.

---

## 1. Reglas de Oro

1. **Nunca ejecutar cambios destructivos directos** (`DROP TABLE`, `DROP COLUMN`) en producción (`public`) sin respaldo previo.
2. **Desarrollar y validar siempre en la rama `develop`** contra el esquema aislado `dev` (`schema=dev`).
3. **Cambios aditivos y retrocompatibles:** al agregar columnas a tablas existentes, definirlas como opcionales (`?`) o con `@default(...)` para evitar downtime durante despliegues.
4. **Activar RLS en toda tabla nueva:** ejecutar [apply_rls.ts](./apply_rls.ts) para habilitar Row Level Security y revocar acceso REST directo a los roles `anon` y `authenticated`.

---

## 2. Flujo de Trabajo para Cambios de Esquema

### Paso A: Modificar el esquema
Editar [schema.prisma](./schema.prisma) agregando los nuevos modelos, enums o campos.

### Paso B: Sincronizar en desarrollo (`schema=dev`)
```bash
cd backend
npx prisma generate
npx prisma db push
```
Para cambios aditivos en entornos existentes con datos reales, usar scripts DDL idempotentes (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`) con validación previa en `schema=dev`.

### Paso C: Verificar Tests y Compilación
```bash
npm run typecheck
npm run test
npm run build
```

---

## 3. Estrategia de Rollback

1. **Rollback declarativo:** revertir los cambios en `backend/prisma/schema.prisma`, regenerar el cliente Prisma y desplegar la versión anterior.
2. **Rollback SQL controlado:** en caso de requerir reversión puntual de columnas o tablas nuevas, ejecutar la sentencia inversa desde el SQL Editor del proveedor PostgreSQL.
3. **Point-in-Time Recovery (PITR):** ante cualquier incidente crítico de datos, restaurar la base desde el panel de Backups de Supabase al timestamp exacto previo al despliegue.

---

## 4. Modelos Actuales en Base de Datos

- `AdminUser` — Docentes y Super Admin (contraseñas cifradas con `scrypt` + salt).
- `Student` — Alumnas, planes, cronograma por día/turno y aceptación vinculante de reglamento.
- `AuthorizedPerson` — Personas autorizadas para el retiro de menores.
- `AttendanceRecord` — Asistencias diarias, recuperatorios individuales y vínculo a recuperaciones grupales.
- `PickupRecord` — Registro histórico de retiros con timestamp y docente responsable.
- `ShiftAssistant` — Profesoras acompañantes por turno y fecha.
- `PaymentRecord` — Pagos de cuotas, pagos parciales, comprobantes y medios de pago.
- `PaymentConcept` — Catálogo ABM de aranceles y conceptos.
- `FixedExpense` — Gastos fijos mensuales e inversiones.
- `PushSubscription` — Suscripciones Web Push (Android FCM / iOS Apple Push).
- `ClassCancellation` — Cancelaciones, reprogramaciones grupales y trazabilidad de notificaciones.
- `ClassRecoveryRsvp` — Confirmaciones Sí/No de asistencia para clases reprogramadas.
