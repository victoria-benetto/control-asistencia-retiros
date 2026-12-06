import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index';
import { signAuthToken, verifyAuthToken, safeStringEqual } from '../utils/auth';

describe('Security Test Suite — AuthN, AuthZ, Data Protection & Injection', () => {
  const superAdminToken = signAuthToken({
    sub: 'super-admin-victoria-44122509',
    role: 'SUPER_ADMIN',
    dni: '44122509',
    fullName: 'Victoria',
  });

  const teacherToken = signAuthToken({
    sub: 'admin-maria-43213538',
    role: 'ADMIN',
    dni: '43213538',
    fullName: 'Profe María',
  });

  const parentToken = signAuthToken({
    sub: 'student-demo-1',
    role: 'PARENT',
    dni: '52041890',
    studentId: 'student-demo-1',
  });

  describe('1. JWT Cryptography & Token Integrity', () => {
    it('signs and verifies valid HS256 JWT tokens', () => {
      const payload = verifyAuthToken(superAdminToken);
      expect(payload).not.toBeNull();
      expect(payload?.role).toBe('SUPER_ADMIN');
      expect(payload?.dni).toBe('44122509');
      expect(typeof payload?.exp).toBe('number');
    });

    it('rejects tampered payload attempting privilege escalation (ADMIN -> SUPER_ADMIN)', () => {
      const [header, , signature] = teacherToken.split('.');
      const forgedPayload = Buffer.from(
        JSON.stringify({
          sub: 'admin-maria-43213538',
          role: 'SUPER_ADMIN',
          dni: '44122509',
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
          dni: '44122509',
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
        { sub: 'super-admin-victoria-44122509', role: 'SUPER_ADMIN', dni: '44122509' },
        -10
      );
      expect(verifyAuthToken(expiredToken)).toBeNull();
    });

    it('compares secrets in constant time with safeStringEqual', () => {
      expect(safeStringEqual('Vulpiare2026!', 'Vulpiare2026!')).toBe(true);
      expect(safeStringEqual('Vulpiare2026!', 'Vulpiare2026?')).toBe(false);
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
      ];

      for (const ep of endpoints) {
        const res = await request(app)[ep.method](ep.path).set('x-user-dni', '44122509').send({});
        expect(res.status, `${ep.method.toUpperCase()} ${ep.path} must reject spoofed x-user-dni`).toBe(401);
      }
    });

    it('blocks forged/malformed/expired Bearer tokens on SuperAdmin endpoints (401)', async () => {
      const expiredToken = signAuthToken(
        { sub: 'super-admin-victoria-44122509', role: 'SUPER_ADMIN', dni: '44122509' },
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

    it('allows authenticated SuperAdmin JWT on /api/admin/teachers and never exposes passwords on public teachers endpoint', async () => {
      const adminRes = await request(app)
        .get('/api/admin/teachers')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(adminRes.status).toBe(200);
      expect(Array.isArray(adminRes.body)).toBe(true);

      // El listado público de docentes jamás debe exponer contraseñas
      const publicRes = await request(app).get('/api/attendance/teachers');
      expect(publicRes.status).toBe(200);
      expect(Array.isArray(publicRes.body)).toBe(true);
      for (const teacher of publicRes.body) {
        expect(teacher).not.toHaveProperty('password');
      }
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
        "44122509' OR 1=1 --",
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
        .send({ dni: ['44122509'] });
      expect(resArr.status).toBe(400);
    });
  });
});
