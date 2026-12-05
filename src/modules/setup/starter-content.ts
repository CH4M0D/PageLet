/**
 * The function type for installing the example content chosen in setup
 * step 3. Setup depends only on this type; the content itself lives in
 * ./starter/, which builds it through the spaces and pages services.
 */
import type { StarterChoice } from './setup.schemas.js';

/** Runs inside the setup transaction, with the new owner's user id. */
export type StarterContentInstaller = (choice: StarterChoice, ownerId: number) => void;

/** Installs nothing; for tests that don't care about content. */
export const installNoStarterContent: StarterContentInstaller = () => undefined;
