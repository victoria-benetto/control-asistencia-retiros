import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import app from '../index';
import { prisma } from '../utils/prisma';
import { normalizeVapidSubject } from '../utils/webPush';
import { signAuthToken } from '../utils/auth';

const superAdminAuth = `Bearer ${signAuthToken({
  sub: 'super-admin-victoria-44122509',
  role: 'SUPER_ADMIN',
  dni: '44122509',
  fullName: 'Victoria',
})}`;

describe('Web Push Notifications API Tests', () => {
  const testEndpoint = 'https://fcm.googleapis.com/fcm/send/test-sub-token-' + Date.now();
  let testStudentId: string;

  afterAll(async () => {
    try {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: testEndpoint },
      });
    } catch (e) {
      // ignore
    }
  });

  it('GET /api/notifications/vapid-public-key returns the configured VAPID public key', async () => {
    const res = await request(app).get('/api/notifications/vapid-public-key');
    expect(res.status).toBe(200);
    expect(res.body.publicKey).toBeDefined();
    expect(typeof res.body.publicKey).toBe('string');
    expect(res.body.publicKey.length).toBeGreaterThan(20);
  });

  it('POST /api/notifications/subscribe rejects requests with missing or invalid fields', async () => {
    // Missing studentId
    const res1 = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', superAdminAuth)
      .send({
        subscription: {
          endpoint: 'https://test.com',
          keys: { p256dh: 'abc', auth: '123' },
        },
      });
    expect(res1.status).toBe(400);

    // Missing keys
    const res2 = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', superAdminAuth)
      .send({
        studentId: 'some-id',
        subscription: {
          endpoint: 'https://test.com',
        },
      });
    expect(res2.status).toBe(400);

    // Non-existent student
    const res3 = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', superAdminAuth)
      .send({
        studentId: 'non-existent-uuid-9999',
        subscription: {
          endpoint: 'https://test.com',
          keys: { p256dh: 'abc', auth: '123' },
        },
      });
    expect(res3.status).toBe(404);
  });

  it('POST /api/notifications/subscribe successfully registers and updates a subscription', async () => {
    // Find an existing student in the DB
    const student = await prisma.student.findFirst();
    expect(student).toBeDefined();
    testStudentId = student!.id;

    const parentAuth = `Bearer ${signAuthToken({
      sub: testStudentId,
      role: 'PARENT',
      dni: student!.dni,
      studentId: testStudentId,
    })}`;

    const res = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', parentAuth)
      .send({
        studentId: testStudentId,
        subscription: {
          endpoint: testEndpoint,
          keys: {
            p256dh: 'BNcRdreALRFXTkOOUHK18WK25ypqS9DaYtsqtxQVryZRe4TyurPeUVZ0qtEZbGoSZigWChGFrY96Va0rSdkAZuA=',
            auth: 'tBHItJI5svbpez7KI4CCXg==',
          },
        },
        userAgent: 'Vitest Mobile Chrome 130',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // Verify it is stored in DB
    const stored = await prisma.pushSubscription.findUnique({
      where: { endpoint: testEndpoint },
    });
    expect(stored).toBeDefined();
    expect(stored?.studentId).toBe(testStudentId);
    expect(stored?.p256dh).toContain('BNcRdreALRFXTk');

    // Test upsert: re-subscribing same endpoint updates cleanly
    const resUpdate = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', parentAuth)
      .send({
        studentId: testStudentId,
        subscription: {
          endpoint: testEndpoint,
          keys: {
            p256dh: 'BNcRdreALRFXTkOOUHK18WK25ypqS9DaYtsqtxQVryZRe4TyurPeUVZ0qtEZbGoSZigWChGFrY96Va0rSdkAZuA=',
            auth: 'UPDATED_AUTH_TOKEN==',
          },
        },
        userAgent: 'Vitest Chrome Updated',
      });

    expect(resUpdate.status).toBe(200);
    const updated = await prisma.pushSubscription.findUnique({
      where: { endpoint: testEndpoint },
    });
    expect(updated?.auth).toBe('UPDATED_AUTH_TOKEN==');
  });

  it('POST /api/notifications/unsubscribe deletes subscription by endpoint', async () => {
    const res = await request(app)
      .post('/api/notifications/unsubscribe')
      .set('Authorization', superAdminAuth)
      .send({ endpoint: testEndpoint });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const deleted = await prisma.pushSubscription.findUnique({
      where: { endpoint: testEndpoint },
    });
    expect(deleted).toBeNull();
  });

  describe('Payment Reminders Cron Dispatcher', () => {
    it('does not dispatch reminders on unconfigured days (e.g. Day 11)', async () => {
      const res = await request(app)
        .get('/api/notifications/cron/send-payment-reminders?dayOverride=11')
        .set('x-cron-secret', process.env.CRON_SECRET || '');

      expect(res.status).toBe(200);
      expect(res.body.executed).toBe(false);
      expect(res.body.day).toBe(11);
      expect(res.body.reason).toContain('días 9, 10, 15, 20 y 25');
    });

    it('executes reminder scan for overdue students on configured days (e.g. Day 15, 20 or 25)', async () => {
      const res = await request(app)
        .get('/api/notifications/cron/send-payment-reminders?dayOverride=15')
        .set('x-cron-secret', process.env.CRON_SECRET || '');

      expect(res.status).toBe(200);
      expect(res.body.executed).toBe(true);
      expect(res.body.day).toBe(15);
      expect(typeof res.body.unpaidStudentsCount).toBe('number');
      expect(typeof res.body.totalActiveStudents).toBe('number');
    });

    it('enforces CRON_SECRET authentication when configured in environment', async () => {
      const originalSecret = process.env.CRON_SECRET;
      process.env.CRON_SECRET = 'super-secret-test-cron-token-2026';

      try {
        // 1. Sin token -> 401
        const resUnauth = await request(app).get('/api/notifications/cron/send-payment-reminders');
        expect(resUnauth.status).toBe(401);

        // 2. Con token Bearer correcto -> 200
        const resAuth = await request(app)
          .get('/api/notifications/cron/send-payment-reminders?dayOverride=11')
          .set('Authorization', 'Bearer super-secret-test-cron-token-2026');
        expect(resAuth.status).toBe(200);
      } finally {
        process.env.CRON_SECRET = originalSecret;
      }
    });
  });

  describe('Diagnostics & Subject Sanitization', () => {
    it('normalizes VAPID_SUBJECT adding mailto: automatically and stripping quotes/spaces', () => {
      expect(normalizeVapidSubject('camilamanita3@gmail.com')).toBe('mailto:camilamanita3@gmail.com');
      expect(normalizeVapidSubject(' "camilamanita3@gmail.com" ')).toBe('mailto:camilamanita3@gmail.com');
      expect(normalizeVapidSubject('mailto:test@vulpiare.com')).toBe('mailto:test@vulpiare.com');
      expect(normalizeVapidSubject('')).toBe('mailto:soporte@vulpiare.com');
    });

    it('GET /api/notifications/status returns diagnostic status without exposing private key', async () => {
      const res = await request(app).get('/api/notifications/status');
      expect(res.status).toBe(200);
      expect(res.body.webPushModuleLoaded).toBe(true);
      expect(res.body.vapidReady).toBe(true);
      expect(res.body.hasPublicKey).toBe(true);
      expect(res.body.hasPrivateKey).toBe(true);
      expect(typeof res.body.totalSubscriptions).toBe('number');
      expect(res.body.privateKey).toBeUndefined();
    });

    it('POST /api/notifications/test-push requires SuperAdmin authentication', async () => {
      const res = await request(app).post('/api/notifications/test-push').send({ dni: '58282301' });
      expect(res.status).toBe(401);
    });
  });
});
