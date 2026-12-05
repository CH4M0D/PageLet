/**
 * Typed access to stored settings.
 *
 * Each module declares the settings it owns with `defineSetting` (a key, a Zod
 * schema and a fallback), so there is no global list to keep in sync. Values
 * are validated on the way in and on the way out: a stored value that no
 * longer fits its schema (for example after an upgrade) falls back to the
 * default instead of crashing the page.
 *
 * Settings are read on almost every request, so they are cached in memory.
 * That is safe because only this one process ever writes to the database.
 */
import type { z } from 'zod';
import type { Clock } from '../../shared/time.js';
import type { SettingsRepository } from './settings.repository.js';

export interface SettingDef<T> {
  key: string;
  schema: z.ZodType<T>;
  fallback: T;
}

export function defineSetting<T>(key: string, schema: z.ZodType<T>, fallback: T): SettingDef<T> {
  return { key, schema, fallback };
}

export interface SettingsService {
  get<T>(def: SettingDef<T>): T;
  set<T>(def: SettingDef<T>, value: T): void;
  clear(def: SettingDef<unknown>): void;
  /** Forget cached values, e.g. after a rolled-back transaction or a restore. */
  invalidate(): void;
}

export function createSettingsService(
  repository: SettingsRepository,
  clock: Clock,
): SettingsService {
  const cache = new Map<string, unknown>();

  return {
    get<T>(def: SettingDef<T>): T {
      if (cache.has(def.key)) return cache.get(def.key) as T;
      const raw = repository.get(def.key);
      let value = def.fallback;
      if (raw !== undefined) {
        try {
          const parsed = def.schema.safeParse(JSON.parse(raw));
          if (parsed.success) value = parsed.data;
        } catch {
          // Unreadable JSON: use the fallback, the same as an invalid value.
        }
      }
      cache.set(def.key, value);
      return value;
    },

    set<T>(def: SettingDef<T>, value: T): void {
      const valid = def.schema.parse(value);
      repository.set(def.key, JSON.stringify(valid), clock());
      cache.set(def.key, valid);
    },

    clear(def) {
      repository.delete(def.key);
      cache.delete(def.key);
    },

    invalidate() {
      cache.clear();
    },
  };
}
