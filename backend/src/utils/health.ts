import { prisma } from './prisma';
import { getWebPushStatus } from './webPush';

export interface HealthEvaluation {
  httpStatus: 200 | 503;
  body: {
    status: 'ok' | 'degraded';
    service: string;
    database: string;
    checks: {
      database: {
        ok: boolean;
        latencyMs: number;
        error?: string;
      };
      webPush: {
        ready: boolean;
      };
    };
    uptimeSec: number;
    time: string;
  };
}

export interface HealthCheckDeps {
  checkDatabase?: () => Promise<unknown>;
  checkWebPush?: () => { vapidReady: boolean };
  timeoutMs?: number;
  isProduction?: boolean;
}

const DEFAULT_DB_TIMEOUT_MS = 5000;

function sanitizeHealthError(err: unknown, isProduction: boolean): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown database error');
  if (raw.includes('HEALTH_DB_TIMEOUT')) {
    return 'Database health check timed out';
  }
  if (isProduction) {
    return 'Database connectivity check failed';
  }
  // Evitar exponer credenciales o URLs de conexión incluso fuera de producción
  return raw.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('HEALTH_DB_TIMEOUT'));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function evaluateHealth(deps: HealthCheckDeps = {}): Promise<HealthEvaluation> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_DB_TIMEOUT_MS;
  const isProduction = deps.isProduction ?? process.env.NODE_ENV === 'production';
  const checkDatabase =
    deps.checkDatabase ?? (() => prisma.adminUser.findFirst({ select: { id: true } }));
  const checkWebPush = deps.checkWebPush ?? getWebPushStatus;

  let webPushReady = false;
  try {
    webPushReady = Boolean(checkWebPush().vapidReady);
  } catch {
    webPushReady = false;
  }

  const startedAt = Date.now();
  try {
    await withTimeout(Promise.resolve().then(() => checkDatabase()), timeoutMs);
    const latencyMs = Math.max(0, Date.now() - startedAt);

    return {
      httpStatus: 200,
      body: {
        status: 'ok',
        service: 'VULPIARE Asistencia API',
        database: 'Conectado a Supabase',
        checks: {
          database: {
            ok: true,
            latencyMs,
          },
          webPush: {
            ready: webPushReady,
          },
        },
        uptimeSec: Math.round(process.uptime()),
        time: new Date().toISOString(),
      },
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);

    return {
      httpStatus: 503,
      body: {
        status: 'degraded',
        service: 'VULPIARE Asistencia API',
        database: 'Desconectado',
        checks: {
          database: {
            ok: false,
            latencyMs,
            error: sanitizeHealthError(err, isProduction),
          },
          webPush: {
            ready: webPushReady,
          },
        },
        uptimeSec: Math.round(process.uptime()),
        time: new Date().toISOString(),
      },
    };
  }
}
