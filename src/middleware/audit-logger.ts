import crypto from 'crypto';
import type { NextFunction, Response } from 'express';
import { getOrCreateUser, recordAuditLog } from '../db/queries.ts';
import type { AuthRequest } from './auth.ts';

const SENSITIVE_FIELD_PATTERNS = [
  'password',
  'passcode',
  'token',
  'secret',
  'authorization',
  'cookie',
  'otp',
  'mobile',
  'phone',
  'email',
  'address',
  'medical',
  'bank',
  'ifsc',
  'aadhaar',
  'pan',
  'gstin',
];

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_FIELD_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function sanitizeAuditPayload(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined) return input;
  if (depth > 3) return '[TRUNCATED]';

  if (Array.isArray(input)) {
    return input.slice(0, 20).map((item) => sanitizeAuditPayload(item, depth + 1));
  }

  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeAuditPayload(val, depth + 1);
      }
    }
    return out;
  }

  if (typeof input === 'string' && input.length > 256) {
    return `${input.slice(0, 256)}...[TRUNCATED]`;
  }

  return input;
}

function hashClientIp(ip: string | undefined): string {
  if (!ip) return 'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

function deriveActionName(method: string, path: string): string {
  const cleanPath = path
    .replace(/^\/api\/v1\//, '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'ID')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  return `HTTP_${method.toUpperCase()}_${cleanPath || 'ROOT'}`;
}

function deriveEntityFromPath(path: string): { entityType: string; entityId: string } {
  const segments = path.split('/').filter(Boolean);
  const adminIdx = segments.indexOf('admin');
  const relevant = adminIdx >= 0 ? segments.slice(adminIdx + 1) : segments;
  const entityType = relevant[0] || 'admin_api';
  const uuidMatch = relevant.find((s) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
  );
  return {
    entityType,
    entityId: uuidMatch || relevant.join('/') || 'admin',
  };
}

export function auditAdminRequest(scopePrefix = '/api/v1/admin') {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const startNs = process.hrtime.bigint();
    const requestPath = req.originalUrl.split('?')[0] || req.path;

    res.on('finish', () => {
      const durationMs = Number((process.hrtime.bigint() - startNs) / BigInt(1000000));
      const inferred = deriveEntityFromPath(requestPath);

      const action =
        typeof res.locals.auditAction === 'string' && res.locals.auditAction
          ? res.locals.auditAction
          : deriveActionName(req.method, requestPath);

      const entityType =
        typeof res.locals.auditEntityType === 'string' && res.locals.auditEntityType
          ? res.locals.auditEntityType
          : inferred.entityType;

      const entityId =
        typeof res.locals.auditEntityId === 'string' && res.locals.auditEntityId
          ? res.locals.auditEntityId
          : inferred.entityId;

      const sanitizedBody =
        req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0
          ? sanitizeAuditPayload(req.body)
          : undefined;

      const sanitizedQuery =
        req.query && Object.keys(req.query).length > 0
          ? sanitizeAuditPayload(req.query)
          : undefined;

      void (async () => {
        try {
          let actorUserId: string | null = null;
          let actorKarncareId = 'UNAUTHENTICATED';

          if (req.user?.uid) {
            const dbUser = await getOrCreateUser(req.user.uid, req.user.email || '');
            actorUserId = dbUser.id;
            actorKarncareId = dbUser.karncareId;
          }

          await recordAuditLog({
            actorUserId,
            actorKarncareId,
            action,
            entityType,
            entityId,
            details: {
              scope: scopePrefix,
              httpMethod: req.method,
              path: requestPath,
              statusCode: res.statusCode,
              outcome: res.statusCode >= 400 ? 'denied_or_failed' : 'success',
              durationMs,
              ipHash: hashClientIp(req.ip),
              userAgent: String(req.get('user-agent') || '').slice(0, 120),
              ...(sanitizedBody ? { payload: sanitizedBody } : {}),
              ...(sanitizedQuery ? { query: sanitizedQuery } : {}),
            },
          });
        } catch (err) {
          console.error('Automatic admin audit logging failed:', err);
        }
      })();
    });

    next();
  };
}
