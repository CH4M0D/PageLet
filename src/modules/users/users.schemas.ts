/**
 * Forms for the Users screen and for accepting an invite.
 */
import { z } from 'zod';
import { ROLES } from '../../shared/types.js';
import { passwordSchema } from '../auth/password.js';

export const userIdParam = z.object({ id: z.coerce.number().int().positive() });

const role = z.enum(ROLES, 'validation.invalidChoice');

/** An address for the invite, or empty for a link to pass on by hand. */
const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'validation.tooLong')
  .refine((value) => value === '' || z.email().safeParse(value).success, {
    error: 'validation.invalidEmail',
  })
  .default('');

export const inviteForm = z.object({ email: optionalEmail, role });

export const roleForm = z.object({ role });

export const acceptForm = z
  .object({
    token: z.string().min(1).max(200),
    name: z.string().trim().min(1, 'validation.required').max(80, 'validation.tooLong'),
    // Required only for an invite link that isn't tied to an address (checked in the route).
    email: optionalEmail,
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((form) => form.password === form.confirm, {
    path: ['confirm'],
    error: 'validation.passwordsDontMatch',
  });
