import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index';
import { evaluateHealth } from '../utils/health';

describe('Health Check Endpoint & Strict Availability Diagnostics', () => {
  describe('evaluateHealth() unit behavior', () => {
    it('returns HTTP 200 and status ok when database connectivity succeeds', async () => {
      const result = await evaluateHealth({
        checkDatabase: async () => ({ id: 'admin-1' }),
        checkWebPush: () => ({ vapidReady: true }),
        isProduction: true,
      });

      expect(result.httpStatus).toBe(200);
      expect(result.body.status).toBe('ok');
      expect(result.body.service).toBe('VULPIARE Asistencia API');
      expect(result.body.checks.database.ok).toBe(true);
      expect(result.body.checks.database.latencyMs).toBeGreaterThanOrEqual(0);
      expect(result.body.checks.database.error).toBeUndefined();
      expect(result.body.checks.webPush.ready).toBe(true);
      expect(typeof result.body.uptimeSec).toBe('number');
      expect(result.body.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('returns HTTP 503 and status degraded when database connectivity fails', async () => {
      const result = await evaluateHealth({
        checkDatabase: async () => {
          throw new Error(
            'Can not connect to postgresql://postgres:supersecret@aws-0-sa-east-1.pooler.supabase.com:6543/postgres'
          );
        },
        checkWebPush: () => ({ vapidReady: true }),
        isProduction: true,
      });

      expect(result.httpStatus).toBe(503);
      expect(result.body.status).toBe('degraded');
      expect(result.body.checks.database.ok).toBe(false);
      expect(result.body.checks.database.error).toBe('Database connectivity check failed');
      expect(JSON.stringify(result.body)).not.toContain('supersecret');
      expect(JSON.stringify(result.body)).not.toContain('pooler.supabase.com');
    });

    it('redacts database credentials in error messages even outside production', async () => {
      const result = await evaluateHealth({
        checkDatabase: async () => {
          throw new Error('Auth failed for postgresql://user:mySecretPass@db.example.com:5432/app');
        },
        checkWebPush: () => ({ vapidReady: false }),
        isProduction: false,
      });

      expect(result.httpStatus).toBe(503);
      expect(result.body.checks.database.error).toContain('postgresql://[REDACTED]');
      expect(result.body.checks.database.error).not.toContain('mySecretPass');
    });

    it('returns HTTP 503 with timeout error if database check hangs past timeoutMs', async () => {
      const result = await evaluateHealth({
        checkDatabase: () => new Promise(() => {}),
        checkWebPush: () => ({ vapidReady: true }),
        timeoutMs: 30,
        isProduction: true,
      });

      expect(result.httpStatus).toBe(503);
      expect(result.body.status).toBe('degraded');
      expect(result.body.checks.database.ok).toBe(false);
      expect(result.body.checks.database.error).toBe('Database health check timed out');
    });

    it('keeps HTTP 200 when database is healthy even if Web Push VAPID is not configured', async () => {
      const result = await evaluateHealth({
        checkDatabase: async () => ({ id: 'admin-1' }),
        checkWebPush: () => ({ vapidReady: false }),
        isProduction: true,
      });

      expect(result.httpStatus).toBe(200);
      expect(result.body.status).toBe('ok');
      expect(result.body.checks.database.ok).toBe(true);
      expect(result.body.checks.webPush.ready).toBe(false);
    });
  });

  describe('GET /api/health HTTP integration', () => {
    it('sets no-store Cache-Control and aligns HTTP status with database check result', async () => {
      const res = await request(app).get('/api/health');

      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.body.service).toBe('VULPIARE Asistencia API');
      expect(typeof res.body.checks?.database?.ok).toBe('boolean');
      expect(typeof res.body.checks?.database?.latencyMs).toBe('number');
      expect(typeof res.body.checks?.webPush?.ready).toBe('boolean');

      if (res.body.checks.database.ok) {
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
      } else {
        expect(res.status).toBe(503);
        expect(res.body.status).toBe('degraded');
      }
    });
  });
});
