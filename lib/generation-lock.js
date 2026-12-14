// lib/generation-lock.js
//
// In-flight deduplication lock for per-user/per-job generation. Used by
// app/api/tailored-cv/route.js so concurrent POSTs for the same user/job
// (e.g. Kör AI + Förbered) share one generation instead of racing.
//
// The lock is a chain of promises keyed by an arbitrary string key. Each
// caller awaits the previous caller's promise before running, and
// releases its own slot in a finally path. The map holds at most one
// entry per active key, so it cannot grow without bound.

const locks = new Map()

/**
 * Acquire the generation lock for `key`.
 *
 * Returns a release function. The caller MUST invoke it exactly once
 * (typically in a finally block) after the generation completes or
 * fails, otherwise the chain stalls. A failed generation does not
 * poison the lock: the next acquire awaits the (already resolved)
 * previous promise and proceeds.
 *
 * @param {string} key
 * @returns {Promise<() => void>}
 */
export async function acquireGenerationLock(key) {
  const previous = locks.get(key) || Promise.resolve()
  let resolveLock
  const lock = new Promise((resolve) => { resolveLock = resolve })
  locks.set(key, lock)
  await previous
  let released = false
  return () => {
    if (released) return
    released = true
    resolveLock()
    if (locks.get(key) === lock) locks.delete(key)
  }
}

/** Test-only: current number of in-flight lock entries. */
export function generationLockSize() {
  return locks.size
}

/** Test-only: clear all locks (used between tests). */
export function clearGenerationLocks() {
  locks.clear()
}

export default acquireGenerationLock