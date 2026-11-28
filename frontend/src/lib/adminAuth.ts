import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isRedisConfigured, redisGet, redisSet } from '@/lib/redis';

const REDIS_PIN_KEY = 'seedlens:admin_pin';

function getPinFilePath(): string {
  const possible = [
    path.join(process.cwd(), 'data/admin_pin.txt'),
    path.join(process.cwd(), 'frontend/data/admin_pin.txt'),
  ];
  for (const p of possible) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  const target = possible[0];
  const dir = path.dirname(target);
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return target;
}

// Convert Arabic-Indic numerals (٠-٩) and Eastern Arabic numerals to standard digits (0-9) and trim
export function normalizePin(input: unknown): string {
  if (!input) return '';
  const str = String(input).trim();
  return str
    .replace(/[٠۰]/g, '0')
    .replace(/[١۱]/g, '1')
    .replace(/[٢۲]/g, '2')
    .replace(/[٣۳]/g, '3')
    .replace(/[٤۴]/g, '4')
    .replace(/[٥۵]/g, '5')
    .replace(/[٦۶]/g, '6')
    .replace(/[٧۷]/g, '7')
    .replace(/[٨۸]/g, '8')
    .replace(/[٩۹]/g, '9');
}

export async function getAdminPin(): Promise<string> {
  if (isRedisConfigured()) {
    const redisPin = await redisGet(REDIS_PIN_KEY);
    if (redisPin && redisPin.trim()) return redisPin.trim();
  }

  const filePath = getPinFilePath();
  try {
    if (fs.existsSync(/*turbopackIgnore: true*/ filePath)) {
      const pin = fs.readFileSync(/*turbopackIgnore: true*/ filePath, 'utf-8').trim();
      if (pin) return pin;
    }
  } catch (err) {
    console.error('Failed to read admin pin:', err);
  }
  return process.env.ADMIN_PIN || '1234';
}

export async function setAdminPin(newPin: string): Promise<boolean> {
  const normalized = normalizePin(newPin);
  if (!normalized || normalized.length < 3) return false;

  if (isRedisConfigured()) {
    const ok = await redisSet(REDIS_PIN_KEY, normalized);
    if (ok) return true;
  }

  const filePath = getPinFilePath();
  try {
    fs.writeFileSync(filePath, normalized, 'utf-8');
    return true;
  } catch (err) {
    console.error('Failed to save admin pin:', err);
    return false;
  }
}

export async function verifyAdminPin(candidatePin: unknown): Promise<boolean> {
  const currentPin = await getAdminPin();
  const normalizedCandidate = normalizePin(candidatePin);
  if (!normalizedCandidate || normalizedCandidate.length === 0) {
    return false;
  }

  const currentBuf = Buffer.from(currentPin, 'utf-8');
  const candidateBuf = Buffer.from(normalizedCandidate, 'utf-8');

  if (currentBuf.length !== candidateBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(currentBuf, candidateBuf);
}
