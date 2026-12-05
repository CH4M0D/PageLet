/**
 * Installs the example content chosen in setup step 3.
 *
 * Setup only depends on this function type, so the content itself can live
 * with the spaces and pages modules that know how to create it.
 */
import type { StarterChoice } from './setup.schemas.js';

/** Runs inside the setup transaction, with the new owner's user id. */
export type StarterContentInstaller = (choice: StarterChoice, ownerId: number) => void;

/** Used until the spaces and pages modules provide the real example content. */
export const installNoStarterContent: StarterContentInstaller = () => undefined;
