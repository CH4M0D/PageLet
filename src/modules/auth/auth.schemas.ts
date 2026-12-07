/**
 * Form schemas for signing in and resetting a password.
 */
import { z } from 'zod';
import { passwordSchema } from './password.js';

export const loginForm = z.object({
  email: z.string().trim().min(1, 'validation.required').max(254, 'validation.tooLong'),
  password: z.string().min(1, 'validation.required').max(1000, 'validation.tooLong'),
  next: z.string().optional(),
});

export const resetForm = z
  .object({
    token: z.string().min(1).max(200),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((form) => form.password === form.confirm, {
    path: ['confirm'],
    error: 'validation.passwordsDontMatch',
  });

export const forgotForm = z.object({
  email: z.string().trim().min(1, 'validation.required').max(254, 'validation.tooLong'),
});

export const tokenQuery = z.object({ token: z.string().max(200).default('') });
