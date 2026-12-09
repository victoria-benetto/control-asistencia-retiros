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
  console.log(`🛠️ Aplicando DDL idempotente de Student.inactiveMonths en schema "${targetSchema}"...`);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "${targetSchema}"."Student"
    ADD COLUMN IF NOT EXISTS "inactiveMonths" JSONB;
  `);

  console.log(`✅ Columna "${targetSchema}"."Student"."inactiveMonths" verificada/creada correctamente.`);
}

main()
  .catch((err) => {
    console.error('❌ Error al aplicar DDL de inactiveMonths:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
