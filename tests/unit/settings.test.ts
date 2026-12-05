import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Db } from '../../src/db/connection.js';
import { createSettingsRepository } from '../../src/modules/settings/settings.repository.js';
import {
  createSettingsService,
  defineSetting,
  type SettingsService,
} from '../../src/modules/settings/settings.service.js';
import { createTestDb, START_TIME } from '../helpers/app.js';

const greeting = defineSetting('test.greeting', z.string().min(1), 'hello');

let db: Db;
let settings: SettingsService;
beforeEach(async () => {
  db = await createTestDb();
  settings = createSettingsService(createSettingsRepository(db), () => START_TIME);
});

describe('settings', () => {
  it('returns the fallback until a value is saved', () => {
    expect(settings.get(greeting)).toBe('hello');
    settings.set(greeting, 'hi');
    expect(settings.get(greeting)).toBe('hi');
  });

  it('persists values as JSON', () => {
    settings.set(greeting, 'hi');
    expect(db.prepare("SELECT value FROM settings WHERE key = 'test.greeting'").get()).toEqual({
      value: '"hi"',
    });
  });

  it('refuses invalid values', () => {
    expect(() => {
      settings.set(greeting, '');
    }).toThrow();
  });

  it('falls back instead of crashing when a stored value is broken', () => {
    db.prepare("INSERT INTO settings VALUES ('test.greeting', '{not json', 0)").run();
    expect(settings.get(greeting)).toBe('hello');
  });

  it('re-reads the database after invalidate()', () => {
    expect(settings.get(greeting)).toBe('hello');
    db.prepare("INSERT INTO settings VALUES ('test.greeting', '\"changed\"', 0)").run();
    expect(settings.get(greeting)).toBe('hello'); // cached
    settings.invalidate();
    expect(settings.get(greeting)).toBe('changed');
  });
});
