/**
 * Versions: which release counts as newer, pre-releases included.
 */
import { describe, expect, it } from 'vitest';
import { isNewer } from '../../src/modules/system/updates.js';

describe('isNewer', () => {
  it.each([
    ['0.2.0', '0.1.9', true],
    ['v1.0.0', '0.9.9', true],
    ['0.1.0', '0.1.0', false],
    ['0.1.0', '0.1.1', false],
    // A release is newer than its own pre-releases, never older.
    ['0.1.0', '0.1.0-rc.2', true],
    ['0.1.0-rc.2', '0.1.0', false],
    ['0.1.0-rc.3', '0.1.0-rc.2', true],
    ['0.1.0-rc.10', '0.1.0-rc.9', true],
    ['0.1.0-rc.2', '0.1.0-rc.2', false],
    ['0.1.0-rc.1', '0.1.0-beta.5', true],
    ['0.1.0-rc', '0.1.0-rc.1', false],
    ['0.2.0-rc.1', '0.1.0', true],
    ['nonsense', '0.1.0', false],
  ])('%s over %s: %s', (candidate, current, expected) => {
    expect(isNewer(candidate, current)).toBe(expected);
  });
});
