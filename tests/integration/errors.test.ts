import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { API_RATE_LIMIT } from '../../src/app.js';
import { AppError } from '../../src/shared/errors.js';
import { createTestApp } from '../helpers/app.js';

let app: FastifyInstance;

beforeEach(async () => {
  ({ app } = await createTestApp());
  // Throwaway routes that fail in each of the ways real routes can.
  app.get('/boom', () => {
    throw new Error('secret internal detail at /srv/app/x.js');
  });
  app.get('/api/forbidden', () => {
    throw new AppError('FORBIDDEN', 'errors.forbidden.message');
  });
  app.get('/api/validate', (request) => z.object({ q: z.string().min(3) }).parse(request.query));
  app.get('/api/ping', () => ({ ok: true }));
});
afterEach(async () => {
  await app.close();
});

describe('error handling', () => {
  it('shows a friendly HTML 404 page to browsers', async () => {
    const response = await app.inject({
      url: '/no-such-page',
      headers: { accept: 'text/html' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('<h1>Page not found</h1>');
    expect(response.body).toContain('href="/"');
  });

  it('answers API 404s with JSON', async () => {
    const response = await app.inject({ url: '/api/nothing' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: expect.any(String) as string },
    });
  });

  it('maps AppError codes to HTTP statuses', async () => {
    const response = await app.inject({ url: '/api/forbidden' });
    expect(response.statusCode).toBe(403);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('FORBIDDEN');
  });

  it('turns Zod failures into 400 with field details', async () => {
    const response = await app.inject({ url: '/api/validate?q=x' });
    expect(response.statusCode).toBe(400);
    const body = response.json<{ error: { code: string; details: { path: string[] }[] } }>();
    expect(body.error.code).toBe('VALIDATION');
    expect(body.error.details[0]?.path).toEqual(['q']);
  });

  it('never leaks details of unexpected errors', async () => {
    const html = await app.inject({ url: '/boom', headers: { accept: 'text/html' } });
    expect(html.statusCode).toBe(500);
    expect(html.body).toContain('Something went wrong');
    expect(html.body).not.toContain('secret internal detail');

    const json = await app.inject({ url: '/boom', headers: { accept: 'application/json' } });
    expect(json.statusCode).toBe(500);
    expect(json.body).not.toContain('secret internal detail');
  });

  it('links the error page to the theme stylesheet, which is served', async () => {
    const page = await app.inject({ url: '/missing', headers: { accept: 'text/html' } });
    const themeUrl = /href="(\/theme\.css\?v=[0-9a-f]+)"/.exec(page.body)?.[1];
    expect(themeUrl).toBeDefined();
    const css = await app.inject({ url: themeUrl ?? '' });
    expect(css.statusCode).toBe(200);
    expect(css.headers['content-type']).toContain('text/css');
    expect(css.headers['cache-control']).toContain('immutable');
    expect(css.body).toContain('--c-accent: light-dark(#0f6e74, #5cc8cf)');
  });
});

describe('API rate limit', () => {
  it('limits JSON API routes without a limit of their own, per IP', async () => {
    const ping = (ip = '203.0.113.9') => app.inject({ url: '/api/ping', remoteAddress: ip });
    for (let i = 0; i < API_RATE_LIMIT.max; i++) expect((await ping()).statusCode).toBe(200);
    const limited = await ping();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect((await ping('203.0.113.10')).statusCode).toBe(200);
  });
});
