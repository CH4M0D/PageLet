/**
 * A tiny browser stand-in for integration tests: keeps cookies between
 * requests, sends the Origin header a browser would, and fills in the CSRF
 * field from the last page it loaded.
 */
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { TEST_ORIGIN } from './app.js';

export class TestClient {
  readonly cookies = new Map<string, string>();
  private csrf: string | undefined;

  constructor(private readonly app: FastifyInstance) {}

  private cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  private remember(response: LightMyRequestResponse): LightMyRequestResponse {
    for (const cookie of response.cookies as {
      name: string;
      value: string;
      maxAge?: number;
      expires?: Date;
    }[]) {
      const expired =
        cookie.value === '' ||
        cookie.maxAge === 0 ||
        (cookie.expires && cookie.expires.getTime() < Date.now());
      if (expired) this.cookies.delete(cookie.name);
      else this.cookies.set(cookie.name, cookie.value);
    }
    const token =
      /name="_csrf" value="([^"]+)"/.exec(response.body)?.[1] ??
      /data-csrf="([^"]+)"/.exec(response.body)?.[1];
    if (token) this.csrf = token;
    return response;
  }

  async get(url: string, headers: Record<string, string> = {}): Promise<LightMyRequestResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url,
      headers: { accept: 'text/html', cookie: this.cookieHeader(), ...headers },
    });
    return this.remember(response);
  }

  /** Submits a form like a browser. Pass `csrf: null` to leave the token out. */
  async post(
    url: string,
    form: Record<string, string> = {},
    options: { csrf?: string | null; origin?: string | null } = {},
  ): Promise<LightMyRequestResponse> {
    const token = options.csrf === undefined ? this.csrf : options.csrf;
    const body = new URLSearchParams(
      token === null || token === undefined ? form : { ...form, _csrf: token },
    );
    const headers: Record<string, string> = {
      accept: 'text/html',
      'content-type': 'application/x-www-form-urlencoded',
      cookie: this.cookieHeader(),
    };
    const origin = options.origin === undefined ? TEST_ORIGIN : options.origin;
    if (origin !== null) headers.origin = origin;
    const response = await this.app.inject({
      method: 'POST',
      url,
      headers,
      payload: body.toString(),
    });
    return this.remember(response);
  }

  /** Sends JSON like the admin's scripts do: CSRF token in a header. */
  async postJson(
    url: string,
    body: unknown,
    options: { csrf?: string | null; method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE' } = {},
  ): Promise<LightMyRequestResponse> {
    const token = options.csrf === undefined ? this.csrf : options.csrf;
    const headers: Record<string, string> = {
      accept: 'application/json',
      'content-type': 'application/json',
      cookie: this.cookieHeader(),
      origin: TEST_ORIGIN,
    };
    if (token) headers['x-csrf-token'] = token;
    const response = await this.app.inject({
      method: options.method ?? 'POST',
      url,
      headers,
      payload: JSON.stringify(body),
    });
    return this.remember(response);
  }

  /**
   * Uploads files as multipart/form-data. `csrf: 'field'` sends the token as
   * the form's first field (a plain HTML form), `'header'` as the
   * x-csrf-token header (our scripts), `'last'` as a field after the files,
   * `'none'` not at all.
   */
  async upload(
    url: string,
    files: { name: string; data: Buffer; field?: string; type?: string }[],
    options: { csrf?: 'field' | 'header' | 'last' | 'none'; accept?: string } = {},
  ): Promise<LightMyRequestResponse> {
    const mode = options.csrf ?? 'field';
    const boundary = '----docsitetest7MA4YWxkTrZu0gW';
    const chunks: Buffer[] = [];
    const field = (name: string, value: string): void => {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        ),
      );
    };
    if (mode === 'field' && this.csrf) field('_csrf', this.csrf);
    for (const file of files) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${file.field ?? 'files'}"; filename="${file.name}"\r\n` +
            `Content-Type: ${file.type ?? 'application/octet-stream'}\r\n\r\n`,
        ),
        file.data,
        Buffer.from('\r\n'),
      );
    }
    if (mode === 'last' && this.csrf) field('_csrf', this.csrf);
    chunks.push(Buffer.from(`--${boundary}--\r\n`));

    const headers: Record<string, string> = {
      accept: options.accept ?? 'text/html',
      'content-type': `multipart/form-data; boundary=${boundary}`,
      cookie: this.cookieHeader(),
      origin: TEST_ORIGIN,
    };
    if (mode === 'header' && this.csrf) headers['x-csrf-token'] = this.csrf;
    const response = await this.app.inject({
      method: 'POST',
      url,
      headers,
      payload: Buffer.concat(chunks),
    });
    return this.remember(response);
  }

  /** Signs in through the real login form. */
  async login(email: string, password: string): Promise<LightMyRequestResponse> {
    await this.get('/admin/login');
    return this.post('/admin/login', { email, password });
  }
}
