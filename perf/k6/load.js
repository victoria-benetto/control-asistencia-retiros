import { runParentJourney, defaultThresholds } from './common.js';

// Prueba de CARGA (Load): tráfico cotidiano sostenido de familias y docentes
export const options = {
  stages: [
    { duration: '20s', target: 15 }, // Subida progresiva
    { duration: '1m', target: 15 },  // Meseta de carga habitual
    { duration: '15s', target: 0 },  // Bajada controlada
  ],
  thresholds: defaultThresholds,
};

export default function () {
  runParentJourney();
}
