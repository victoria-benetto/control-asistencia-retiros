import { fileURLToPath } from 'node:url';

const DEFAULT_TARGET_URL = 'https://vulpiareasistencias.vercel.app';
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 3_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'VULPIARE-Uptime-Watchdog/1.0',
        'cache-control': 'no-cache',
      },
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      headers: res.headers,
      text,
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runWithRetry(name, fn, attempts = MAX_ATTEMPTS, retryDelayMs = RETRY_DELAY_MS) {
  let lastResult = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const result = await fn();
      if (result.passed) {
        return { name, ...result, attempt };
      }
      lastResult = { name, ...result, attempt };
    } catch (err) {
      const message = err?.name === 'AbortError'
        ? `Timeout tras ${REQUEST_TIMEOUT_MS}ms`
        : (err?.message || String(err));
      lastResult = { name, passed: false, detail: message, latencyMs: 0, attempt };
    }

    if (attempt < attempts) {
      await sleep(retryDelayMs);
    }
  }

  return lastResult;
}

export async function runSmokeChecks({
  baseUrl = DEFAULT_TARGET_URL,
  requireVapid = true,
  attempts = MAX_ATTEMPTS,
  retryDelayMs = RETRY_DELAY_MS,
} = {}) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const checks = [];

  // 1. Frontend SPA HTML
  checks.push(
    await runWithRetry(
      'Frontend SPA (/)',
      async () => {
        const res = await fetchWithTimeout(`${normalizedBase}/`);
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status !== 200) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: `HTTP ${res.status}` };
        }
        if (!contentType.includes('text/html') || !res.text.includes('id="root"')) {
          return {
            passed: false,
            status: res.status,
            latencyMs: res.latencyMs,
            detail: 'HTML inválido o sin contenedor #root',
          };
        }
        return { passed: true, status: res.status, latencyMs: res.latencyMs, detail: 'HTML SPA OK' };
      },
      attempts,
      retryDelayMs
    )
  );

  // 2. PWA Manifest
  checks.push(
    await runWithRetry(
      'PWA Manifest (/manifest.json)',
      async () => {
        const res = await fetchWithTimeout(`${normalizedBase}/manifest.json`);
        if (res.status !== 200) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: `HTTP ${res.status}` };
        }
        const manifest = JSON.parse(res.text);
        if (!manifest?.name && !manifest?.short_name) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: 'Manifest sin nombre' };
        }
        return {
          passed: true,
          status: res.status,
          latencyMs: res.latencyMs,
          detail: manifest.short_name || manifest.name,
        };
      },
      attempts,
      retryDelayMs
    )
  );

  // 3. PWA Service Worker
  checks.push(
    await runWithRetry(
      'PWA Service Worker (/sw.js)',
      async () => {
        const res = await fetchWithTimeout(`${normalizedBase}/sw.js`);
        if (res.status !== 200 || res.text.trim().length === 0) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: `HTTP ${res.status}` };
        }
        return { passed: true, status: res.status, latencyMs: res.latencyMs, detail: 'Service Worker activo' };
      },
      attempts,
      retryDelayMs
    )
  );

  // 4. API Health + DB + Security Headers
  checks.push(
    await runWithRetry(
      'API Health & DB (/api/health)',
      async () => {
        const res = await fetchWithTimeout(`${normalizedBase}/api/health`);
        let body = null;
        try {
          body = JSON.parse(res.text);
        } catch {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: 'Respuesta no JSON' };
        }

        if (res.status !== 200 || body?.status !== 'ok') {
          const errDetail = body?.checks?.database?.error || body?.database_warning || `HTTP ${res.status}`;
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: errDetail };
        }

        if (body?.database_warning) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: body.database_warning };
        }

        if (body?.checks?.database && body.checks.database.ok !== true) {
          return {
            passed: false,
            status: res.status,
            latencyMs: res.latencyMs,
            detail: body.checks.database.error || 'Base de datos degradada',
          };
        }

        if (res.headers.get('x-content-type-options') !== 'nosniff') {
          return {
            passed: false,
            status: res.status,
            latencyMs: res.latencyMs,
            detail: 'Falta header X-Content-Type-Options: nosniff',
          };
        }

        if (res.headers.get('x-powered-by')) {
          return {
            passed: false,
            status: res.status,
            latencyMs: res.latencyMs,
            detail: 'Header X-Powered-By expuesto',
          };
        }

        const dbMs = body?.checks?.database?.latencyMs;
        return {
          passed: true,
          status: res.status,
          latencyMs: res.latencyMs,
          detail: typeof dbMs === 'number' ? `DB OK (${dbMs}ms)` : (body.database || 'DB OK'),
        };
      },
      attempts,
      retryDelayMs
    )
  );

  // 5. Lectura real de Supabase (/api/payments/concepts)
  checks.push(
    await runWithRetry(
      'API Lectura DB (/api/payments/concepts)',
      async () => {
        const res = await fetchWithTimeout(`${normalizedBase}/api/payments/concepts`);
        if (res.status !== 200) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: `HTTP ${res.status}` };
        }
        const data = JSON.parse(res.text);
        if (!Array.isArray(data)) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: 'No devolvió lista JSON' };
        }
        return {
          passed: true,
          status: res.status,
          latencyMs: res.latencyMs,
          detail: `${data.length} conceptos`,
        };
      },
      attempts,
      retryDelayMs
    )
  );

  // 6. Estado Web Push (/api/notifications/status)
  checks.push(
    await runWithRetry(
      'Web Push Status (/api/notifications/status)',
      async () => {
        const res = await fetchWithTimeout(`${normalizedBase}/api/notifications/status`);
        if (res.status !== 200) {
          return { passed: false, status: res.status, latencyMs: res.latencyMs, detail: `HTTP ${res.status}` };
        }
        const data = JSON.parse(res.text);
        if (requireVapid && data?.vapidReady !== true) {
          return {
            passed: false,
            status: res.status,
            latencyMs: res.latencyMs,
            detail: data?.error || 'VAPID no listo en producción',
          };
        }
        return {
          passed: true,
          status: res.status,
          latencyMs: res.latencyMs,
          detail: `vapidReady=${Boolean(data?.vapidReady)}, subs=${data?.totalSubscriptions ?? '?'}`,
        };
      },
      attempts,
      retryDelayMs
    )
  );

  const failed = checks.filter((c) => !c.passed);
  return {
    baseUrl: normalizedBase,
    passed: failed.length === 0,
    checks,
    failed,
  };
}

