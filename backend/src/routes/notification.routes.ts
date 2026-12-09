import { Router, Request, Response } from 'express';
import { prisma } from '../utils/prisma';
import {
  AuthenticatedRequest,
  requireAuth,
  requireSuperAdmin,
  canAccessStudent,
  safeStringEqual,
} from '../utils/auth';
import { getVapidPublicKey, getWebPushStatus, sendPushToStudent } from '../utils/webPush';
import { runPaymentRemindersCron, getArgentinaDate } from '../utils/paymentReminderCron';

const router = Router();

/**
 * @swagger
 * /api/notifications/status:
 *   get:
 *     summary: Diagnóstico de estado de configuración Web Push (sin exponer secretos)
 *     tags: [Notifications]
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const pushStatus = getWebPushStatus();
    const totalSubscriptions = await prisma.pushSubscription.count().catch(() => 0);
    const totalAdminSubscriptions = await prisma.adminPushSubscription.count().catch(() => 0);
    const argDate = getArgentinaDate();

    return res.json({
      ...pushStatus,
      totalSubscriptions,
      totalAdminSubscriptions,
      argentinaDate: argDate,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Error al consultar el estado de notificaciones',
      details: err?.message || String(err),
    });
  }
});

/**
 * @swagger
 * /api/notifications/test-push:
 *   post:
 *     summary: Envía una notificación Push de prueba a los dispositivos de una alumna (Solo SuperAdmin)
 *     tags: [Notifications]
 */
router.post('/test-push', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { studentId, dni } = req.body || {};
    if (!studentId && !dni) {
      return res.status(400).json({ error: 'Debés indicar studentId o dni de la alumna' });
    }

    const student = studentId
      ? await prisma.student.findUnique({ where: { id: String(studentId) } })
      : await prisma.student.findUnique({ where: { dni: String(dni).trim() } });

    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada' });
    }

    const result = await sendPushToStudent(student.id, {
      title: '💜 Prueba de Notificación - Vulpiare',
      body: `¡Hola! Esta es una notificación de prueba para ${student.firstName} ${student.lastName}.`,
      url: '/',
      tag: `vulpiare-test-${Date.now()}`,
    });

    return res.json({
      success: result.sent > 0,
      student: { id: student.id, name: `${student.firstName} ${student.lastName}`, dni: student.dni },
      status: getWebPushStatus(),
      result,
    });
  } catch (err: any) {
    console.error('Error al enviar notificación de prueba:', err);
    return res.status(500).json({
      error: 'Error interno al enviar la notificación de prueba',
      details: err?.message || String(err),
    });
  }
});

/**
 * @swagger
 * /api/notifications/vapid-public-key:
 *   get:
 *     summary: Obtiene la clave pública VAPID para suscripción Web Push
 *     tags: [Notifications]
 *     responses:
 *       200:
 *         description: Clave pública VAPID
 */
router.get('/vapid-public-key', (_req: Request, res: Response) => {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return res.status(503).json({
      error: 'Servicio de notificaciones Push no configurado (falta VAPID_PUBLIC_KEY)',
    });
  }
  return res.json({ publicKey });
});

/**
 * @swagger
 * /api/notifications/subscribe:
 *   post:
 *     summary: Registra o actualiza la suscripción Web Push de un dispositivo de una alumna
 *     tags: [Notifications]
 */
router.post('/subscribe', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { studentId, subscription, userAgent } = req.body;

    if (!studentId || typeof studentId !== 'string') {
      return res.status(400).json({ error: 'studentId es obligatorio' });
    }

    if (!canAccessStudent(req.auth, studentId)) {
      return res.status(403).json({ error: 'Acceso denegado. No tenés permiso para suscribir notificaciones de esta alumna.' });
    }

    if (!subscription || !subscription.endpoint || !subscription.keys || !subscription.keys.p256dh || !subscription.keys.auth) {
      return res.status(400).json({ error: 'Objeto de suscripción Web Push inválido o incompleto' });
    }

    // Verificar existencia de la alumna
    const student = await prisma.student.findUnique({
      where: { id: studentId },
    });

    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada' });
    }

    const endpoint = subscription.endpoint;
    const p256dh = subscription.keys.p256dh;
    const auth = subscription.keys.auth;

    // Upsert para actualizar si el mismo endpoint ya estaba registrado
    const saved = await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        studentId,
        p256dh,
        auth,
        userAgent: userAgent || null,
        updatedAt: new Date(),
      },
      create: {
        studentId,
        endpoint,
        p256dh,
        auth,
        userAgent: userAgent || null,
      },
    });

    return res.json({
      success: true,
      message: 'Suscripción Web Push registrada con éxito',
      id: saved.id,
    });
  } catch (err: any) {
    console.error('Error al registrar suscripción Web Push:', err);
    return res.status(500).json({
      error: 'Error interno al registrar la suscripción',
      details: err?.message || String(err),
    });
  }
});

/**
 * @swagger
 * /api/notifications/unsubscribe:
 *   post:
 *     summary: Elimina una suscripción Web Push por su endpoint
 *     tags: [Notifications]
 */
