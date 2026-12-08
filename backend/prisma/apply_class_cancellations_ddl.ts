import dotenv from 'dotenv';
import path from 'path';
import { PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const dbUrl = process.env.DATABASE_URL || '';
const directUrl = process.env.DIRECT_URL || '';

// Cortafuegos: este script solo puede ejecutarse sobre schema=dev
if (!dbUrl.includes('schema=dev') || (directUrl && !directUrl.includes('schema=dev'))) {
  console.error('⛔ BLOQUEO DE SEGURIDAD: Este script DDL solo puede ejecutarse contra schema=dev.');
  process.exit(1);
}

const prisma = new PrismaClient({
  datasources: {
    db: { url: directUrl || dbUrl },
  },
});

async function main() {
  console.log('🛠️ Aplicando DDL idempotente de ClassCancellation y ClassRecoveryRsvp en schema "dev"...');

  // 1. Enums
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "dev"."ClassCancellationStatus" AS ENUM (
        'PENDING_RESCHEDULE',
        'RESCHEDULED',
        'COMPLETED',
        'NO_RECOVERY',
        'RESTORED'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "dev"."RsvpResponse" AS ENUM ('YES', 'NO');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 2. Tabla ClassCancellation
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "dev"."ClassCancellation" (
      "id" TEXT NOT NULL,
      "originalDate" TEXT NOT NULL,
      "originalShift" TEXT NOT NULL,
      "status" "dev"."ClassCancellationStatus" NOT NULL DEFAULT 'PENDING_RESCHEDULE',
      "reason" TEXT NOT NULL,
      "affectedStudentIds" JSONB,
      "cancelledByAdminId" TEXT,
      "cancelledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "rescheduledDate" TEXT,
      "rescheduledStartTime" TEXT,
      "rescheduledEndTime" TEXT,
      "rescheduledNotes" TEXT,
      "rescheduledByAdminId" TEXT,
      "rescheduledAt" TIMESTAMP(3),
      "restoredByAdminId" TEXT,
      "restoredAt" TIMESTAMP(3),
      "cancelPushStats" JSONB,
      "reschedulePushStats" JSONB,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ClassCancellation_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassCancellation_originalDate_originalShift_idx"
    ON "dev"."ClassCancellation"("originalDate", "originalShift");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassCancellation_rescheduledDate_originalShift_idx"
    ON "dev"."ClassCancellation"("rescheduledDate", "originalShift");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassCancellation_status_idx"
    ON "dev"."ClassCancellation"("status");
  `);

  // FKs de ClassCancellation -> AdminUser
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dev"."ClassCancellation"
        ADD CONSTRAINT "ClassCancellation_cancelledByAdminId_fkey"
        FOREIGN KEY ("cancelledByAdminId") REFERENCES "dev"."AdminUser"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dev"."ClassCancellation"
        ADD CONSTRAINT "ClassCancellation_rescheduledByAdminId_fkey"
        FOREIGN KEY ("rescheduledByAdminId") REFERENCES "dev"."AdminUser"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dev"."ClassCancellation"
        ADD CONSTRAINT "ClassCancellation_restoredByAdminId_fkey"
        FOREIGN KEY ("restoredByAdminId") REFERENCES "dev"."AdminUser"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 3. Tabla ClassRecoveryRsvp
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "dev"."ClassRecoveryRsvp" (
      "id" TEXT NOT NULL,
      "cancellationId" TEXT NOT NULL,
      "studentId" TEXT NOT NULL,
      "response" "dev"."RsvpResponse" NOT NULL,
      "respondedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ClassRecoveryRsvp_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "ClassRecoveryRsvp_cancellationId_studentId_key"
    ON "dev"."ClassRecoveryRsvp"("cancellationId", "studentId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassRecoveryRsvp_studentId_idx"
    ON "dev"."ClassRecoveryRsvp"("studentId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dev"."ClassRecoveryRsvp"
        ADD CONSTRAINT "ClassRecoveryRsvp_cancellationId_fkey"
        FOREIGN KEY ("cancellationId") REFERENCES "dev"."ClassCancellation"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dev"."ClassRecoveryRsvp"
        ADD CONSTRAINT "ClassRecoveryRsvp_studentId_fkey"
        FOREIGN KEY ("studentId") REFERENCES "dev"."Student"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 4. Columna opcional classCancellationId en AttendanceRecord
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "dev"."AttendanceRecord"
    ADD COLUMN IF NOT EXISTS "classCancellationId" TEXT;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dev"."AttendanceRecord"
        ADD CONSTRAINT "AttendanceRecord_classCancellationId_fkey"
        FOREIGN KEY ("classCancellationId") REFERENCES "dev"."ClassCancellation"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 5. RLS habilitado en las tablas nuevas
  await prisma.$executeRawUnsafe(`ALTER TABLE "dev"."ClassCancellation" ENABLE ROW LEVEL SECURITY;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "dev"."ClassRecoveryRsvp" ENABLE ROW LEVEL SECURITY;`);

  console.log('✅ DDL aplicado con éxito en schema "dev" sin alterar datos existentes.');
}

main()
  .catch((err) => {
    console.error('❌ Error aplicando DDL en dev:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
