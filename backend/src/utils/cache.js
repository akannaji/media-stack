// Shared single-flight deduplicator so concurrent callers share one upstream fetch.
const inflight = new Map();

export function singleFlight(key, fn) {
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = Promise.resolve()
    .then(fn)
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}
