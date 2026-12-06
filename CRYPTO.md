# Cryptography

New share envelopes (v2) use PQBox XChaCha20-Poly1305 with the default random nonce,
and Argon2id (64 MiB / 3 passes / one lane) for passphrase shares. The version,
KDF choice and salt are bound to the authenticated context. Share payloads retain
their original version. Existing v1 AES-GCM shares remain readable; new shares
never write v1. Keep old links/files; they can be opened by the updated app.

The Node token frame identifies the PQBox AEAD format by an empty legacy-IV
field (v1 used exactly 12 bytes). Old tokens remain readable and are resealed
with PQBox on their next explicit save. The local key file is mode 0600; this
does not protect a copy of both the key and the ciphertext. The web adapter
uses llm-connect's shared PQBox store, with read-only migration of historical
WebCrypto records. HTTPS and GitHub authentication remain standard protocols.

Reference: https://github.com/maxgfr/pqbox/blob/main/docs/INTEGRATION.md
