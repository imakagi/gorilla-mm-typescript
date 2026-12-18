# TypeScript / TSX migration notes

Gorilla MM was migrated from PHP 8.1+ / vanilla HTML+JS to a full-stack
TypeScript codebase: Next.js (App Router) + React TSX, strict TypeScript,
`mysql2/promise`, Argon2id password hashing, Vitest + ESLint CI. Zero PHP,
zero Composer, zero `.htaccess`.

## What stayed identical

- MySQL/MariaDB schema (`schema.sql`, 26 tables) and existing rows.
- Argon2id `users.password_hash` values (PHP `PASSWORD_ARGON2ID` hashes verify).
- Session tokens: 128 hex chars, 30-day TTL.
- WebCrypto formats: RSA-OAEP-2048 + RSA-PSS-2048 (SHA-256, salt 32) +
  AES-GCM-256, IndexedDB `gm-chat`/`keys` (`enc`/`sig`), SPKI base64,
  fingerprint = SHA-256 of the base64 public key, ciphertext envelope
  `{v:1,kind,iv,payload,ek,reply}`.
- Canonical deal terms JSON field order (byte-for-byte), so existing
  signatures and seed term hashes still verify. The DB pool uses
  `dateStrings: true` so DATETIME values keep their exact string form.
- Environment variable names (see `.env.example`).
- Legacy `*.html` URLs redirect to the clean routes, query strings included.
- TON non-custodial verification via toncenter v2 (amount / recipient /
  `gm:<deal>` memo / finality). The server never custodies funds or keys.
- Telegram Login Widget + Mini App `initData` HMAC verification, bot
  raw-body `X-Bot-Signature` HMAC, JSON envelope `{success,error?,...}`.

## Legacy bugs fixed during the port

1. `notifications`/`notify` used the DB handle before initializing it.
2. `cleanup` env helper arity; `CLEANUP_KEY` handled explicitly
   (dev fallback only when `GORILLA_DEV=1`).
3. Deal listing query referenced non-existent columns.
4. Market `accept_request` now sets the TON escrow address, uses a deal
   slug (`d_...`), initializes commit-reveal seeds and the `created` event.
5. Verification token insert now populates `code`/`code_hash` and handles
   the `UNIQUE(user_id)` row on re-request.
6. Profile verification refresh uses `check` (plus a `whoami` alias), and
   `emergency_telegram` is included in the auth user.
7. Market `LIMIT`/`OFFSET` coerced to clamped integers.
8. Category/condition/delivery enums normalized across market + dashboard sets.
9. Blob URLs revoked in image compression/chat paths.
10. Logs login-activity section wired to real account data.

## Layout

`src/app` pages + API route handlers, `src/components`
(providers/chrome/common/deals/chat/market/profile), `src/lib` client
utilities + crypto, `src/server` server-only modules, `src/shared`
isomorphic types/chains/i18n (15 languages), `src/styles`, `public/` assets,
`scripts/cleanup.ts`, `tests/` Vitest suites.
