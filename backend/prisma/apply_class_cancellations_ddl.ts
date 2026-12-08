import dotenv from 'dotenv';
import path from 'path';
import { PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const allowPublic = process.argv.includes('--allow-public-production');
const targetSchema = allowPublic ? 'public' : 'dev';

const rawDbUrl = process.env.DATABASE_URL || '';
const rawDirectUrl = process.env.DIRECT_URL || '';

// Cortafuegos: por defecto solo permite schema=dev; para public exige flag explícito --allow-public-production
if (!allowPublic && (!rawDbUrl.includes('schema=dev') || (rawDirectUrl && !rawDirectUrl.includes('schema=dev')))) {
  console.error('⛔ BLOQUEO DE SEGURIDAD: Este script DDL solo puede ejecutarse contra schema=dev salvo que se pase --allow-public-production.');
  process.exit(1);
}

const baseUrl = rawDirectUrl || rawDbUrl;
const effectiveUrl = allowPublic
  ? baseUrl.replace(/schema=dev\b/g, 'schema=public')
  : baseUrl;

const prisma = new PrismaClient({
  datasources: {
    db: { url: effectiveUrl },
  },
});

async function main() {
  console.log(`🛠️ Aplicando DDL idempotente de ClassCancellation y ClassRecoveryRsvp en schema "${targetSchema}"...`);

  // 1. Enums
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "${targetSchema}"."ClassCancellationStatus" AS ENUM (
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
      CREATE TYPE "${targetSchema}"."RsvpResponse" AS ENUM ('YES', 'NO');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 2. Tabla ClassCancellation
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "${targetSchema}"."ClassCancellation" (
      "id" TEXT NOT NULL,
      "originalDate" TEXT NOT NULL,
      "originalShift" TEXT NOT NULL,
      "status" "${targetSchema}"."ClassCancellationStatus" NOT NULL DEFAULT 'PENDING_RESCHEDULE',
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
    ON "${targetSchema}"."ClassCancellation"("originalDate", "originalShift");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassCancellation_rescheduledDate_originalShift_idx"
    ON "${targetSchema}"."ClassCancellation"("rescheduledDate", "originalShift");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassCancellation_status_idx"
    ON "${targetSchema}"."ClassCancellation"("status");
  `);

  // FKs de ClassCancellation -> AdminUser
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."ClassCancellation"
        ADD CONSTRAINT "ClassCancellation_cancelledByAdminId_fkey"
        FOREIGN KEY ("cancelledByAdminId") REFERENCES "${targetSchema}"."AdminUser"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."ClassCancellation"
        ADD CONSTRAINT "ClassCancellation_rescheduledByAdminId_fkey"
        FOREIGN KEY ("rescheduledByAdminId") REFERENCES "${targetSchema}"."AdminUser"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."ClassCancellation"
        ADD CONSTRAINT "ClassCancellation_restoredByAdminId_fkey"
        FOREIGN KEY ("restoredByAdminId") REFERENCES "${targetSchema}"."AdminUser"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 3. Tabla ClassRecoveryRsvp
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "${targetSchema}"."ClassRecoveryRsvp" (
      "id" TEXT NOT NULL,
      "cancellationId" TEXT NOT NULL,
      "studentId" TEXT NOT NULL,
      "response" "${targetSchema}"."RsvpResponse" NOT NULL,
      "respondedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ClassRecoveryRsvp_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "ClassRecoveryRsvp_cancellationId_studentId_key"
    ON "${targetSchema}"."ClassRecoveryRsvp"("cancellationId", "studentId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ClassRecoveryRsvp_studentId_idx"
    ON "${targetSchema}"."ClassRecoveryRsvp"("studentId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."ClassRecoveryRsvp"
        ADD CONSTRAINT "ClassRecoveryRsvp_cancellationId_fkey"
        FOREIGN KEY ("cancellationId") REFERENCES "${targetSchema}"."ClassCancellation"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."ClassRecoveryRsvp"
        ADD CONSTRAINT "ClassRecoveryRsvp_studentId_fkey"
        FOREIGN KEY ("studentId") REFERENCES "${targetSchema}"."Student"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 4. Columna opcional classCancellationId en AttendanceRecord
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "${targetSchema}"."AttendanceRecord"
    ADD COLUMN IF NOT EXISTS "classCancellationId" TEXT;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."AttendanceRecord"
        ADD CONSTRAINT "AttendanceRecord_classCancellationId_fkey"
        FOREIGN KEY ("classCancellationId") REFERENCES "${targetSchema}"."ClassCancellation"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // 5. RLS y revocación REST pública en las tablas nuevas
  await prisma.$executeRawUnsafe(`ALTER TABLE "${targetSchema}"."ClassCancellation" ENABLE ROW LEVEL SECURITY;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "${targetSchema}"."ClassRecoveryRsvp" ENABLE ROW LEVEL SECURITY;`);
  if (targetSchema === 'public') {
    await prisma.$executeRawUnsafe(`REVOKE ALL ON TABLE "public"."ClassCancellation" FROM anon, authenticated;`);
    await prisma.$executeRawUnsafe(`REVOKE ALL ON TABLE "public"."ClassRecoveryRsvp" FROM anon, authenticated;`);
  }

  // 6. Verificación de integridad de datos existentes
  const [studentsCount, attendancesCount, paymentsCount, cancellationsCount] = await Promise.all([
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "${targetSchema}"."Student"`),
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "${targetSchema}"."AttendanceRecord"`),
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "${targetSchema}"."PaymentRecord"`),
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "${targetSchema}"."ClassCancellation"`),
  ]);

  console.log(`✅ DDL aplicado con éxito en schema "${targetSchema}" sin alterar datos existentes.`);
  console.log(
    `📊 Integridad "${targetSchema}": Student=${studentsCount[0]?.count}, AttendanceRecord=${attendancesCount[0]?.count}, PaymentRecord=${paymentsCount[0]?.count}, ClassCancellation=${cancellationsCount[0]?.count}`
  );
}

main()
  .catch((err) => {
    console.error('❌ Error aplicando DDL en dev:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
