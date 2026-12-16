# ADR-0003: Encrypt Provider Keys at Rest with an AES-GCM Vault

- **Status:** Accepted
- **Date:** 2026-12-15

## Context
Users paste API keys for paid services. D1 is not a secrets store, and a leaked key costs the user money.

## Decision
- A `SecretVault` port with a WebCrypto AES-256-GCM implementation. The 32-byte key comes from the `VAULT_KEY` Worker secret.
- A fresh random 12-byte IV per seal; store `key_ciphertext`, `key_iv`, `key_version` and a `key_hint` (last 4 characters) only.
- Each seal binds a context string (`provider_connections:<userId>:<connectionId>`) as AES-GCM additional authenticated data (added in S06). It is not stored; a sealed key copied onto another user's or connection's row fails to open instead of being used.
- The hint shown to users is a short prefix and the last four characters (`sk-…abcd`), or only the last two for keys under 12 characters.
- Keys are opened only inside a request, held in memory, passed to the adapter, and never logged, cached or returned. Responses use an explicit serializer allow-list.
- Rotation: `key_version` selects the key; `pnpm vault:rotate` re-seals all rows under the new version (S27).
- Browser-direct connections store no key server-side.

## Consequences
- **Positive:** A D1 dump alone does not expose keys; rotation is possible.
- **Negative:** Losing `VAULT_KEY` means users must re-enter keys; the Worker (and anyone with deploy access) can still decrypt, which is accepted for a self-hosted personal assistant.
