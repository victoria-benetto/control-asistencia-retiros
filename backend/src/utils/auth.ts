import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

export type AuthRole = 'SUPER_ADMIN' | 'ADMIN' | 'PARENT';

export interface AuthTokenPayload {
  sub: string;
  role: AuthRole;
  dni: string;
  fullName?: string;
  studentId?: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthTokenPayload;
}

const DEFAULT_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 días

function getJwtSecret(): string {
  const configured = (process.env.JWT_SECRET || '').trim();
  if (configured) return configured;

  // Derivación estable desde VAPID_PRIVATE_KEY si JWT_SECRET aún no fue cargado en el entorno
  const vapidSeed = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (vapidSeed) {
    return crypto.createHash('sha256').update(`vulpiare-jwt:${vapidSeed}`).digest('hex');
  }

  if (process.env.VERCEL === '1' && process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET no configurado en producción.');
  }

  return 'vulpiare-dev-local-jwt-secret-change-in-production-2026';
}

const SCRYPT_PREFIX = 'scrypt$';
const SCRYPT_KEYLEN = 64;

/**
 * Genera un hash seguro con salt aleatorio usando crypto.scryptSync (nativo de Node.js).
 */
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, SCRYPT_KEYLEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function isPasswordHashed(value?: string | null): boolean {
  return typeof value === 'string' && value.startsWith(SCRYPT_PREFIX);
}

/**
 * Verifica una contraseña contra un hash scrypt$ o (compatibilidad retroactiva) texto plano legacy.
 */
export function verifyPassword(plain: string, stored: string): boolean {
  if (!plain || !stored) return false;
  if (isPasswordHashed(stored)) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, storedHex] = parts;
    if (!salt || !storedHex) return false;
    try {
      const derived = crypto.scryptSync(String(plain), salt, SCRYPT_KEYLEN);
      const expected = Buffer.from(storedHex, 'hex');
      if (derived.length !== expected.length) {
        crypto.timingSafeEqual(derived, derived);
        return false;
      }
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  return safeStringEqual(plain, stored);
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

/**
 * Comparación en tiempo constante para contraseñas, firmas y secretos.
 */
export function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) {
    // Ejecutar comparación dummy para mantener tiempo uniforme
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Firma un JWT estándar RFC 7519 (HS256) con expiración.
 */
export function signAuthToken(
  claims: Omit<AuthTokenPayload, 'iat' | 'exp'>,
  ttlSeconds: number = DEFAULT_TOKEN_TTL_SECONDS
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: AuthTokenPayload = {
    ...claims,
    iat: now,
    exp: now + ttlSeconds,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(signingInput)
    .digest();

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/**
 * Verifica firma HMAC-SHA256, algoritmo estricto (bloquea alg:none) y expiración del JWT.
 */
export function verifyAuthToken(token: string): AuthTokenPayload | null {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const headerBuf = base64UrlDecode(encodedHeader);
  const payloadBuf = base64UrlDecode(encodedPayload);
  const sigBuf = base64UrlDecode(encodedSignature);
  if (!headerBuf || !payloadBuf || !sigBuf) return null;

  try {
    const header = JSON.parse(headerBuf.toString('utf8'));
    if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const expectedSig = crypto
      .createHmac('sha256', getJwtSecret())
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest();

    if (sigBuf.length !== expectedSig.length || !crypto.timingSafeEqual(sigBuf, expectedSig)) {
      return null;
    }

    const payload = JSON.parse(payloadBuf.toString('utf8')) as AuthTokenPayload;
    if (!payload || !payload.sub || !payload.role || !payload.dni || typeof payload.exp !== 'number') {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Middleware: requiere cualquier JWT válido (SUPER_ADMIN, ADMIN o PARENT).
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Acceso no autorizado. Se requiere token de sesión.' });
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Sesión inválida o expirada. Volvé a iniciar sesión.' });
  }
  req.auth = payload;
  return next();
}

/**
 * Middleware fail-closed: requiere JWT válido con rol SUPER_ADMIN.
 * No acepta headers suplantables (como x-user-dni) ni bypass ante errores de DB.
 */
export function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Acceso no autorizado. Se requiere sesión de Super Administradora.' });
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Token inválido o expirado. Volvé a iniciar sesión.' });
  }
  if (payload.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ error: 'Acceso denegado. Solamente Victoria puede realizar esta acción.' });
  }
  req.auth = payload;
  return next();
}

