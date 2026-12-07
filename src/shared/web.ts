/**
 * Requests the server makes to other sites (video details, the update
 * check). Passed in as a dependency so tests can answer them without the
 * internet; the app uses the platform's fetch.
 */
export type WebFetch = (url: string, init: RequestInit) => Promise<Response>;
