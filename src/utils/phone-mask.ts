/**
 * Phone number masking utility for backend API response handlers and UI surfaces.
 * Automatically replaces the middle 4 digits of customer, family, and staff phone
 * numbers with 'XXXX' when transmitting to the frontend, ensuring PII protection
 * while preserving unique identifier capability (country code, first 3 & last 3 digits).
 * Public 3-4 digit emergency helplines (e.g., 112, 108) remain unmasked.
 */
export function maskMobileNumber(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';
  const trimmed = raw.trim();
  if (trimmed.includes('XXXX')) return trimmed;

  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length <= 4) {
    return trimmed;
  }

  // Indian / international numbers with country prefix + 10-digit subscriber number
  if (digitsOnly.length >= 11 && (trimmed.startsWith('+') || digitsOnly.startsWith('91'))) {
    const countryLen = digitsOnly.length - 10;
    const cc = digitsOnly.slice(0, countryLen);
    const subscriber = digitsOnly.slice(countryLen);
    return `+${cc}-${subscriber.slice(0, 3)}XXXX${subscriber.slice(-3)}`;
  }

  // Standard 10-digit mobile number -> first 3 + XXXX + last 3
  if (digitsOnly.length === 10) {
    return `${digitsOnly.slice(0, 3)}XXXX${digitsOnly.slice(-3)}`;
  }

  // Shorter or local numbers (5-9 digits) or STD numbers (11+ without +/91): replace middle 4 digits
  const visibleCount = digitsOnly.length - 4;
  const prefixLen = Math.ceil(visibleCount / 2);
  const suffixLen = visibleCount - prefixLen;
  return `${digitsOnly.slice(0, prefixLen)}XXXX${suffixLen > 0 ? digitsOnly.slice(-suffixLen) : ''}`;
}

export const maskPhoneNumber = maskMobileNumber;

const PHONE_FIELD_KEYS = new Set([
  'mobile',
  'phone',
  'phonenumber',
  'emergencymobile',
  'emergencyphone',
  'emergencycontactphone',
  'familymembermobile',
  'callerphone',
  'refereemobile',
  'staffmobile',
  'customermobile',
  'contactphone',
  'deskphonemasked',
]);

function sanitizeNode(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (value instanceof Date || Buffer.isBuffer(value)) return value;

  if (seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNode(item, seen));
  }

  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }

  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (typeof val === 'string' && PHONE_FIELD_KEYS.has(key.toLowerCase())) {
      out[key] = maskMobileNumber(val);
    } else if (val !== null && typeof val === 'object') {
      out[key] = sanitizeNode(val, seen);
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Recursively masks all customer, patient, family, and staff phone/mobile fields
 * in a backend API response payload before transmitting JSON to the frontend.
 */
export function maskPhoneNumbersInPayload<T>(payload: T): T {
  return sanitizeNode(payload, new WeakSet<object>()) as T;
}
