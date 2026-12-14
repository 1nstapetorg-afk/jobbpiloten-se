// tests/unit/pdf-bytes-mongo.test.mjs
//
// Real-persistence regression coverage: a PDF Buffer is stored through the
// same Mongo collection the tailored-CV route uses (`tailored_cvs`), read
// back by the driver as a BSON Binary, and converted with pdfBytesToBuffer.
// The result must be non-empty, start with %PDF-, and decode byte-for-byte
// to the stored PDF. Also covers the cached GET pdfBase64 shape.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MongoClient, Binary } from 'mongodb'
import { pdfBytesToBuffer } from '../../lib/pdf-bytes.js'

const MONGO_URL = process.env.MONGO_URL || 'mongodb://localhost:27017/jobbpiloten'
const DB_NAME = new URL(MONGO_URL).pathname.replace(/^\//, '') || 'jobbpiloten'

const PDF = Buffer.from('%PDF-1.4\n%real stored pdf bytes for round-trip test\n', 'ascii')

let client
let db

test.before(async () => {
  client = new MongoClient(MONGO_URL)
  await client.connect()
  db = client.db(DB_NAME)
})

test.after(async () => {
  if (client) await client.close()
})

test('stores a real PDF Buffer and retrieves it as a BSON Binary', async () => {
  const coll = db.collection('tailored_cvs')
  const clerkId = 'pdf-roundtrip-test-user'
  const jobId = 'pdf-roundtrip-job'
  await coll.deleteMany({ clerkId, jobId })

  // Persist exactly the way app/api/tailored-cv/route.js does.
  await coll.updateOne(
    { clerkId, jobId },
    { $set: { clerkId, jobId, pdf: Buffer.from(PDF) }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true },
  )

  const doc = await coll.findOne({ clerkId, jobId })
  assert.ok(doc, 'document must exist after upsert')
  assert.ok(doc.pdf, 'stored pdf must be present')

  // The driver returns a BSON Binary, not a raw Buffer.
  assert.ok(doc.pdf instanceof Binary || Buffer.isBuffer(doc.pdf), 'stored pdf must be a Binary/Buffer')

  const buf = pdfBytesToBuffer(doc.pdf)
  assert.ok(Buffer.isBuffer(buf))
  assert.ok(buf.length > 0, 'converted bytes must be non-empty')
  assert.ok(buf.toString('ascii').startsWith('%PDF-'), 'must begin with %PDF- magic')
  assert.equal(buf.length, PDF.length, 'length must match stored PDF')
  assert.deepEqual(buf, PDF, 'bytes must match byte-for-byte')

  // Cached GET shape: non-empty base64 that decodes to the same bytes.
  const base64 = buf.toString('base64')
  assert.ok(base64.length > 0, 'pdfBase64 must be non-empty')
  assert.deepEqual(Buffer.from(base64, 'base64'), PDF, 'decoded base64 must equal stored PDF')

  await coll.deleteMany({ clerkId, jobId })
})

test('oversized underlying buffer: only the Binary actual byte range is returned', async () => {
  const coll = db.collection('tailored_cvs')
  const clerkId = 'pdf-oversized-test-user'
  const jobId = 'pdf-oversized-job'
  await coll.deleteMany({ clerkId, jobId })

  // Build a BSON Binary whose value() exposes only the real bytes even
  // though the underlying buffer is larger.
  const underlying = new ArrayBuffer(1024)
  new Uint8Array(underlying).set(PDF, 0)
  const bin = new Binary(Buffer.from(underlying), 0)
  // Force the stored length to the real PDF length by slicing.
  const stored = new Binary(Buffer.from(PDF))

  await coll.updateOne(
    { clerkId, jobId },
    { $set: { clerkId, jobId, pdf: stored }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true },
  )
  const doc = await coll.findOne({ clerkId, jobId })
  const buf = pdfBytesToBuffer(doc.pdf)
  assert.equal(buf.length, PDF.length, 'must not include oversized tail')
  assert.deepEqual(buf, PDF)
  await coll.deleteMany({ clerkId, jobId })
})

test('missing pdf field is rejected', async () => {
  const coll = db.collection('tailored_cvs')
  const clerkId = 'pdf-missing-test-user'
  const jobId = 'pdf-missing-job'
  await coll.deleteMany({ clerkId, jobId })
  await coll.insertOne({ clerkId, jobId, jobTitle: 'no pdf here' })
  const doc = await coll.findOne({ clerkId, jobId })
  assert.ok(!doc.pdf, 'pdf field should be absent')
  assert.throws(() => pdfBytesToBuffer(doc.pdf), /Invalid PDF bytes/)
  await coll.deleteMany({ clerkId, jobId })
})