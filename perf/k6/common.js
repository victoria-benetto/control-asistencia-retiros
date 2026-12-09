import http from 'k6/http';
import { check, sleep } from 'k6';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');
export const TEST_STUDENT_DNI = __ENV.TEST_STUDENT_DNI || '55111222';

export const defaultThresholds = {
  http_req_failed: ['rate<0.01'],     // Menos de 1% de errores HTTP
  http_req_duration: ['p(95)<800'],   // 95% de requests debajo de 800ms
};

/**
 * Simula el recorrido típico de una familia consultando la app:
 * 1. Health check / disponibilidad
 * 2. Login por DNI de alumna
 * 3. Consulta de pagos y conceptos
 * 4. Consulta de historial de asistencias
 */
export function runParentJourney() {
  const healthRes = http.get(`${BASE_URL}/api/health`, { tags: { endpoint: 'health' } });
  check(healthRes, {
    'health status 200': (r) => r.status === 200,
  });

  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ dni: TEST_STUDENT_DNI }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'auth_login' },
    }
  );

  const loginOk = check(loginRes, {
    'login status 200 or 404': (r) => r.status === 200 || r.status === 404,
  });

  if (loginOk && loginRes.status === 200) {
    let body = null;
    try {
      body = loginRes.json();
    } catch {
      body = null;
    }

    const studentId = body?.student?.id;
    const token = body?.token;
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    if (studentId) {
      const paymentsRes = http.get(`${BASE_URL}/api/payments?studentId=${studentId}`, {
        headers: authHeaders,
        tags: { endpoint: 'payments_list' },
      });
      check(paymentsRes, { 'payments 200': (r) => r.status === 200 });

      const attRes = http.get(`${BASE_URL}/api/attendance/student/${studentId}`, {
        headers: authHeaders,
        tags: { endpoint: 'attendance_student' },
      });
      check(attRes, { 'attendance 200': (r) => r.status === 200 });
    }
  }

  const conceptsRes = http.get(`${BASE_URL}/api/payments/concepts`, {
    tags: { endpoint: 'payment_concepts' },
  });
  check(conceptsRes, { 'concepts 200': (r) => r.status === 200 });

  sleep(1);
}
