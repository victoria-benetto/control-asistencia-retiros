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
  console.log(`🛠️ Aplicando DDL idempotente de AdminPushSubscription en schema "${targetSchema}"...`);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "${targetSchema}"."AdminPushSubscription" (
      "id" TEXT NOT NULL,
      "adminId" TEXT NOT NULL,
      "endpoint" TEXT NOT NULL,
      "p256dh" TEXT NOT NULL,
      "auth" TEXT NOT NULL,
      "userAgent" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "AdminPushSubscription_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "AdminPushSubscription_endpoint_key"
    ON "${targetSchema}"."AdminPushSubscription"("endpoint");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "AdminPushSubscription_adminId_idx"
    ON "${targetSchema}"."AdminPushSubscription"("adminId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "${targetSchema}"."AdminPushSubscription"
        ADD CONSTRAINT "AdminPushSubscription_adminId_fkey"
        FOREIGN KEY ("adminId") REFERENCES "${targetSchema}"."AdminUser"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`ALTER TABLE "${targetSchema}"."AdminPushSubscription" ENABLE ROW LEVEL SECURITY;`);
  if (targetSchema === 'public') {
    await prisma.$executeRawUnsafe(`REVOKE ALL ON TABLE "public"."AdminPushSubscription" FROM anon, authenticated;`);
  }

  const [adminPushCount, studentPushCount] = await Promise.all([
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "${targetSchema}"."AdminPushSubscription"`),
    prisma.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "${targetSchema}"."PushSubscription"`),
  ]);

  console.log(`✅ Tabla "${targetSchema}"."AdminPushSubscription" verificada/creada con éxito.`);
  console.log(`📊 Integridad "${targetSchema}": AdminPushSubscription=${adminPushCount[0]?.count}, PushSubscription=${studentPushCount[0]?.count}`);
}

main()
  .catch((err) => {
    console.error('❌ Error al aplicar DDL de AdminPushSubscription:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
