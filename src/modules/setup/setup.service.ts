/**
 * The first-run setup wizard.
 *
 * A fresh install can only be claimed by someone holding the one-time setup
 * token from the installer. Answers are saved after each step, and nothing
 * becomes real until `finish`, which creates the owner, the settings and
 * the starter content in one transaction, then switches setup off for good.
 */
import type { Db } from '../../db/connection.js';
import { safeEqual } from '../../shared/crypto.js';
import { AppError, notFound } from '../../shared/errors.js';
import type { Clock } from '../../shared/time.js';
import type { Theme, User } from '../../shared/types.js';
import type { AppearanceService } from '../appearance/appearance.service.js';
import { hashPassword } from '../auth/password.js';
import type { SettingsService } from '../settings/settings.service.js';
import { siteDescription, siteLanguage, siteName } from '../settings/site.settings.js';
import type { UsersRepository } from '../users/users.repository.js';
import {
  SETUP_STEPS,
  type SetupDraft,
  type SetupStep,
  type StarterChoice,
} from './setup.schemas.js';
import { setupCompletedAt, setupDraft } from './setup.settings.js';
import type { StarterContentInstaller } from './starter-content.js';

export interface SetupService {
  isComplete(): boolean;
  checkToken(token: string): boolean;
  draft(): SetupDraft;
  /** The step to show: the first one not answered yet. */
  currentStep(): SetupStep;
  canOpen(step: SetupStep): boolean;
  saveWelcome(input: {
    siteName: string;
    siteDescription: string;
    language: SetupDraft['language'];
  }): void;
  saveAccount(input: { name: string; email: string; password: string }): Promise<void>;
  saveContent(input: { starter: StarterChoice }): void;
  finish(input: { accent: string; theme: Theme }): User;
}

export interface SetupServiceDeps {
  db: Db;
  settings: SettingsService;
  users: UsersRepository;
  appearance: AppearanceService;
  installStarterContent: StarterContentInstaller;
  setupToken: string;
  clock: Clock;
}

const isAnswered: Record<SetupStep, (draft: SetupDraft) => boolean> = {
  welcome: (d) => d.siteName !== undefined,
  account: (d) => d.ownerPasswordHash !== undefined,
  content: (d) => d.starter !== undefined,
  look: () => false,
};

export function createSetupService(deps: SetupServiceDeps): SetupService {
  const { settings } = deps;

  const assertOpen = (): void => {
    if (settings.get(setupCompletedAt) !== null) throw notFound();
  };
  const update = (patch: Partial<SetupDraft>): void => {
    assertOpen();
    settings.set(setupDraft, { ...settings.get(setupDraft), ...patch });
  };

  const service: SetupService = {
    isComplete: () => settings.get(setupCompletedAt) !== null,

    checkToken: (token) => safeEqual(token, deps.setupToken),

    draft: () => settings.get(setupDraft),

    currentStep() {
      const draft = settings.get(setupDraft);
      return SETUP_STEPS.find((step) => !isAnswered[step](draft)) ?? 'look';
    },

    canOpen(step) {
      const draft = settings.get(setupDraft);
      return SETUP_STEPS.slice(0, SETUP_STEPS.indexOf(step)).every((s) => isAnswered[s](draft));
    },

    saveWelcome(input) {
      update({
        siteName: input.siteName,
        siteDescription: input.siteDescription,
        language: input.language,
      });
    },

    async saveAccount(input) {
      // Hash now so the plain password is never stored, even temporarily.
      const ownerPasswordHash = await hashPassword(input.password);
      update({ ownerName: input.name, ownerEmail: input.email, ownerPasswordHash });
    },

    saveContent(input) {
      update({ starter: input.starter });
    },

    finish(look) {
      assertOpen();
      const draft = settings.get(setupDraft);
      const { siteName: name, ownerName, ownerEmail, ownerPasswordHash, starter } = draft;
      if (!name || !ownerName || !ownerEmail || !ownerPasswordHash || !starter) {
        throw new AppError('BAD_REQUEST', 'errors.badRequest.message');
      }
      // A second owner must never be created through setup, whatever the settings say.
      if (deps.users.count() > 0) throw notFound();

      const run = deps.db.transaction((): User => {
        const owner = deps.users.create(
          { email: ownerEmail, name: ownerName, role: 'owner', passwordHash: ownerPasswordHash },
          deps.clock(),
        );
        settings.set(siteName, name);
        settings.set(siteDescription, draft.siteDescription ?? '');
        if (draft.language) settings.set(siteLanguage, draft.language);
        deps.appearance.saveLook(look.accent, look.theme);
        deps.installStarterContent(starter, owner.id);
        settings.clear(setupDraft);
        settings.set(setupCompletedAt, deps.clock());
        return owner;
      });

      try {
        return run();
      } catch (error) {
        // The transaction rolled back; the in-memory settings cache must too.
        settings.invalidate();
        throw error;
      }
    },
  };
  return service;
}
