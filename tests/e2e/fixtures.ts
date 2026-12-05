/** Shared by the e2e server, the Playwright config and the browser tests. */
export const E2E_PORT = 3210;
export const E2E_USER = { email: 'owner@example.com', password: 'correct horse battery' };
/** The signed-in session the setup project saves (git-ignored). */
export const E2E_AUTH_FILE = 'playwright/.auth/owner.json';
