import { describe, expect, it } from 'vitest';
import { createSecretBox } from '../../src/shared/secret-box.js';

const SECRET = 'a-very-long-app-secret-for-testing-only-0123';

describe('secret box', () => {
  it('opens what it sealed, without keeping the plain text', () => {
    const box = createSecretBox(SECRET, 'smtp');
    const sealed = box.seal('hunter2 hunter2');
    expect(sealed).not.toContain('hunter2');
    expect(box.open(sealed)).toBe('hunter2 hunter2');
    // A fresh nonce each time.
    expect(box.seal('hunter2 hunter2')).not.toBe(sealed);
  });

  it('gives undefined for another key, another purpose or a damaged value', () => {
    const sealed = createSecretBox(SECRET, 'smtp').seal('pass');
    expect(createSecretBox(`${SECRET}x`, 'smtp').open(sealed)).toBeUndefined();
    expect(createSecretBox(SECRET, 'other').open(sealed)).toBeUndefined();
    const parts = sealed.split('.');
    parts[3] = `A${(parts[3] ?? '').slice(1)}`;
    expect(createSecretBox(SECRET, 'smtp').open(parts.join('.'))).toBeUndefined();
    expect(createSecretBox(SECRET, 'smtp').open('plain text')).toBeUndefined();
  });
});
