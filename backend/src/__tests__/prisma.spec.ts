import { describe, it, expect } from 'vitest';
import { sanitizeDatabaseUrl } from '../utils/prisma';

describe('Prisma DATABASE_URL Sanitizer Tests (Regression for Bug 3db28a3)', () => {
  it('should auto-append tenant identifier when SUPABASE_PROJECT_REF is configured', () => {
    const prevRef = process.env.SUPABASE_PROJECT_REF;
    try {
      process.env.SUPABASE_PROJECT_REF = 'demo-project-ref';
      const rawUrl = 'postgresql://postgres:Password123@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true';
      const sanitized = sanitizeDatabaseUrl(rawUrl);
      expect(sanitized).toContain('postgres.demo-project-ref:Password123@aws-0-sa-east-1.pooler.supabase.com:6543/postgres');
    } finally {
      if (prevRef === undefined) delete process.env.SUPABASE_PROJECT_REF;
      else process.env.SUPABASE_PROJECT_REF = prevRef;
    }
  });

  it('should not alter URL if tenant identifier is already present', () => {
    const prevRef = process.env.SUPABASE_PROJECT_REF;
    try {
      process.env.SUPABASE_PROJECT_REF = 'demo-project-ref';
      const correctUrl = 'postgresql://postgres.demo-project-ref:Password123@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true';
      const sanitized = sanitizeDatabaseUrl(correctUrl);
      expect(sanitized).toBe(correctUrl);
    } finally {
      if (prevRef === undefined) delete process.env.SUPABASE_PROJECT_REF;
      else process.env.SUPABASE_PROJECT_REF = prevRef;
    }
  });

  it('should handle undefined or empty URL gracefully with env fallback', () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevRef = process.env.SUPABASE_PROJECT_REF;
    try {
      process.env.SUPABASE_PROJECT_REF = 'demo-project-ref';
      process.env.DATABASE_URL = 'postgresql://postgres:Password123@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true';
      expect(sanitizeDatabaseUrl('')).toContain('demo-project-ref');
      expect(sanitizeDatabaseUrl(undefined as any)).toContain('demo-project-ref');

      process.env.DATABASE_URL = '';
      expect(sanitizeDatabaseUrl('')).toBe('');
      expect(sanitizeDatabaseUrl(undefined as any)).toBe('');
    } finally {
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
      if (prevRef === undefined) delete process.env.SUPABASE_PROJECT_REF;
      else process.env.SUPABASE_PROJECT_REF = prevRef;
    }
  });
});
