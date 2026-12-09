import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import app from '../index';
import {
  signAuthToken,
  verifyAuthToken,
  safeStringEqual,
  hashPassword,
  verifyPassword,
  isPasswordHashed,
  resetLoginRateLimiter,
} from '../utils/auth';

describe('Security Test Suite — AuthN, AuthZ, Data Protection & Injection', () => {
  const superAdminToken = signAuthToken({
    sub: 'super-admin-test-id',
    role: 'SUPER_ADMIN',
    dni: '90000001',
    fullName: 'Victoria',
  });

  const teacherToken = signAuthToken({
    sub: 'admin-teacher-test-id',
    role: 'ADMIN',
    dni: '90000002',
    fullName: 'Profe María',
  });

  const parentToken = signAuthToken({
    sub: 'student-demo-1',
    role: 'PARENT',
    dni: '55111222',
    studentId: 'student-demo-1',
  });

  describe('1. JWT Cryptography & Token Integrity', () => {
    it('signs and verifies valid HS256 JWT tokens', () => {
      const payload = verifyAuthToken(superAdminToken);
      expect(payload).not.toBeNull();
      expect(payload?.role).toBe('SUPER_ADMIN');
      expect(payload?.dni).toBe('90000001');
      expect(typeof payload?.exp).toBe('number');
    });

    it('rejects tampered payload attempting privilege escalation (ADMIN -> SUPER_ADMIN)', () => {
      const [header, , signature] = teacherToken.split('.');
      const forgedPayload = Buffer.from(
        JSON.stringify({
          sub: 'admin-teacher-test-id',
          role: 'SUPER_ADMIN',
          dni: '90000001',
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      )
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

      const forgedToken = `${header}.${forgedPayload}.${signature}`;
      expect(verifyAuthToken(forgedToken)).toBeNull();
    });

    it('rejects alg:none JWT downgrade attack', () => {
      const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }))
        .toString('base64')
        .replace(/=/g, '');
      const payload = Buffer.from(
        JSON.stringify({
          sub: 'attacker',
          role: 'SUPER_ADMIN',
          dni: '90000001',
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      )
        .toString('base64')
        .replace(/=/g, '');

      expect(verifyAuthToken(`${noneHeader}.${payload}.`)).toBeNull();
      expect(verifyAuthToken(`${noneHeader}.${payload}.fakesig`)).toBeNull();
    });

    it('rejects expired JWT tokens', () => {
      const expiredToken = signAuthToken(
        { sub: 'super-admin-test-id', role: 'SUPER_ADMIN', dni: '90000001' },
        -10
      );
      expect(verifyAuthToken(expiredToken)).toBeNull();
    });

    it('compares secrets in constant time with safeStringEqual', () => {
      expect(safeStringEqual('DemoSecretToken!2026', 'DemoSecretToken!2026')).toBe(true);
      expect(safeStringEqual('DemoSecretToken!2026', 'DemoSecretToken?2026')).toBe(false);
      expect(safeStringEqual('short', 'much-longer-secret')).toBe(false);
    });
  });

  describe('2. Authorization & Spoofing / Bypass Prevention', () => {
    it('blocks spoofed x-user-dni header without signed JWT on SuperAdmin endpoints (401)', async () => {
      const endpoints = [
        { method: 'get' as const, path: '/api/admin/teachers' },
        { method: 'post' as const, path: '/api/admin/students' },
        { method: 'get' as const, path: '/api/expenses' },
        { method: 'post' as const, path: '/api/payments' },
        { method: 'post' as const, path: '/api/notifications/test-push' },
        { method: 'post' as const, path: '/api/notifications/admin/subscribe' },
        { method: 'post' as const, path: '/api/notifications/admin/unsubscribe' },
      ];

      for (const ep of endpoints) {
        const res = await request(app)[ep.method](ep.path).set('x-user-dni', '90000001').send({});
        expect(res.status, `${ep.method.toUpperCase()} ${ep.path} must reject spoofed x-user-dni`).toBe(401);
      }
    });

    it('blocks forged/malformed/expired Bearer tokens on SuperAdmin endpoints (401)', async () => {
      const expiredToken = signAuthToken(
        { sub: 'super-admin-test-id', role: 'SUPER_ADMIN', dni: '90000001' },
        -5
      );

      const resMalformed = await request(app)
        .get('/api/admin/teachers')
        .set('Authorization', 'Bearer not.a.valid.jwt');
      expect(resMalformed.status).toBe(401);

      const resExpired = await request(app)
        .get('/api/admin/teachers')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(resExpired.status).toBe(401);
    });

    it('blocks regular teacher (ADMIN) and student (PARENT) JWTs from SuperAdmin endpoints (403)', async () => {
      const protectedCalls = [
        { method: 'get' as const, path: '/api/admin/teachers' },
        { method: 'post' as const, path: '/api/admin/students' },
        { method: 'get' as const, path: '/api/expenses' },
        { method: 'post' as const, path: '/api/payments' },
        { method: 'post' as const, path: '/api/notifications/test-push' },
        { method: 'post' as const, path: '/api/notifications/admin/subscribe' },
        { method: 'post' as const, path: '/api/notifications/admin/unsubscribe' },
      ];

      for (const token of [teacherToken, parentToken]) {
        for (const call of protectedCalls) {
          const res = await request(app)[call.method](call.path)
            .set('Authorization', `Bearer ${token}`)
            .send({});
          expect(res.status, `${call.method.toUpperCase()} ${call.path} must return 403`).toBe(403);
        }
      }
    });

    it('allows authenticated SuperAdmin JWT on /api/admin/teachers and never exposes passwords', async () => {
      const adminRes = await request(app)
        .get('/api/admin/teachers')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(adminRes.status).toBe(200);
      expect(Array.isArray(adminRes.body)).toBe(true);
      for (const teacher of adminRes.body) {
        expect(teacher).not.toHaveProperty('password');
      }

      // El listado docente para acompañantes requiere sesión docente y jamás expone contraseñas
      const teacherRes = await request(app)
        .get('/api/attendance/teachers')
        .set('Authorization', `Bearer ${teacherToken}`);
      expect(teacherRes.status).toBe(200);
      expect(Array.isArray(teacherRes.body)).toBe(true);
      for (const teacher of teacherRes.body) {
        expect(teacher).not.toHaveProperty('password');
      }
    });

    it('blocks unauthenticated console/API access to ALL sensitive read & write endpoints (401)', async () => {
      const protectedEndpoints = [
        { method: 'get' as const, path: '/api/students' },
        { method: 'get' as const, path: '/api/students/student-demo-1' },
        { method: 'post' as const, path: '/api/students/student-demo-1/terms' },
        { method: 'get' as const, path: '/api/payments' },
        { method: 'get' as const, path: '/api/attendance/today' },
        { method: 'post' as const, path: '/api/attendance' },
        { method: 'get' as const, path: '/api/attendance/history' },
        { method: 'get' as const, path: '/api/attendance/teachers' },
        { method: 'get' as const, path: '/api/attendance/assistants' },
        { method: 'post' as const, path: '/api/attendance/assistants' },
        { method: 'delete' as const, path: '/api/attendance/assistants/fake-id' },
        { method: 'get' as const, path: '/api/attendance/student/student-demo-1' },
        { method: 'post' as const, path: '/api/attendance/makeup-request' },
        { method: 'delete' as const, path: '/api/attendance/makeup-request/fake-id' },
        { method: 'delete' as const, path: '/api/attendance/fake-id' },
        { method: 'get' as const, path: '/api/pickups/today' },
        { method: 'post' as const, path: '/api/pickups' },
        { method: 'post' as const, path: '/api/notifications/subscribe' },
        { method: 'post' as const, path: '/api/notifications/unsubscribe' },
      ];

      for (const ep of protectedEndpoints) {
        const res = await request(app)[ep.method](ep.path).send({});
        expect(res.status, `${ep.method.toUpperCase()} ${ep.path} must reject anonymous requests with 401`).toBe(401);
      }
    });

    it('blocks PARENT JWT from teacher/admin endpoints and prevents cross-student IDOR (403)', async () => {
      const otherStudentId = 'other-student-id-999';

      const teacherOnlyCalls = [
        { method: 'get' as const, path: '/api/students' },
        { method: 'get' as const, path: '/api/attendance/today' },
        { method: 'post' as const, path: '/api/attendance' },
        { method: 'get' as const, path: '/api/attendance/history' },
        { method: 'get' as const, path: '/api/attendance/teachers' },
        { method: 'get' as const, path: '/api/pickups/today' },
        { method: 'post' as const, path: '/api/pickups' },
        { method: 'delete' as const, path: '/api/attendance/fake-id' },
      ];

      for (const call of teacherOnlyCalls) {
        const res = await request(app)[call.method](call.path)
          .set('Authorization', `Bearer ${parentToken}`)
          .send({});
        expect(res.status, `PARENT must get 403 on ${call.method.toUpperCase()} ${call.path}`).toBe(403);
      }

      // Anti-IDOR: una familia (student-demo-1) NO puede ver ni modificar datos de otra alumna
      const idorCalls = [
        request(app).get(`/api/students/${otherStudentId}`).set('Authorization', `Bearer ${parentToken}`),
        request(app).post(`/api/students/${otherStudentId}/terms`).set('Authorization', `Bearer ${parentToken}`).send({ version: '2026.11' }),
        request(app).get(`/api/payments?studentId=${otherStudentId}`).set('Authorization', `Bearer ${parentToken}`),
        request(app).get(`/api/attendance/student/${otherStudentId}`).set('Authorization', `Bearer ${parentToken}`),
        request(app).post('/api/attendance/makeup-request').set('Authorization', `Bearer ${parentToken}`).send({
          studentId: otherStudentId,
          date: '2026-12-20',
          shift: 'Martes y Jueves de 16 a 18',
        }),
        request(app).post('/api/notifications/subscribe').set('Authorization', `Bearer ${parentToken}`).send({
          studentId: otherStudentId,
          subscription: { endpoint: 'https://example.com', keys: { p256dh: 'a', auth: 'b' } },
        }),
      ];

      const idorResults = await Promise.all(idorCalls);
      for (const res of idorResults) {
        expect(res.status).toBe(403);
      }
    });

    it('blocks regular teacher (ADMIN) from reading global payment records (403)', async () => {
      const res = await request(app)
        .get('/api/payments')
        .set('Authorization', `Bearer ${teacherToken}`);
      expect(res.status).toBe(403);
    });

    it('rejects cron reminder execution without valid x-cron-secret when configured', async () => {
      const prevSecret = process.env.CRON_SECRET;
      process.env.CRON_SECRET = 'test-strict-cron-secret';
      try {
        const res = await request(app)
          .get('/api/notifications/cron/send-payment-reminders')
          .set('x-cron-secret', 'wrong-secret');
        expect(res.status).toBe(401);
      } finally {
        if (prevSecret === undefined) delete process.env.CRON_SECRET;
        else process.env.CRON_SECRET = prevSecret;
      }
    });
  });

  describe('3. HTTP Security Headers & Data Exposure', () => {
    it('sets OWASP security headers and hides X-Powered-By', async () => {
      const res = await request(app).get('/api/health');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['x-xss-protection']).toBe('0');
    });
  });

  describe('4. SQL Injection & Malicious Payload Resilience', () => {
    it('safely handles classic SQL injection payloads in /api/auth/login without leaking SQL errors', async () => {
      const sqliPayloads = [
        "' OR '1'='1",
        "90000001' OR 1=1 --",
        "'; DROP TABLE \"Student\"; --",
        "1' UNION SELECT null, null, null --",
      ];

      for (const payload of sqliPayloads) {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ dni: payload, password: "' OR '1'='1" });

        expect(res.status).toBe(404);
        expect(res.body.token).toBeUndefined();
        expect(JSON.stringify(res.body).toLowerCase()).not.toContain('syntax error');
        expect(JSON.stringify(res.body).toLowerCase()).not.toContain('postgres');
      }
    });

    it('rejects non-string type confusion payloads in /api/auth/login (400)', async () => {
      const resObj = await request(app)
        .post('/api/auth/login')
        .send({ dni: { $ne: '' } });
      expect(resObj.status).toBe(400);

      const resArr = await request(app)
        .post('/api/auth/login')
        .send({ dni: ['90000001'] });
      expect(resArr.status).toBe(400);
    });
  });

  describe('5. Password Hashing, CORS & Login Rate Limiting', () => {
    afterEach(() => {
      resetLoginRateLimiter();
    });

    it('hashes passwords with salted scrypt and verifies both hashed and legacy plaintext passwords', () => {
      const hashed = hashPassword('MiClaveSegura2026!');
      expect(isPasswordHashed(hashed)).toBe(true);
      expect(hashed).not.toContain('MiClaveSegura2026!');
      expect(verifyPassword('MiClaveSegura2026!', hashed)).toBe(true);
      expect(verifyPassword('OtraClave', hashed)).toBe(false);

      // Compatibilidad retroactiva con contraseñas legacy en DB
      expect(isPasswordHashed('123456')).toBe(false);
      expect(verifyPassword('123456', '123456')).toBe(true);
      expect(verifyPassword('654321', '123456')).toBe(false);
    });

    it('rate-limits repeated failed login attempts with HTTP 429', async () => {
      resetLoginRateLimiter();
      const attackerIp = '198.51.100.42';

      for (let i = 0; i < 15; i++) {
        const res = await request(app)
          .post('/api/auth/login')
          .set('x-forwarded-for', attackerIp)
          .set('x-enforce-rate-limit', '1')
          .send({ dni: '00000000' });
        expect(res.status).toBe(404);
      }

      const blockedRes = await request(app)
        .post('/api/auth/login')
        .set('x-forwarded-for', attackerIp)
        .set('x-enforce-rate-limit', '1')
        .send({ dni: '90000001', password: 'WrongPassword' });

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.headers['retry-after']).toBeDefined();
    });

    it('allows official Vulpiare origin and blocks unknown external origins via CORS', async () => {
      const allowedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://vulpiareasistencias.vercel.app');
      expect(allowedRes.headers['access-control-allow-origin']).toBe('https://vulpiareasistencias.vercel.app');

      const blockedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil-attacker.example.com');
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
