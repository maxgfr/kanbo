import {
  type Project,
  type ShareEnvelope,
  SHARE_ENVELOPE_VERSION,
  ShareError,
  type SharePayload,
  base64UrlToBytes,
  bytesToBase64Url,
  parsePayload,
  sharePayload,
} from '@kanbo/core'
import { decrypt, encrypt, generateKey, passwordDeriveKey, passwordGenerateSalt } from 'pqbox'

/** Version 2: PQBox XChaCha20-Poly1305 with a random key or Argon2id.
 * The old v1 WebCrypto AES-GCM format remains readable; new shares use v2 only. */
const ARGON2 = { pCost: 1, tCost: 3, mCost: 65_536, length: 32 } as const
const LABEL = new TextEncoder().encode('kanbo/v2/share\0')
function shareAad(kdf: string, salt: Uint8Array) {
  const field = new TextEncoder().encode(kdf)
  const out = new Uint8Array(LABEL.length + 4 + field.length + 4 + salt.length)
  out.set(LABEL)
  const view = new DataView(out.buffer)
  view.setUint32(LABEL.length, field.length)
  out.set(field, LABEL.length + 4)
  view.setUint32(LABEL.length + 4 + field.length, salt.length)
  out.set(salt, LABEL.length + 8 + field.length)
  return out
}

/** WebCrypto wants an ArrayBuffer-backed view. */
function buffer(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
}

async function compress(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * The most a share may unpack to. Whoever made the share chose its contents,
 * and gzip shrinks a run of zeros a thousandfold: without a bound, a link of
 * ordinary length could fill the memory of whoever opens it.
 */
export const MAX_BOARD_BYTES = 64 * 1024 * 1024

async function decompress(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([buffer(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.length
    if (size > MAX_BOARD_BYTES) {
      await reader.cancel()
      throw new ShareError('This share is too large to open.')
    }
    text += decoder.decode(value, { stream: true })
  }
}

async function keyFromPassphrase(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const raw = passwordDeriveKey(passphrase, salt, ARGON2)
  try {
    return await crypto.subtle.importKey('raw', buffer(raw), 'AES-GCM', false, ['decrypt'])
  } finally {
    raw.fill(0)
  }
}

export type ShareResult = {
  readonly envelope: ShareEnvelope
  /** Base64url of the raw key. Null for a passphrase share — there is nothing to carry. */
  readonly key: string | null
}

/**
 * Encrypt a board.
 *
 * A fresh nonce every time. Reusing one under AES-GCM is catastrophic, so it
 * is generated here and never derived from the passphrase, the payload or the
 * clock.
 */
export async function encryptShare(
  project: Project,
  note: string,
  passphrase: string | null,
): Promise<ShareResult> {
  const payload = sharePayload(project, note, Date.now())
  const plaintext = await compress(JSON.stringify(payload))
  const hasPassphrase = passphrase !== null && passphrase !== ''
  const salt = hasPassphrase ? passwordGenerateSalt() : new Uint8Array()
  const kdf = hasPassphrase ? 'argon2id' : 'none'
  const key = hasPassphrase ? passwordDeriveKey(passphrase, salt, ARGON2) : generateKey()
  try {
    const data = encrypt(key, plaintext, { aad: shareAad(kdf, salt) })
    return {
      envelope: {
        v: SHARE_ENVELOPE_VERSION,
        kdf,
        ...(hasPassphrase ? { salt: bytesToBase64Url(salt) } : {}),
        data: bytesToBase64Url(data),
      },
      key: hasPassphrase ? null : bytesToBase64Url(key),
    }
  } finally {
    key.fill(0)
    plaintext.fill(0)
  }
}

/**
 * Decrypt a share.
 *
 * A wrong key and a wrong passphrase both surface as an authentication
 * failure, and both get the same message: distinguishing them would tell an
 * attacker which half they had already guessed.
 */
export async function decryptShare(
  envelope: ShareEnvelope,
  secret: { readonly key: string } | { readonly passphrase: string },
): Promise<SharePayload> {
  if (envelope.v === SHARE_ENVELOPE_VERSION) {
    let raw: Uint8Array | undefined
    let plaintext: Uint8Array | undefined
    try {
      const salt =
        envelope.kdf === 'argon2id' && envelope.salt
          ? base64UrlToBytes(envelope.salt)
          : new Uint8Array()
      if ('passphrase' in secret) {
        if (envelope.kdf !== 'argon2id' || salt.length !== 16)
          throw new ShareError('This share does not use a passphrase.')
        raw = passwordDeriveKey(secret.passphrase, salt, ARGON2)
      } else {
        if (envelope.kdf !== 'none' || envelope.salt !== undefined)
          throw new ShareError('This share uses a passphrase.')
        raw = base64UrlToBytes(secret.key)
      }
      plaintext = decrypt(raw, base64UrlToBytes(envelope.data), {
        aad: shareAad(envelope.kdf, salt),
      })
      return parsePayload(await decompress(plaintext))
    } catch (error) {
      if (error instanceof ShareError) throw error
      throw new ShareError('This key or passphrase does not open this share.')
    } finally {
      raw?.fill(0)
      plaintext?.fill(0)
    }
  }
  if (envelope.v !== 1 || typeof envelope.iv !== 'string')
    throw new ShareError('Unsupported share format.')
  // Historical v1 AES-GCM links are read-only. Do not reinterpret them as v2.
  const iv = base64UrlToBytes(envelope.iv)
  const data = base64UrlToBytes(envelope.data)

  let key: CryptoKey
  try {
    if ('passphrase' in secret) {
      if (envelope.kdf !== 'argon2id' || !envelope.salt) {
        throw new ShareError('This share does not use a passphrase.')
      }
      key = await keyFromPassphrase(secret.passphrase, base64UrlToBytes(envelope.salt))
    } else {
      key = await crypto.subtle.importKey(
        'raw',
        buffer(base64UrlToBytes(secret.key)),
        'AES-GCM',
        false,
        ['decrypt'],
      )
    }
  } catch (error) {
    if (error instanceof ShareError) throw error
    throw new ShareError('That key is not the right shape for this share.')
  }

  let plaintext: Uint8Array
  try {
    plaintext = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buffer(iv) }, key, buffer(data)),
    )
  } catch {
    throw new ShareError(
      'passphrase' in secret
        ? 'That passphrase does not open this share.'
        : 'This link does not open this share. It may have been truncated, or edited in transit.',
    )
  }

  try {
    return parsePayload(await decompress(plaintext))
  } catch (error) {
    if (error instanceof ShareError) throw error
    throw new ShareError('The share decrypted, but its contents could not be read.')
  }
}

/** How long deriving a key takes here — shown before someone waits for it. */
export async function measureArgonCost(): Promise<number> {
  const started = performance.now()
  passwordDeriveKey('benchmark', new Uint8Array(16), ARGON2).fill(0)
  return Math.round(performance.now() - started)
}
