// tests/unit/pdf-bytes.test.mjs
//
// Regression coverage for the cached-PDF deserialization fix.
// lib/pdf-bytes.js must return EXACTLY the stored PDF bytes for every
// supported representation, including the mongodb driver's BSON Binary
// (whose underlying ArrayBuffer can be oversized), and must throw on
// missing / empty / corrupt input instead of silently returning an empty
// successful download.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pdfBytesToBuffer, toBuffer, toPdfBuffer, binaryToBuffer } from '../../lib/pdf-bytes.js'

const MAGIC = Buffer.from('%PDF-1.4\n', 'ascii')
const PDF = Buffer.concat([MAGIC, Buffer.from('some pdf body bytes here', 'ascii')])

test('pdfBytesToBuffer: Buffer round-trips byte-for-byte', () => {
  const out = pdfBytesToBuffer(Buffer.from(PDF))
  assert.ok(Buffer.isBuffer(out))
  assert.equal(out.length, PDF.length)
  assert.deepEqual(out, PDF)
})

test('pdfBytesToBuffer: Uint8Array round-trips byte-for-byte', () => {
  const out = pdfBytesToBuffer(new Uint8Array(PDF))
  assert.deepEqual(out, PDF)
})

test('pdfBytesToBuffer: ArrayBuffer round-trips byte-for-byte', () => {
  const out = pdfBytesToBuffer(PDF.buffer.slice(PDF.byteOffset, PDF.byteOffset + PDF.byteLength))
  assert.deepEqual(out, PDF)
})

test('pdfBytesToBuffer: Array round-trips byte-for-byte', () => {
  const out = pdfBytesToBuffer(Array.from(PDF))
  assert.deepEqual(out, PDF)
})

test('pdfBytesToBuffer: mongodb Binary via value() returns only the real byte range', () => {
  // Simulate a BSON Binary whose underlying ArrayBuffer is oversized.
  const underlying = new ArrayBuffer(1024)
  const view = new Uint8Array(underlying)
  view.set(PDF, 0)
  const binary = {
    value() {
      // value() must expose only the real bytes, not the oversized buffer.
      return new Uint8Array(underlying, 0, PDF.length)
    },
    buffer: underlying,
    position: PDF.length,
  }
  const out = pdfBytesToBuffer(binary)
  assert.equal(out.length, PDF.length, 'must not include the oversized tail')
  assert.deepEqual(out, PDF)
  assert.ok(out.toString('ascii').startsWith('%PDF-'))
})

test('pdfBytesToBuffer: mongodb Binary via {buffer, position} returns only the real range', () => {
  const underlying = new ArrayBuffer(1024)
  const view = new Uint8Array(underlying)
  view.set(PDF, 0)
  const binary = { buffer: underlying, position: PDF.length }
  const out = pdfBytesToBuffer(binary)
  assert.equal(out.length, PDF.length)
  assert.deepEqual(out, PDF)
})

test('pdfBytesToBuffer: rejects missing input', () => {
  assert.throws(() => pdfBytesToBuffer(null), /Invalid PDF bytes/)
  assert.throws(() => pdfBytesToBuffer(undefined), /Invalid PDF bytes/)
})

test('pdfBytesToBuffer: rejects empty Buffer', () => {
  assert.throws(() => pdfBytesToBuffer(Buffer.alloc(0)), /Invalid PDF bytes/)
})

test('pdfBytesToBuffer: rejects empty typed array', () => {
  assert.throws(() => pdfBytesToBuffer(new Uint8Array(0)), /Invalid PDF bytes/)
})

test('pdfBytesToBuffer: rejects empty array', () => {
  assert.throws(() => pdfBytesToBuffer([]), /Invalid PDF bytes/)
})

test('pdfBytesToBuffer: rejects corrupt binary range (position 0)', () => {
  const underlying = new ArrayBuffer(64)
  assert.throws(() => pdfBytesToBuffer({ buffer: underlying, position: 0 }), /Invalid PDF bytes/)
})

test('pdfBytesToBuffer: rejects unsupported value type', () => {
  assert.throws(() => pdfBytesToBuffer('not bytes'), /Invalid PDF bytes/)
  assert.throws(() => pdfBytesToBuffer(42), /Invalid PDF bytes/)
  assert.throws(() => pdfBytesToBuffer({ foo: 'bar' }), /Invalid PDF bytes/)
})

test('pdfBytesToBuffer: rejects Binary whose value() returns empty bytes', () => {
  assert.throws(() => pdfBytesToBuffer({ value: () => new Uint8Array(0) }), /Invalid PDF bytes/)
})

test('aliases all point at the same function', () => {
  assert.equal(toBuffer, pdfBytesToBuffer)
  assert.equal(toPdfBuffer, pdfBytesToBuffer)
  assert.equal(binaryToBuffer, pdfBytesToBuffer)
})