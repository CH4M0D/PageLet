/**
 * Setup wizard pages, and the gate that sends every visitor to /setup until
 * setup is done. After that, every /setup URL is a plain 404.
 *
 * Access: opening /setup?token=… with the right token sets a signed cookie,
 * so the token leaves the address bar (and browser history) after one use.
 */
import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z, type ZodType } from 'zod';
import { ACCENT_PRESETS, accentFor, DEFAULT_ACCENT } from '../../shared/color.js';
import { AppError, notFound } from '../../shared/errors.js';
import { wantsJson } from '../../shared/error-handler.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import { HOUR } from '../../shared/time.js';
import { SUPPORTED_LOCALES } from '../../i18n/index.js';
import type { AuthService } from '../auth/auth.service.js';
import { clientInfo } from '../auth/auth.routes.js';
import { setSessionCookie } from '../auth/session.js';
import {
  accountForm,
  contentForm,
  lookForm,
  SETUP_STEPS,
  STARTER_CHOICES,
  welcomeForm,
  type SetupStep,
} from './setup.schemas.js';
import type { SetupService } from './setup.service.js';

const SETUP_COOKIE = 'docsite_setup';
const ALWAYS_OPEN = ['/setup', '/healthz', '/theme.css', '/assets/'];
/** Slows down guessing the setup token, while leaving room for typos. */
const rateLimit = { max: 20, timeWindow: '1 minute' };

/** Sends every request to the wizard until setup is complete. */
export function registerSetupGate(app: FastifyInstance, setup: SetupService): void {
  app.addHook('onRequest', async (request, reply) => {
    // Checked first so health checks never touch the database here.
    if (ALWAYS_OPEN.some((prefix) => request.url.startsWith(prefix))) return;
    if (setup.isComplete()) return;
    if (wantsJson(request)) throw new AppError('UNAVAILABLE', 'errors.setupPending.message');
    await reply.redirect('/setup', 303);
  });
}

function hasAccess(request: FastifyRequest): boolean {
  const raw = request.cookies[SETUP_COOKIE];
  if (!raw) return false;
  const result = request.unsignCookie(raw);
  return result.valid && result.value === 'granted';
}

const stepParams = z.object({ step: z.enum(SETUP_STEPS) });

const isHexColor = (value: string | undefined): value is string =>
  value !== undefined && /^#[0-9a-f]{6}$/i.test(value);

export function setupRoutes(deps: { setup: SetupService; auth: AuthService }): FastifyPluginAsync {
  const { setup } = deps;

  const formValues = (step: SetupStep): Record<string, string> => {
    const d = setup.draft();
    switch (step) {
      case 'welcome':
        return {
          siteName: d.siteName ?? '',
          siteDescription: d.siteDescription ?? '',
          language: d.language ?? 'en',
        };
      case 'account':
        return { name: d.ownerName ?? '', email: d.ownerEmail ?? '' };
      case 'content':
        return { starter: d.starter ?? 'docs' };
      case 'look':
        return { accent: DEFAULT_ACCENT, customAccent: DEFAULT_ACCENT, theme: 'system' };
    }
  };

  const renderStep = (
    reply: FastifyReply,
    step: SetupStep,
    values: Record<string, string>,
    errors: FieldErrors = {},
  ) =>
    reply.status(Object.keys(errors).length ? 400 : 200).view(`setup/${step}.eta`, {
      step,
      steps: SETUP_STEPS,
      values,
      errors,
      languages: SUPPORTED_LOCALES,
      starters: STARTER_CHOICES,
      presets: ACCENT_PRESETS,
      adjusted: isHexColor(values.accent) ? accentFor(values.accent).adjusted : false,
    });
  return async (app) => {
    app.addHook('onRequest', async () => {
      if (setup.isComplete()) throw notFound();
    });

    app.get('/setup', { config: { rateLimit } }, async (request, reply) => {
      const { token } = z.object({ token: z.string().max(200).optional() }).parse(request.query);
      if (token !== undefined) {
        if (!setup.checkToken(token)) {
          return reply.status(403).view('setup/locked.eta', { badToken: true });
        }
        reply.setCookie(SETUP_COOKIE, 'granted', {
          path: '/setup',
          httpOnly: true,
          sameSite: 'lax',
          secure: 'auto',
          signed: true,
          maxAge: (6 * HOUR) / 1000,
        });
        return reply.redirect(`/setup/${setup.currentStep()}`, 303);
      }
      if (hasAccess(request)) return reply.redirect(`/setup/${setup.currentStep()}`, 303);
      return reply.view('setup/locked.eta', { badToken: false });
    });

    app.get('/setup/:step', async (request, reply) => {
      const { step } = stepParams.parse(request.params);
      if (!hasAccess(request)) return reply.redirect('/setup', 303);
      if (!setup.canOpen(step)) return reply.redirect(`/setup/${setup.currentStep()}`, 303);
      return renderStep(reply, step, formValues(step));
    });

    app.post('/setup/:step', { config: { rateLimit } }, async (request, reply) => {
      const { step } = stepParams.parse(request.params);
      if (!hasAccess(request)) throw new AppError('FORBIDDEN', 'errors.forbidden.message');
      if (!setup.canOpen(step)) return reply.redirect(`/setup/${setup.currentStep()}`, 303);

      const t = reply.locals?.t;
      const parse = <T>(schema: ZodType<T>): T | undefined => {
        const result = schema.safeParse(request.body);
        if (result.success) return result.data;
        if (!t) throw result.error;
        void renderStep(reply, step, keepValues(request.body), fieldErrors(result.error, t));
        return undefined;
      };

      switch (step) {
        case 'welcome': {
          const form = parse(welcomeForm);
          if (!form) return reply;
          setup.saveWelcome(form);
          return reply.redirect('/setup/account', 303);
        }
        case 'account': {
          const form = parse(accountForm);
          if (!form) return reply;
          await setup.saveAccount(form);
          return reply.redirect('/setup/content', 303);
        }
        case 'content': {
          const form = parse(contentForm);
          if (!form) return reply;
          setup.saveContent(form);
          return reply.redirect('/setup/look', 303);
        }
        case 'look': {
          const form = parse(lookForm);
          if (!form) return reply;
          const owner = setup.finish(form);
          setSessionCookie(reply, deps.auth.createSession(owner.id, clientInfo(request)));
          reply.clearCookie(SETUP_COOKIE, { path: '/setup' });
          return reply.redirect('/admin/welcome', 303);
        }
      }
    });
  };
}
