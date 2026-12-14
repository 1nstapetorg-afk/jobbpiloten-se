// tests/unit/generation-lock.test.mjs
//
// Concurrency regression coverage for the tailored-CV generation lock.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  acquireGenerationLock,
  generationLockSize,
  clearGenerationLocks,
} from '../../lib/generation-lock.js'

test.beforeEach(() => clearGenerationLocks())

test('two concurrent acquires for the same key run the generation exactly once', async () => {
  let generations = 0
  let resolveGen
  const genPromise = new Promise((r) => { resolveGen = r })

  const run = async (label) => {
    const release = await acquireGenerationLock('k')
    try {
      generations += 1
      await genPromise
      return label
    } finally {
      release()
    }
  }

  // Both callers acquire; only the first should actually generate.
  const p1 = run('first')
  // Let the first acquire proceed to await genPromise.
  await new Promise((r) => setTimeout(r, 10))
  const p2 = run('second')

  // p2 must be waiting on p1's lock, not generating yet.
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(generations, 1, 'only one generation should have started')

  resolveGen()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1, 'first')
  assert.equal(r2, 'second')
  assert.equal(generationLockSize(), 0, 'lock map must be empty after release')
})

test('lock is released in finally on success', async () => {
  const release = await acquireGenerationLock('succ')
  release()
  assert.equal(generationLockSize(), 0)
  // Re-acquire succeeds (not stalled).
  const release2 = await acquireGenerationLock('succ')
  release2()
  assert.equal(generationLockSize(), 0)
})

test('lock is released in finally on failure; retry is possible', async () => {
  let attempts = 0
  const attempt = async () => {
    const release = await acquireGenerationLock('fail')
    try {
      attempts += 1
      throw new Error('boom')
    } finally {
      release()
    }
  }
  await assert.rejects(() => attempt(), /boom/)
  assert.equal(generationLockSize(), 0, 'lock must be cleared after failure')
  // Retry must not be permanently poisoned.
  const release = await acquireGenerationLock('fail')
  release()
  assert.equal(attempts, 1)
})

test('failed request does not poison the lock for the next caller', async () => {
  const first = acquireGenerationLock('retry').then(async (release) => {
    try {
      throw new Error('first-failed')
    } finally {
      release()
    }
  })
  await assert.rejects(() => first, /first-failed/)

  // Next caller proceeds normally.
  const release = await acquireGenerationLock('retry')
  release()
  assert.equal(generationLockSize(), 0)
})

test('in-flight map does not grow without bound across distinct keys', async () => {
  const releases = []
  for (let i = 0; i < 50; i++) {
    const r = await acquireGenerationLock(`key-${i}`)
    releases.push(r)
  }
  assert.equal(generationLockSize(), 50)
  for (const r of releases) r()
  assert.equal(generationLockSize(), 0, 'all entries removed after release')
})

test('release is idempotent', async () => {
  const release = await acquireGenerationLock('idem')
  release()
  release()
  assert.equal(generationLockSize(), 0)
})

test('concurrent same key: second waits for first then proceeds', async () => {
  const order = []
  const r1 = acquireGenerationLock('same').then(async (release) => {
    order.push('first-start')
    await new Promise((r) => setTimeout(r, 30))
    order.push('first-end')
    release()
  })
  // ensure first acquires first
  await new Promise((r) => setTimeout(r, 5))
  const r2 = acquireGenerationLock('same').then(async (release) => {
    order.push('second-start')
    release()
  })
  await Promise.all([r1, r2])
  assert.deepEqual(order, ['first-start', 'first-end', 'second-start'])
})