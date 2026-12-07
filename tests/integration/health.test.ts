import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestApp } from '../helpers/app.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /healthz', () => {
  it('reports healthy with the version', async () => {
    ({ app } = await createTestApp());
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toMatchObject({ ok: true, database: 'ok' });
    expect(response.json<{ version: string }>().version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('returns 503 when the database is gone', async () => {
    const built = await createTestApp();
    app = built.app;
    built.db.close();
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ ok: false, database: 'error' });
  });
});

describe('security headers', () => {
  it('sends a strict CSP and anti-framing headers', async () => {
    ({ app } = await createTestApp());
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    const csp = String(response.headers['content-security-policy']);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });

  it('asks browsers to upgrade to HTTPS only on an https:// site', async () => {
    const cspFor = async (url: string): Promise<string> => {
      ({ app } = await createTestApp({ env: { NODE_ENV: 'production', PUBLIC_URL: url } }));
      const response = await app.inject({ method: 'GET', url: '/healthz' });
      await app.close();
      app = undefined;
      return String(response.headers['content-security-policy']);
    };
    // Installed on an IP address: stylesheets, scripts and forms must stay on http.
    expect(await cspFor('http://192.168.1.20')).not.toContain('upgrade-insecure-requests');
    expect(await cspFor('https://docs.example.com')).toContain('upgrade-insecure-requests');
  });
});
