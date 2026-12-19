import { safeFetch } from '../server/safe-fetch/safe-fetch'

/** The `fetch` that sends a message; tests replace it, because the real one connects to a push service. */
export const pushTransport: { fetch: typeof safeFetch } = { fetch: safeFetch }
