import crypto from 'crypto';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384; // N=16384, r=8, p=1
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLEL = 1;

// Runtime fallback key only for unconfigured local preview; production MUST set TOKEN_ENCRYPTION_KEY.
let fallbackEncryptionKey: Buffer | null = null;
let warnedAboutEncryptionKey = false;

function getEncryptionKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (raw) {
    // Support 64-char hex, base64, or passphrase derivation
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    const asBase64 = Buffer.from(raw, 'base64');
    if (asBase64.length === 32) {
      return asBase64;
    }
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  if (!fallbackEncryptionKey) {
    fallbackEncryptionKey = crypto.randomBytes(32);
    if (!warnedAboutEncryptionKey) {
      console.warn('[Security] TOKEN_ENCRYPTION_KEY is not set; using ephemeral in-memory key for this session.');
      warnedAboutEncryptionKey = true;
    }
  }
  return fallbackEncryptionKey;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLEL },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK_SIZE}$${SCRYPT_PARALLEL}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function encryptSecret(plainText: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format.');
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[0], 'base64');
  const tag = Buffer.from(parts[1], 'base64');
  const data = Buffer.from(parts[2], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Per-IP in-memory rate limiter for login and setup endpoints
interface RateEntry {
  count: number;
  resetAt: number;
}
const rateBuckets = new Map<string, RateEntry>();

export function checkRateLimit(bucketKey: string, maxRequests = 25, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [key, entry] of rateBuckets) {
      if (entry.resetAt <= now) rateBuckets.delete(key);
    }
  }
  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

export function isValidPdfBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  // Standard PDF header starts with "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
  const header = buffer.subarray(0, 5).toString('ascii');
  return header === '%PDF-';
}

export function sanitizeIdSegment(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
}

export function sanitizeClassKey(department: string, batch: string, section: string): string {
  const d = department.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const b = batch.trim().replace(/[^0-9-]+/g, '_');
  const s = section.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return `${d}__${b}__${s}`;
}

export function sanitizeDownloadFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Neutralize spreadsheet formula injection when exporting CSV/XLSX text cells
export function sanitizeSpreadsheetCell(value: string): string {
  if (!value) return '';
  const trimmed = String(value);
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export interface IstTimestampParts {
  iso: string;
  datePrefix: string; // DDMMYY
  dateDisplay: string; // DD-MM-YYYY
  timeFile: string; // HH-MM-SS
  timeDisplay: string; // HH:MM:SS
  fullDisplay: string; // DD-MM-YYYY HH:MM:SS IST
  yyyyMmDd: string; // YYYY-MM-DD
}

export function getIstTimestampParts(date: Date = new Date()): IstTimestampParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const dd = map.day || '01';
  const mm = map.month || '01';
  const yyyy = map.year || '2026';
  const yy = yyyy.slice(-2);
  let hh = map.hour || '00';
  if (hh === '24') hh = '00';
  const min = map.minute || '00';
  const ss = map.second || '00';

  return {
    iso: date.toISOString(),
    datePrefix: `${dd}${mm}${yy}`,
    dateDisplay: `${dd}-${mm}-${yyyy}`,
    timeFile: `${hh}-${min}-${ss}`,
    timeDisplay: `${hh}:${min}:${ss}`,
    fullDisplay: `${dd}-${mm}-${yyyy} ${hh}:${min}:${ss} IST`,
    yyyyMmDd: `${yyyy}-${mm}-${dd}`,
  };
}

export function buildCertificateBaseName(rollNo: string, parts: IstTimestampParts): { base: string; ext: string } {
  const cleanRoll = rollNo.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return {
    base: `${parts.datePrefix}_${cleanRoll}_${parts.timeFile}`,
    ext: '.pdf',
  };
}

export function getExpectedAppOrigin(): string | null {
  const raw = process.env.APP_URL?.trim();
  if (!raw || raw === 'MY_APP_URL') return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export function getBaseAppUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && raw !== 'MY_APP_URL') {
    return raw.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

export function isValidHttpOrHttpsOriginMatch(originHeader: string | undefined, hostHeader: string | undefined, forwardedHost: string | undefined): boolean {
  if (!originHeader) return false;
  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    return false;
  }
  const expectedAppOrigin = getExpectedAppOrigin();
  if (expectedAppOrigin && parsedOrigin === expectedAppOrigin) {
    return true;
  }
  const candidateHosts = [forwardedHost, hostHeader]
    .filter((h): h is string => Boolean(h))
    .flatMap((h) => h.split(',').map((item) => item.trim()));
  for (const host of candidateHosts) {
    if (parsedOrigin === `https://${host}` || parsedOrigin === `http://${host}`) {
      return true;
    }
  }
  return false;
}
