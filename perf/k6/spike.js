import { runParentJourney } from './common.js';

// Prueba de PICOS (Spike): simula avalancha de familias el día 10 de vencimiento tras recibir la notificación push
export const options = {
  stages: [
    { duration: '10s', target: 5 },   // Tráfico base
    { duration: '15s', target: 60 },  // Pico súbito tras push de vencimiento
    { duration: '30s', target: 60 },  // Sostén del pico
    { duration: '15s', target: 5 },   // Recuperación rápida
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500'],
  },
};

export default function () {
  runParentJourney();
}
