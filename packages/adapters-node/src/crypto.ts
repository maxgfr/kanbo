import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decrypt, encrypt, generateKey } from 'pqbox'

import type { Ciphertext, Crypto as CryptoPort, Storage } from '@kanbo/core'
import { readToken as unframeToken, storeToken as frameToken } from '@kanbo/crypto/token'

/**
 * Encryption at rest, and an honest account of what it is worth here.
 *
 * The browser can do something a terminal cannot: hold a **non-extractable**
 * `CryptoKey` in IndexedDB, so that `exportKey` throws and no code path — ours
 * or a compromised dependency's — turns it back into bytes.
 *
 * There is no equivalent on a filesystem. A key that survives a reboot is a key
 * written down, and anything that can read the file can read the key. So this
 * writes 32 random bytes to `crypto.key` with mode `0600` and says so plainly
 * rather than implying a guarantee it cannot keep: on this side, the token is
 * protected from a stray `cat` of the log and from anything that reads the
 * store without reading the key file, and from nothing else.
 *
 * That is still worth doing — the token is the one secret Kanbo holds, and it
 * can write to a repository — but it is a different claim from the browser's,
 * and pretending otherwise would be the kind of quiet overstatement this
 * project exists to avoid.
 */
const KEY_FILE = 'crypto.key'
const KEY_MODE = 0o600

const AAD = new TextEncoder().encode('kanbo/v2/forge-token\0')

async function keyFor(root: string, create: boolean): Promise<Uint8Array> {
  const path = join(root, KEY_FILE)
  try {
    const raw = new Uint8Array(await readFile(path))
    if (raw.length !== 32) throw new Error('Invalid key file.')
    await chmod(path, KEY_MODE)
    return raw
  } catch (error) {
    if (!create || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    const raw = generateKey()
    await mkdir(root, { recursive: true })
    try {
      await writeFile(path, raw, { mode: KEY_MODE, flag: 'wx' })
      return raw
    } catch (err) {
      raw.fill(0)
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      return keyFor(root, false)
    }
  }
}

/** Narrow a view to a plain ArrayBuffer, which is what WebCrypto accepts. */
function toBuffer(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
}

export function nodeCrypto(root: string): CryptoPort {
  return {
    async encrypt(plaintext) {
      const key = await keyFor(root, true)
      try {
        // The empty IV identifies the v2 token frame. PQBox owns the nonce.
        return { iv: new Uint8Array(), data: encrypt(key, plaintext, { aad: AAD }) }
      } finally {
        key.fill(0)
      }
    },

    async decrypt(ciphertext: Ciphertext) {
      const key = await keyFor(root, false)
      try {
        if (ciphertext.iv.length === 0) return decrypt(key, ciphertext.data, { aad: AAD })
        if (ciphertext.iv.length !== 12) throw new Error('Unsupported token format.')
        // Read-only v1 compatibility.
        const legacy = await crypto.subtle.importKey('raw', toBuffer(key), 'AES-GCM', false, [
          'decrypt',
        ])
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: toBuffer(ciphertext.iv) },
          legacy,
          toBuffer(ciphertext.data),
        )
        return new Uint8Array(plain)
      } finally {
        key.fill(0)
      }
    },
  }
}

/**
 * The token, framed by `@kanbo/crypto` and sealed by the key above.
 *
 * The framing is shared with the browser adapter; only the key differs. A token
 * stored by one runtime therefore opens in the other, given the same key —
 * which is not a thing anyone should do, but is the right reason for the layout
 * to live in one place.
 */
export function storeToken(storage: Storage, root: string, token: string): Promise<void> {
  return frameToken(storage, nodeCrypto(root), token)
}

export function readToken(storage: Storage, root: string): Promise<string | null> {
  return unframeToken(storage, nodeCrypto(root))
}
