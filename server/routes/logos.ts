import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { LOGOS_DIR } from '../db.js';
import { requireAuth, type AppEnv } from '../auth.js';

export const logoRoutes = new Hono<AppEnv>();
logoRoutes.use('*', requireAuth);

const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const BLOCKED_TLDS = new Set(['local', 'localhost', 'internal', 'lan', 'home', 'arpa', 'invalid']);
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_LOGO_BYTES = 512 * 1024; // 512 KB

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  ico: 'image/x-icon',
};

const MIME_TO_EXT: Array<[string, string]> = [
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/x-icon', 'ico'],
  ['image/vnd.microsoft.icon', 'ico'],
];

export function isValidLogoDomain(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  if (!DOMAIN_RE.test(domain)) return false;
  if (/^\d+(?:\.\d+)+$/.test(domain)) return false;
  const parts = domain.split('.');
  const tld = parts[parts.length - 1];
  if (tld.length < 2 || BLOCKED_TLDS.has(tld)) return false;
  return true;
}

/**
 * Normalizes a user-supplied domain or URL string into a clean hostname.
 * Returns '' for empty input, 'none' if the user explicitly disables logos.
 */
export function normalizeLogoDomain(raw?: string | null): string {
  if (!raw) return '';
  let val = raw.trim().toLowerCase();
  if (!val) return '';
  if (val === 'none' || val === 'off') return 'none';

  val = val.replace(/^https?:\/\//, '');
  val = val.split(/[/?#]/)[0] || '';
  val = val.replace(/:\d+$/, '');
  val = val.replace(/^www\./, '');
  val = val.replace(/\.+$/, '');

  return isValidLogoDomain(val) ? val : '';
}

interface CachedLogo {
  bytes: Buffer;
  contentType: string;
}

const inFlight = new Map<string, Promise<CachedLogo | null>>();

function findCachedFile(domain: string): CachedLogo | null {
  for (const [ext, contentType] of Object.entries(EXT_TO_MIME)) {
    const filePath = path.join(LOGOS_DIR, `${domain}.${ext}`);
    if (fs.existsSync(filePath)) {
      try {
        const bytes = fs.readFileSync(filePath);
        if (bytes.length > 0) {
          return { bytes, contentType };
        }
      } catch {
        // ignore read error
      }
    }
  }
  return null;
}

function isRecentMiss(domain: string): boolean {
  const missPath = path.join(LOGOS_DIR, `${domain}.miss`);
  if (!fs.existsSync(missPath)) return false;
  try {
    const stat = fs.statSync(missPath);
    return Date.now() - stat.mtimeMs < MISS_TTL_MS;
  } catch {
    return false;
  }
}

function writeMiss(domain: string) {
  try {
    fs.mkdirSync(LOGOS_DIR, { recursive: true });
    fs.writeFileSync(path.join(LOGOS_DIR, `${domain}.miss`), '');
  } catch {
    // ignore disk errors
  }
}

function writeCache(domain: string, ext: string, bytes: Buffer) {
  try {
    fs.mkdirSync(LOGOS_DIR, { recursive: true });
    const missPath = path.join(LOGOS_DIR, `${domain}.miss`);
    if (fs.existsSync(missPath)) fs.unlinkSync(missPath);

    const dest = path.join(LOGOS_DIR, `${domain}.${ext}`);
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, dest);
  } catch {
    // ignore cache write failure
  }
}

function getPngDimensions(buf: Buffer): { width: number; height: number } | null {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, IHDR width at offset 16, height at 20
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }
  return null;
}

function inferImageExt(contentType: string, buf: Buffer): string | null {
  const ct = contentType.toLowerCase();
  for (const [prefix, ext] of MIME_TO_EXT) {
    if (ct.includes(prefix)) return ext;
  }
  // Sniff magic bytes
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp';
  }
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return 'ico';
  }
  return null;
}

async function fetchImageUrl(
  url: string,
  options?: { rejectTinyPng?: boolean }
): Promise<{ bytes: Buffer; ext: string; contentType: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'MoneyBudgetApp/1.0 (+self-hosted-logo-cache)',
        Accept: 'image/png,image/webp,image/jpeg,image/x-icon,*/*;q=0.5',
      },
    });
    if (!res.ok) return null;

    const ct = res.headers.get('content-type') || '';
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 100 || arr.byteLength > MAX_LOGO_BYTES) return null;

    const bytes = Buffer.from(arr);
    const ext = inferImageExt(ct, bytes);
    if (!ext) return null;

    // Google s2/favicons returns a 16x16 default grey globe PNG when a domain has no real icon
    if (options?.rejectTinyPng && ext === 'png') {
      const dims = getPngDimensions(bytes);
      if (dims && dims.width <= 16 && dims.height <= 16) {
        return null;
      }
    }

    return { bytes, ext, contentType: EXT_TO_MIME[ext] || 'image/png' };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchAndCacheLogo(domain: string): Promise<CachedLogo | null> {
  const token = process.env.LOGO_DEV_TOKEN?.trim();

  const candidates: Array<{ url: string; rejectTinyPng?: boolean }> = [];
  if (token) {
    candidates.push({
      url: `https://img.logo.dev/${encodeURIComponent(domain)}?token=${encodeURIComponent(token)}&size=128&format=png`,
    });
  }
  candidates.push(
    {
      url: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
      rejectTinyPng: true,
    },
    {
      url: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
    }
  );

  for (const candidate of candidates) {
    const result = await fetchImageUrl(candidate.url, { rejectTinyPng: candidate.rejectTinyPng });
    if (result) {
      writeCache(domain, result.ext, result.bytes);
      return { bytes: result.bytes, contentType: result.contentType };
    }
  }

  writeMiss(domain);
  return null;
}

logoRoutes.get('/logos/:domain', async (c) => {
  const raw = c.req.param('domain') || '';
  const domain = normalizeLogoDomain(raw);
  if (!domain || domain === 'none') {
    return c.body(null, 404);
  }

  const cached = findCachedFile(domain);
  if (cached) {
    return new Response(new Uint8Array(cached.bytes), {
      status: 200,
      headers: {
        'Content-Type': cached.contentType,
        'Cache-Control': 'public, max-age=604800, immutable',
        'X-Logo-Cache': 'hit',
      },
    });
  }

  if (isRecentMiss(domain)) {
    return new Response(null, {
      status: 404,
      headers: { 'Cache-Control': 'public, max-age=86400' },
    });
  }

  let promise = inFlight.get(domain);
  if (!promise) {
    promise = fetchAndCacheLogo(domain).finally(() => {
      inFlight.delete(domain);
    });
    inFlight.set(domain, promise);
  }

  const fetched = await promise;
  if (!fetched) {
    return new Response(null, {
      status: 404,
      headers: { 'Cache-Control': 'public, max-age=86400' },
    });
  }

  return new Response(new Uint8Array(fetched.bytes), {
    status: 200,
    headers: {
      'Content-Type': fetched.contentType,
      'Cache-Control': 'public, max-age=604800, immutable',
      'X-Logo-Cache': 'fetched',
    },
  });
});
