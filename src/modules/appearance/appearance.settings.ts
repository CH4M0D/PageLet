/**
 * Appearance settings owned by this module. The admin Appearance screen
 * edits these; setup sets the first values.
 */
import { z } from 'zod';
import { DEFAULT_ACCENT } from '../../shared/color.js';
import { THEMES, type Theme } from '../../shared/types.js';
import { defineSetting } from '../settings/settings.service.js';

export const hexColor = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .transform((value) => value.toLowerCase());

/** The colour the user picked (before any readability adjustment). */
export const accentColor = defineSetting('appearance.accent', hexColor, DEFAULT_ACCENT);

export const defaultTheme = defineSetting<Theme>('appearance.theme', z.enum(THEMES), 'system');
