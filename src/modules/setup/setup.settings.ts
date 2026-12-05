/**
 * Setup state. `setup.completedAt` is the switch that turns the wizard off
 * forever; `setup.draft` holds answers between steps and is deleted when
 * setup finishes.
 */
import { z } from 'zod';
import { defineSetting } from '../settings/settings.service.js';
import { setupDraftSchema, type SetupDraft } from './setup.schemas.js';

export const setupCompletedAt = defineSetting<number | null>(
  'setup.completedAt',
  z.number().nullable(),
  null,
);

export const setupDraft = defineSetting<SetupDraft>('setup.draft', setupDraftSchema, {});
