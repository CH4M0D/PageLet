/**
 * JSON calls to the admin API, with the CSRF header every change needs.
 */
import { ConflictError } from './autosave.js';

export interface PageStatus {
  state: 'draft' | 'published' | 'changes' | 'scheduled';
  version: number;
  /** When a scheduled page goes live (ms since 1970), or null. */
  publishAt: number | null;
}

/** An error the server explained, with a message ready to show. */
export class ApiError extends Error {}

export async function callApi<T>(
  method: 'PUT' | 'POST',
  url: string,
  csrf: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'x-csrf-token': csrf,
    },
    body: JSON.stringify(body ?? {}),
    credentials: 'same-origin',
  });
  if (response.ok) return (await response.json()) as T;
  if (response.status === 409) throw new ConflictError();
  const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new ApiError(data?.error?.message ?? `HTTP ${response.status}`);
}
