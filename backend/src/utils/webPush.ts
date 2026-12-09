import { prisma } from './prisma';

let isVapidConfigured = false;
let webpushModule: any = null;
let webPushLoadError: string | null = null;
let lastVapidError: string | null = null;

const DEFAULT_VAPID_SUBJECT = 'mailto:soporte@vulpiare.com';

function sanitizeEnvValue(val?: string): string {
  if (!val) return '';
  return val.trim().replace(/^["']+|["']+$/g, '').trim();
}

export function normalizeVapidSubject(raw?: string): string {
  const cleaned = sanitizeEnvValue(raw);
  if (!cleaned) return DEFAULT_VAPID_SUBJECT;
  if (cleaned.startsWith('mailto:') || cleaned.startsWith('https://')) {
    return cleaned;
  }
  if (cleaned.includes('@') && !cleaned.includes(' ')) {
    return `mailto:${cleaned}`;
  }
  return DEFAULT_VAPID_SUBJECT;
}

function getWebPush() {
  if (webpushModule) return webpushModule;
  try {
    webpushModule = require('web-push');
    webPushLoadError = null;
    return webpushModule;
  } catch (err: any) {
    webPushLoadError = err?.message || String(err);
    console.warn('⚠️ Módulo web-push no disponible en este entorno:', err);
    return null;
  }
}

export function configureVapid(): boolean {
  if (isVapidConfigured) return true;

  const wp = getWebPush();
  if (!wp) {
    lastVapidError = webPushLoadError || 'Módulo web-push no disponible';
    return false;
  }

  const publicKey = sanitizeEnvValue(process.env.VAPID_PUBLIC_KEY);
  const privateKey = sanitizeEnvValue(process.env.VAPID_PRIVATE_KEY);
  const subject = normalizeVapidSubject(process.env.VAPID_SUBJECT);

  if (!publicKey || !privateKey) {
    lastVapidError = !publicKey && !privateKey
      ? 'Faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en las variables de entorno'
      : !publicKey
        ? 'Falta VAPID_PUBLIC_KEY en las variables de entorno'
        : 'Falta VAPID_PRIVATE_KEY en las variables de entorno';
    return false;
  }

  try {
    wp.setVapidDetails(subject, publicKey, privateKey);
    isVapidConfigured = true;
    lastVapidError = null;
    return true;
  } catch (err: any) {
    lastVapidError = err?.message || String(err);
    console.error('❌ Error al configurar VAPID en web-push:', err);
    return false;
  }
}

export function getVapidPublicKey(): string {
  return sanitizeEnvValue(process.env.VAPID_PUBLIC_KEY);
}

export function getWebPushStatus() {
  const wp = getWebPush();
  const ready = configureVapid();
  const publicKey = sanitizeEnvValue(process.env.VAPID_PUBLIC_KEY);
  const privateKey = sanitizeEnvValue(process.env.VAPID_PRIVATE_KEY);
  const subject = normalizeVapidSubject(process.env.VAPID_SUBJECT);

  return {
    webPushModuleLoaded: Boolean(wp),
    hasPublicKey: Boolean(publicKey),
    publicKeyLength: publicKey.length,
    hasPrivateKey: Boolean(privateKey),
    privateKeyLength: privateKey.length,
    subjectNormalized: subject,
    vapidReady: ready,
    error: ready ? null : (lastVapidError || webPushLoadError),
  };
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  badge?: string;
  icon?: string;
  tag?: string;
  data?: Record<string, any>;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSendResult {
  total: number;
  sent: number;
  failed: number;
  pruned: number;
  errors?: string[];
}

/**
 * Envía una notificación Web Push a una lista ya cargada de suscripciones.
 * Si un endpoint responde con 410/404/401/403, se remueve automáticamente de la base de datos.
 */
export async function sendPushToSubscriptions(
  subscriptions: StoredPushSubscription[],
  payload: PushPayload
): Promise<PushSendResult> {
  const wp = getWebPush();
  if (!wp || !configureVapid()) {
    return {
      total: subscriptions.length,
      sent: 0,
      failed: subscriptions.length,
      pruned: 0,
      errors: [lastVapidError || webPushLoadError || 'VAPID no configurado'],
    };
  }

  if (!subscriptions || subscriptions.length === 0) {
    return { total: 0, sent: 0, failed: 0, pruned: 0 };
  }

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  const errors: string[] = [];

  const payloadString = JSON.stringify({
    title: payload.title,
    body: payload.body,
    icon: payload.icon || '/vulpiare_logo.png',
    badge: payload.badge || '/notification-badge.png',
    url: payload.url || '/',
    tag: payload.tag || 'vulpiare-notification',
    data: payload.data || {},
  });

  await Promise.all(
    subscriptions.map(async (sub) => {
      const pushSub = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      };

      try {
        await wp.sendNotification(pushSub, payloadString);
        sent++;
      } catch (err: any) {
        failed++;
        const statusCode = err?.statusCode;
        const msg = err?.body || err?.message || String(err);
        errors.push(`HTTP ${statusCode || 'ERR'}: ${msg}`);

        if (statusCode === 410 || statusCode === 404 || statusCode === 401 || statusCode === 403) {
          // Suscripción caducada, no autorizada o desfasada de clave VAPID: limpiar de la base de datos
          try {
            await prisma.pushSubscription.delete({
              where: { id: sub.id },
            });
            pruned++;
          } catch (delErr) {
            console.warn('No se pudo eliminar suscripción expirada:', delErr);
          }
        } else {
          console.error(`Error al enviar push a sub ${sub.id}:`, msg);
        }
      }
    })
  );

  return {
    total: subscriptions.length,
    sent,
    failed,
    pruned,
    ...(errors.length > 0 ? { errors } : {}),
  };
}

/**
 * Envía una notificación Web Push a todas las suscripciones activas de una alumna.
 */
export async function sendPushToStudent(studentId: string, payload: PushPayload): Promise<PushSendResult> {
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { studentId },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });

  if (!subscriptions || subscriptions.length === 0) {
    return { total: 0, sent: 0, failed: 0, pruned: 0 };
  }

  return sendPushToSubscriptions(subscriptions, payload);
}
