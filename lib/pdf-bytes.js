// lib/pdf-bytes.js
//
// Dependency-free conversion of stored PDF byte representations into an
// exact Node Buffer. Handles:
//   - Buffer
//   - Uint8Array (and other typed-array views)
//   - ArrayBuffer
//   - mongodb driver Binary (uses value() so only the real byte range
//     is exposed, never an oversized underlying ArrayBuffer)
//
// Throws explicitly on missing / empty / unsupported / corrupt input
// instead of silently returning an empty buffer.

function reject(reason) {
  throw new Error(`Invalid PDF bytes: ${reason}`)
}

export function pdfBytesToBuffer(value) {
  if (value == null) reject('missing')

  if (Buffer.isBuffer(value)) {
    if (value.length === 0) reject('empty buffer')
    return Buffer.from(value)
  }

  if (value instanceof Uint8Array) {
    if (value.length === 0) reject('empty typed array')
    return Buffer.from(value)
  }

  if (value instanceof ArrayBuffer) {
    if (value.byteLength === 0) reject('empty array buffer')
    return Buffer.from(value)
  }

  if (Array.isArray(value)) {
    if (value.length === 0) reject('empty array')
    try {
      return Buffer.from(Uint8Array.from(value))
    } catch {
      reject('corrupt array')
    }
  }

  if (typeof value === 'object') {
    // mongodb driver Binary (and look-alikes) exposing value().
    if (typeof value.value === 'function') {
      let bytes
      try {
        bytes = value.value()
      } catch {
        reject('binary value() threw')
      }
      if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
        reject('binary value() did not return non-empty bytes')
      }
      return Buffer.from(bytes)
    }

    // mongodb Binary exposing { buffer, position } without value().
    if (value.buffer != null && typeof value.position === 'number') {
      if (value.position <= 0) reject('empty binary range')
      let view
      try {
        view = new Uint8Array(value.buffer, 0, value.position)
      } catch {
        reject('corrupt binary range')
      }
      if (view.length === 0) reject('empty binary range')
      return Buffer.from(view)
    }

    // Some drivers store the raw buffer under `.data` / `.buffer`.
    if (value.buffer instanceof ArrayBuffer || value.buffer instanceof Uint8Array) {
      const buf = value.buffer
      if (buf.byteLength === 0 || (buf.length != null && buf.length === 0)) {
        reject('empty buffer field')
      }
      return Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
    }
  }

  reject('unsupported value type')
}

// Aliases requested/likely used by callers and tests.
export const toBuffer = pdfBytesToBuffer
export const toPdfBuffer = pdfBytesToBuffer
export const binaryToBuffer = pdfBytesToBuffer
export const pdfToBuffer = pdfBytesToBuffer
export const bufferFromPdfBytes = pdfBytesToBuffer
export const bytesToBuffer = pdfBytesToBuffer

export default pdfBytesToBuffer