router.post('/unsubscribe', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { endpoint } = req.body;

    if (!endpoint || typeof endpoint !== 'string') {
      return res.status(400).json({ error: 'endpoint es obligatorio' });
    }

    const whereCondition: any = { endpoint };
    if (req.auth?.role === 'PARENT') {
      whereCondition.studentId = req.auth.studentId || req.auth.sub;
    }

    await prisma.pushSubscription.deleteMany({
      where: whereCondition,
    });

    return res.json({
      success: true,
      message: 'Suscripción Web Push eliminada con éxito',
    });
  } catch (err: any) {
    console.error('Error al eliminar suscripción Web Push:', err);
    return res.status(500).json({
      error: 'Error interno al eliminar la suscripción',
      details: err?.message || String(err),
    });
  }
});

/**
 * @swagger
 * /api/notifications/admin/subscribe:
 *   post:
 *     summary: Registra o actualiza la suscripción Web Push de un dispositivo de Super Admin (Solo Victoria)
 *     tags: [Notifications]
 */
router.post('/admin/subscribe', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { subscription, userAgent } = req.body || {};
    const adminId = req.auth?.sub;

    if (!adminId) {
      return res.status(401).json({ error: 'Sesión de Super Administradora inválida' });
    }

    if (!subscription || !subscription.endpoint || !subscription.keys || !subscription.keys.p256dh || !subscription.keys.auth) {
      return res.status(400).json({ error: 'Objeto de suscripción Web Push inválido o incompleto' });
    }

    const admin = await prisma.adminUser.findUnique({
      where: { id: adminId },
      select: { id: true, role: true },
    });

    if (!admin || admin.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Acceso denegado. Solamente Super Admin puede suscribirse a estas alertas.' });
    }

    const endpoint = String(subscription.endpoint);
    const p256dh = String(subscription.keys.p256dh);
    const auth = String(subscription.keys.auth);

    const saved = await prisma.adminPushSubscription.upsert({
      where: { endpoint },
      update: {
        adminId: admin.id,
        p256dh,
        auth,
        userAgent: userAgent || null,
        updatedAt: new Date(),
      },
      create: {
        adminId: admin.id,
        endpoint,
        p256dh,
        auth,
        userAgent: userAgent || null,
      },
    });

    return res.json({
      success: true,
      message: 'Suscripción Web Push de Super Admin registrada con éxito',
      id: saved.id,
    });
  } catch (err: any) {
    console.error('Error al registrar suscripción Web Push de Super Admin:', err);
    return res.status(500).json({
      error: 'Error interno al registrar la suscripción de Super Admin',
      details: err?.message || String(err),
    });
  }
});

/**
 * @swagger
 * /api/notifications/admin/unsubscribe:
 *   post:
 *     summary: Elimina una suscripción Web Push de Super Admin por su endpoint
 *     tags: [Notifications]
 */
router.post('/admin/unsubscribe', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { endpoint } = req.body || {};
    const adminId = req.auth?.sub;

    if (!endpoint || typeof endpoint !== 'string') {
      return res.status(400).json({ error: 'endpoint es obligatorio' });
    }

    await prisma.adminPushSubscription.deleteMany({
      where: {
        endpoint,
        ...(adminId ? { adminId } : {}),
      },
    });

    return res.json({
      success: true,
      message: 'Suscripción Web Push de Super Admin eliminada con éxito',
    });
  } catch (err: any) {
    console.error('Error al eliminar suscripción Web Push de Super Admin:', err);
    return res.status(500).json({
      error: 'Error interno al eliminar la suscripción de Super Admin',
      details: err?.message || String(err),
    });
  }
});

/**
 * Valida la autorización para ejecutar el Cron de recordatorios.
 * Soporta Header Authorization: Bearer <CRON_SECRET> o Header x-cron-secret.
 */
function verifyCronAuth(req: Request): boolean {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) return true; // Si no hay secreto configurado, mantener compatibilidad con cron existente

  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const xSecret = typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';

  if (authHeader && safeStringEqual(authHeader, `Bearer ${secret}`)) return true;
  if (xSecret && safeStringEqual(xSecret, secret)) return true;

  return false;
}

/**
 * Endpoint de ejecución programada (Vercel Cron / Scheduler).
 * Se ejecuta los días 9, 10, 15, 20 y 25 a las 10:00 AM hora argentina.
 * Soporta GET (estándar de Vercel Cron) y POST (invocaciones manuales / API).
 */
const handleCronReminders = async (req: Request, res: Response) => {
  if (!verifyCronAuth(req)) {
    return res.status(401).json({ error: 'No autorizado para ejecutar el cron de recordatorios' });
  }

  try {
    const rawDay = req.query.dayOverride ?? req.body?.dayOverride;
    const dayOverride = rawDay !== undefined ? parseInt(String(rawDay), 10) : undefined;

    const monthOverride = (req.query.monthOverride as string) || req.body?.monthOverride;
    const force = req.query.force === 'true' || req.body?.force === true;

    const result = await runPaymentRemindersCron({
      dayOverride,
      monthOverride,
      force,
    });

    return res.json(result);
  } catch (err: any) {
    console.error('Error al ejecutar cron de recordatorios de pago:', err);
    return res.status(500).json({
      error: 'Error interno al despachar recordatorios de pago',
      details: err?.message || String(err),
    });
  }
};

router.get('/cron/send-payment-reminders', handleCronReminders);
router.post('/cron/send-payment-reminders', handleCronReminders);

export default router;
