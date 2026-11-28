/**
 * Server-side idempotency & in-flight deduplication store.
 * Ensures concurrent or repeated force-click payment/order requests
 * execute only once and return the same result.
 */

interface CachedIdempotencyEntry<T> {
  status: number;
  body: T;
  expiresAt: number;
}

interface IdempotencyStore {
  inFlight: Map<string, Promise<{ status: number; body: unknown }>>;
  completed: Map<string, CachedIdempotencyEntry<unknown>>;
}

const globalForIdempotency = globalThis as unknown as {
  __beautyCareIdempotencyStore?: IdempotencyStore;
};

const store: IdempotencyStore =
  globalForIdempotency.__beautyCareIdempotencyStore ?? {
    inFlight: new Map(),
    completed: new Map(),
  };

if (!globalForIdempotency.__beautyCareIdempotencyStore) {
  globalForIdempotency.__beautyCareIdempotencyStore = store;
}

function pruneExpired(now: number) {
  for (const [key, entry] of store.completed.entries()) {
    if (entry.expiresAt <= now) {
      store.completed.delete(key);
    }
  }
}

/**
 * Executes `fn` at most once per `key` within `ttlMs`.
 * Concurrent callers with the same `key` await the same in-flight promise.
 */
export async function runIdempotent<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<{ status: number; body: T }>
): Promise<{ status: number; body: T }> {
  const now = Date.now();
  pruneExpired(now);

  const cached = store.completed.get(key);
  if (cached && cached.expiresAt > now) {
    return { status: cached.status, body: cached.body as T };
  }

  const existingInFlight = store.inFlight.get(key);
  if (existingInFlight) {
    return (await existingInFlight) as { status: number; body: T };
  }

  const promise = (async () => {
    try {
      const result = await fn();
      // Only cache successful order creations (2xx) so genuine validation errors can be retried after fixing input
      if (result.status >= 200 && result.status < 300) {
        store.completed.set(key, {
          status: result.status,
          body: result.body,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return result;
    } finally {
      store.inFlight.delete(key);
    }
  })();

  store.inFlight.set(key, promise);
  return await promise;
}
