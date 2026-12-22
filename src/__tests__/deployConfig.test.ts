import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface VercelHeader {
  key: string;
  value: string;
}

interface VercelConfig {
  rewrites?: Array<{ source: string; destination: string }>;
  headers?: Array<{ source: string; headers: VercelHeader[] }>;
}

const ROOT = resolve(process.cwd());

function parseCloudflareHeaders(raw: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>();
  let currentPath: string | null = null;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (!/^\s/.test(rawLine)) {
      currentPath = trimmed;
      if (!blocks.has(currentPath)) {
        blocks.set(currentPath, new Map());
      }
    } else if (currentPath) {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) {
        throw new Error(`Malformed _headers line: ${rawLine}`);
      }
      const key = trimmed.slice(0, colonIdx).trim();
      const value = trimmed.slice(colonIdx + 1).trim();
      blocks.get(currentPath)!.set(key, value);
    }
  }

  return blocks;
}

describe('Vercel & Cloudflare Pages deployment configs', () => {
  const vercel: VercelConfig = JSON.parse(
    readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'),
  );
  const cfHeadersRaw = readFileSync(resolve(ROOT, 'public/_headers'), 'utf8');
  const cfBlocks = parseCloudflareHeaders(cfHeadersRaw);

  it('vercel.json SPA fallback rewrite serves app routes without hijacking PWA or static assets', () => {
    expect(vercel.rewrites).toBeDefined();
    expect(vercel.rewrites!.length).toBeGreaterThanOrEqual(1);

    const spaRule = vercel.rewrites![0];
    expect(spaRule.destination).toBe('/index.html');

    // Mirror path-to-regexp anchored regex compilation for the rewrite source
    const regex = new RegExp(`^${spaRule.source}$`);

    // Must rewrite SPA routes
    expect(regex.test('/')).toBe(true);
    expect(regex.test('/invite')).toBe(true);
    expect(regex.test('/friends/share')).toBe(true);

    // Must NOT hijack PWA assets, static chunks, WASM, or icons
    const protectedPaths = [
      '/manifest.json',
      '/sw.js',
      '/workbox-9c191d2f.js',
      '/assets/index-Ces7l6wZ.js',
      '/assets/chime_privacy-BF0BpT5i.wasm',
      '/assets/index-Du-8bqj0.css',
      '/icon-192.png',
      '/icon-512.png',
      '/index.html',
      '/favicon.ico',
      '/robots.txt',
    ];
    for (const p of protectedPaths) {
      expect(regex.test(p), `rewrite must NOT match ${p}`).toBe(false);
    }
  });

  it('vercel.json defines hardened security headers and PWA no-cache rules', () => {
    const bySource = new Map(
      (vercel.headers ?? []).map((entry) => [
        entry.source,
        new Map(entry.headers.map((h) => [h.key, h.value])),
      ]),
    );

    const globalHeaders = bySource.get('/(.*)');
    expect(globalHeaders?.get('X-Content-Type-Options')).toBe('nosniff');
    expect(globalHeaders?.get('X-Frame-Options')).toBe('DENY');
    expect(globalHeaders?.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(globalHeaders?.get('Permissions-Policy')).toContain('camera=(self)');
    expect(globalHeaders?.get('Permissions-Policy')).toContain('geolocation=()');

    expect(bySource.get('/sw.js')?.get('Cache-Control')).toBe('no-cache');
    expect(bySource.get('/sw.js')?.get('Service-Worker-Allowed')).toBe('/');
    expect(bySource.get('/manifest.json')?.get('Cache-Control')).toBe('no-cache');
    expect(bySource.get('/assets/(.*)')?.get('Cache-Control')).toContain('immutable');
    expect(bySource.get('/workbox-(.*)')?.get('Cache-Control')).toContain('immutable');

    // Verify header source matchers apply strictly to their intended paths
    const assetsRe = new RegExp(`^${'/assets/(.*)'}$`);
    expect(assetsRe.test('/assets/chime_privacy-BF0BpT5i.wasm')).toBe(true);
    expect(assetsRe.test('/sw.js')).toBe(false);
    expect(assetsRe.test('/manifest.json')).toBe(false);

    const workboxRe = new RegExp(`^${'/workbox-(.*)'}$`);
    expect(workboxRe.test('/workbox-9c191d2f.js')).toBe(true);
    expect(workboxRe.test('/sw.js')).toBe(false);
  });

  it('public/_headers matches Vercel security headers and Cloudflare Pages syntax rules', () => {
    expect(cfBlocks.size).toBeGreaterThan(0);
    expect(cfBlocks.size).toBeLessThanOrEqual(100);

    for (const [pattern, headers] of cfBlocks.entries()) {
      expect(pattern.startsWith('/'), `pattern must start with /: ${pattern}`).toBe(true);
      expect((pattern.match(/\*/g) ?? []).length, `at most one splat allowed: ${pattern}`).toBeLessThanOrEqual(1);
      expect(headers.size, `header block must not be empty: ${pattern}`).toBeGreaterThan(0);
    }

    const globalBlock = cfBlocks.get('/*');
    expect(globalBlock?.get('X-Content-Type-Options')).toBe('nosniff');
    expect(globalBlock?.get('X-Frame-Options')).toBe('DENY');
    expect(globalBlock?.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(globalBlock?.get('Permissions-Policy')).toContain('camera=(self)');
    expect(globalBlock?.get('Permissions-Policy')).toContain('geolocation=()');
    // Must NOT set Cache-Control on /* to avoid Cloudflare Pages header merging on /sw.js and /manifest.json
    expect(globalBlock?.has('Cache-Control')).toBe(false);

    expect(cfBlocks.get('/sw.js')?.get('Cache-Control')).toBe('no-cache');
    expect(cfBlocks.get('/sw.js')?.get('Service-Worker-Allowed')).toBe('/');
    expect(cfBlocks.get('/manifest.json')?.get('Cache-Control')).toBe('no-cache');
    expect(cfBlocks.get('/assets/*')?.get('Cache-Control')).toContain('immutable');
    expect(cfBlocks.get('/workbox-*')?.get('Cache-Control')).toContain('immutable');
  });
});