/**
 * Middleware fail-closed: requiere JWT válido con rol ADMIN o SUPER_ADMIN.
 */
export function requireAdminOrSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Acceso no autorizado. Se requiere sesión docente.' });
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Token inválido o expirado. Volvé a iniciar sesión.' });
  }
  if (payload.role !== 'ADMIN' && payload.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ error: 'Acceso denegado. Se requieren permisos docentes.' });
  }
  req.auth = payload;
  return next();
}

/**
 * Valida propiedad de recursos de una alumna (anti-IDOR):
 * SUPER_ADMIN y ADMIN pueden acceder a cualquier alumna;
 * PARENT únicamente a su propia alumna (auth.studentId === studentId).
 */
export function canAccessStudent(auth: AuthTokenPayload | undefined, studentId: string): boolean {
  if (!auth || !studentId) return false;
  if (auth.role === 'SUPER_ADMIN' || auth.role === 'ADMIN') return true;
  if (auth.role === 'PARENT') {
    const ownId = auth.studentId || auth.sub;
    return ownId === studentId;
  }
  return false;
}

// =========================================================================
// Rate Limiter en memoria para /api/auth/login (anti fuerza bruta / enumeración)
// =========================================================================

interface RateLimitEntry {
  failedCount: number;
  totalCount: number;
  windowStart: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const MAX_FAILED_LOGIN_ATTEMPTS = 15;
const MAX_TOTAL_LOGIN_ATTEMPTS = 100;
const loginAttemptsByIp = new Map<string, RateLimitEntry>();

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function getOrResetEntry(ip: string, now: number): RateLimitEntry {
  const existing = loginAttemptsByIp.get(ip);
  if (!existing || now - existing.windowStart >= LOGIN_WINDOW_MS) {
    const fresh: RateLimitEntry = { failedCount: 0, totalCount: 0, windowStart: now };
    loginAttemptsByIp.set(ip, fresh);
    return fresh;
  }
  return existing;
}

export function loginRateLimiter(req: Request, res: Response, next: NextFunction) {
  if (process.env.NODE_ENV === 'test' && req.headers['x-enforce-rate-limit'] !== '1') {
    return next();
  }

  const now = Date.now();
  const ip = getClientIp(req);
  const entry = getOrResetEntry(ip, now);

  if (entry.failedCount >= MAX_FAILED_LOGIN_ATTEMPTS || entry.totalCount >= MAX_TOTAL_LOGIN_ATTEMPTS) {
    const retryAfterSec = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - entry.windowStart)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: 'Demasiados intentos de ingreso. Por seguridad, esperá unos minutos e intentá nuevamente.',
    });
  }

  entry.totalCount += 1;

  // Limpieza oportunista para evitar crecimiento infinito del Map
  if (loginAttemptsByIp.size > 2000) {
    for (const [k, v] of loginAttemptsByIp.entries()) {
      if (now - v.windowStart >= LOGIN_WINDOW_MS) {
        loginAttemptsByIp.delete(k);
      }
    }
  }

  return next();
}

export function recordFailedLoginAttempt(req: Request): void {
  const now = Date.now();
  const ip = getClientIp(req);
  const entry = getOrResetEntry(ip, now);
  entry.failedCount += 1;
}

export function clearFailedLoginAttempts(req: Request): void {
  const ip = getClientIp(req);
  const existing = loginAttemptsByIp.get(ip);
  if (existing) {
    existing.failedCount = 0;
  }
}

export function resetLoginRateLimiter(): void {
  loginAttemptsByIp.clear();
}

/**
 * Cabeceras HTTP de seguridad estándar (OWASP) sin dependencias externas.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return next();
}
