import { runParentJourney, defaultThresholds } from './common.js';

// Prueba de RESISTENCIA (Soak): carga moderada sostenida para detectar fugas de memoria o agotamiento de conexiones Prisma/Supabase
export const options = {
  stages: [
    { duration: '30s', target: 15 },
    { duration: '10m', target: 15 }, // Sostén prolongado (ajustable con --duration en CLI)
    { duration: '30s', target: 0 },
  ],
  thresholds: defaultThresholds,
};

export default function () {
  runParentJourney();
}