async function main() {
  const targetUrl = process.argv[2] || process.env.TARGET_URL || DEFAULT_TARGET_URL;
  const requireVapidEnv = process.env.REQUIRE_VAPID;
  const requireVapid = requireVapidEnv !== undefined
    ? requireVapidEnv.toLowerCase() === 'true'
    : targetUrl.includes('vulpiareasistencias.vercel.app');

  console.log(`🔎 Ejecutando Watchdog / Smoke Checks contra: ${targetUrl}`);
  const summary = await runSmokeChecks({ baseUrl: targetUrl, requireVapid });

  for (const check of summary.checks) {
    const icon = check.passed ? '✅' : '❌';
    console.log(
      `${icon} ${check.name} | HTTP ${check.status ?? 'ERR'} | ${check.latencyMs}ms | ${check.detail}`
    );
  }

  if (!summary.passed) {
    console.error(`\n🚨 Fallaron ${summary.failed.length}/${summary.checks.length} verificaciones.`);
    process.exit(1);
  }

  console.log(`\n🟢 Todas las verificaciones (${summary.checks.length}/${summary.checks.length}) pasaron correctamente.`);
}

const isDirectExecution = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectExecution) {
  main().catch((err) => {
    console.error('🚨 Error inesperado en smoke-check:', err);
    process.exit(1);
  });
}
