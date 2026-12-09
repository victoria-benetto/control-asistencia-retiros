import { describe, it, expect, afterAll, vi } from 'vitest';
import request from 'supertest';
import app from '../index';
import { prisma } from '../utils/prisma';
import * as webPushUtils from '../utils/webPush';
import {
  normalizeVapidSubject,
  buildMakeupRequestAdminPushPayload,
  buildMakeupCancelAdminPushPayload,
} from '../utils/webPush';
import { signAuthToken } from '../utils/auth';

const superAdminAuth = `Bearer ${signAuthToken({
  sub: 'super-admin-test-id',
  role: 'SUPER_ADMIN',
  dni: '90000001',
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

  describe('SuperAdmin Makeup Class Push Alerts (Solo Victoria)', () => {
    const adminEndpoint = 'https://fcm.googleapis.com/fcm/send/superadmin-test-' + Date.now();

    afterAll(async () => {
      try {
        await prisma.adminPushSubscription.deleteMany({
          where: { endpoint: adminEndpoint },
        });
      } catch {
        // ignore
      }
    });

    it('builds clear makeup booking and cancellation payloads with student name, date and shift hs.', () => {
      const bookingPayload = buildMakeupRequestAdminPushPayload({
        recordId: 'rec-123',
        studentFirstName: 'Sofía',
        studentLastName: 'Pérez',
        date: '2026-12-10',
        shift: 'Martes y Jueves de 16 a 18',
      });
      expect(bookingPayload.title).toContain('Nuevo recuperatorio');
      expect(bookingPayload.body).toContain('Sofía Pérez');
      expect(bookingPayload.body).toContain('10/12');
      expect(bookingPayload.body).toContain('Martes y Jueves de 16 a 18 hs.');
      expect(bookingPayload.body).not.toContain('hs..');
      expect(bookingPayload.tag).toBe('vulpiare-makeup-rec-123');

      const cancelPayload = buildMakeupCancelAdminPushPayload({
        recordId: 'rec-123',
        studentFirstName: 'Sofía',
        studentLastName: 'Pérez',
        date: '2026-12-10',
        shift: 'Martes y Jueves de 16 a 18',
      });
      expect(cancelPayload.title).toContain('Recuperatorio cancelado');
      expect(cancelPayload.body).toContain('Sofía Pérez');
      expect(cancelPayload.body).toContain('10/12');
      expect(cancelPayload.body).toContain('Martes y Jueves de 16 a 18 hs.');
      expect(cancelPayload.tag).toBe('vulpiare-makeup-cancel-rec-123');
    });

    it('allows SUPER_ADMIN to subscribe and unsubscribe device, and blocks regular ADMIN/PARENT', async () => {
      const superAdmin = await prisma.adminUser.findFirst({ where: { role: 'SUPER_ADMIN' } });
      expect(superAdmin).toBeDefined();

      const realSuperAdminAuth = `Bearer ${signAuthToken({
        sub: superAdmin!.id,
        role: 'SUPER_ADMIN',
        dni: superAdmin!.dni,
        fullName: superAdmin!.fullName,
      })}`;

      const regularAdminAuth = `Bearer ${signAuthToken({
        sub: 'regular-teacher-id',
        role: 'ADMIN',
        dni: '90000099',
        fullName: 'Profe Común',
      })}`;

      // Profe regular no puede suscribirse a alertas exclusivas de Super Admin
      const forbiddenRes = await request(app)
        .post('/api/notifications/admin/subscribe')
        .set('Authorization', regularAdminAuth)
        .send({
          subscription: {
            endpoint: adminEndpoint,
            keys: { p256dh: 'abc', auth: '123' },
          },
        });
      expect(forbiddenRes.status).toBe(403);

      // Super Admin sí puede suscribirse y actualizar
      const subRes = await request(app)
        .post('/api/notifications/admin/subscribe')
        .set('Authorization', realSuperAdminAuth)
        .send({
          subscription: {
            endpoint: adminEndpoint,
            keys: {
              p256dh: 'BNcRdreALRFXTkOOUHK18WK25ypqS9DaYtsqtxQVryZRe4TyurPeUVZ0qtEZbGoSZigWChGFrY96Va0rSdkAZuA=',
              auth: 'SUPER_ADMIN_AUTH==',
            },
          },
          userAgent: 'Vitest SuperAdmin Android PWA',
        });
      expect(subRes.status).toBe(200);
      expect(subRes.body.success).toBe(true);

      const stored = await prisma.adminPushSubscription.findUnique({
        where: { endpoint: adminEndpoint },
      });
      expect(stored).toBeDefined();
      expect(stored?.adminId).toBe(superAdmin!.id);

      const statusRes = await request(app).get('/api/notifications/status');
      expect(statusRes.status).toBe(200);
      expect(typeof statusRes.body.totalAdminSubscriptions).toBe('number');
      expect(statusRes.body.totalAdminSubscriptions).toBeGreaterThanOrEqual(1);

      // Desuscribir limpiamente
      const unsubRes = await request(app)
        .post('/api/notifications/admin/unsubscribe')
        .set('Authorization', realSuperAdminAuth)
        .send({ endpoint: adminEndpoint });
      expect(unsubRes.status).toBe(200);
      expect(unsubRes.body.success).toBe(true);

      const deleted = await prisma.adminPushSubscription.findUnique({
        where: { endpoint: adminEndpoint },
      });
      expect(deleted).toBeNull();
    });

    it('triggers sendPushToSuperAdmins when a student books and cancels a makeup class', async () => {
      const spy = vi.spyOn(webPushUtils, 'sendPushToSuperAdmins').mockResolvedValue({
        total: 1,
        sent: 1,
        failed: 0,
        pruned: 0,
      });

      const testDni = `98${Date.now().toString().slice(-6)}`;
      const student = await prisma.student.create({
        data: {
          firstName: 'Lucía',
          lastName: 'RecuperoTest',
          dni: testDni,
          shift: 'Lunes y miércoles de 8 a 10',
          status: 'ACTIVE',
        },
      });

      const today = new Date();
      const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
      const absenceDate = yesterday.toISOString().split('T')[0];
      const makeupDate = '2099-05-14'; // Jueves lejano en el futuro
      const makeupShift = 'Martes y Jueves de 16 a 18';

      const parentToken = `Bearer ${signAuthToken({
        sub: student.id,
        role: 'PARENT',
        dni: student.dni,
        studentId: student.id,
      })}`;

      try {
        await prisma.attendanceRecord.create({
          data: {
            studentId: student.id,
            date: absenceDate,
            shift: student.shift,
            status: 'ABSENT',
            isMakeup: false,
          },
        });

        // 1. Alumna agenda recuperatorio -> dispara notificación solo a Super Admin
        const bookRes = await request(app)
          .post('/api/attendance/makeup-request')
          .set('Authorization', parentToken)
          .send({
            studentId: student.id,
            date: makeupDate,
            shift: makeupShift,
          });
        expect(bookRes.status).toBe(201);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            title: expect.stringContaining('Nuevo recuperatorio'),
            body: expect.stringContaining('Lucía RecuperoTest'),
          })
        );
        expect(spy.mock.calls[0][0].body).toContain('Martes y Jueves de 16 a 18 hs.');

        // 2. Alumna cancela el recuperatorio -> dispara notificación de cancelación solo a Super Admin
        const cancelRes = await request(app)
          .delete(`/api/attendance/makeup-request/${bookRes.body.id}`)
          .set('Authorization', parentToken);
        expect(cancelRes.status).toBe(200);
        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            title: expect.stringContaining('Recuperatorio cancelado'),
            body: expect.stringContaining('Lucía RecuperoTest'),
          })
        );
        expect(spy.mock.calls[1][0].body).toContain('Martes y Jueves de 16 a 18 hs.');
      } finally {
        spy.mockRestore();
        await prisma.attendanceRecord.deleteMany({ where: { studentId: student.id } });
        await prisma.student.delete({ where: { id: student.id } }).catch(() => {});
      }
    });
  });
});
