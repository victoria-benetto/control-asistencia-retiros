import { runParentJourney } from './common.js';

// Prueba de ESTRÉS (Stress): incremento escalonado para encontrar el punto de saturación de API/DB
export const options = {
  stages: [
    { duration: '20s', target: 20 },
    { duration: '30s', target: 40 },
    { duration: '30s', target: 80 },
    { duration: '30s', target: 120 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<2500'],
  },
};

export default function () {
  runParentJourney();
}
