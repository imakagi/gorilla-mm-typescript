# Gorilla MM — TypeScript

Signed peer-to-peer crypto deals with on-chain payment verification,
rebuilt full-stack in TypeScript. Two parties agree on terms, both sign
the canonical agreement in the browser, the buyer pays on TON, and the
server verifies the transaction on-chain before the deal moves forward.
Gorilla MM never custodies funds.

![Gorilla MM sign-in](docs/screenshot-login.png)

## How a deal flows

`proposed → accepted → funded → delivered → completed`

Either party can open a dispute from an active state; disputed deals
freeze until resolved. Cancellation is only possible before funding
(24h cool-off once accepted).

1. Seller creates a deal (or posts a listing on the open market).
2. Both parties sign the canonical deal terms with their RSA-PSS keys.
   Signatures and the signed document are stored verbatim, so anyone
   can re-verify them later. Commit-reveal seeds seal the terms hash.
3. Buyer pays the escrow address on TON with the `gm:<deal>` memo.
4. Server checks the transaction against the chain via toncenter:
   amount, recipient and memo must all match.
5. Seller delivers, buyer confirms, deal completes.
6. In-app + Telegram notifications ping both parties on state changes.

## Features

- Deal state machine with signed terms, evidence uploads and disputes
- Open market: public listings, buyer requests, accept-to-deal
- TON payment verification (amount / recipient / memo, finality check)
- End-to-end encrypted chat (RSA-OAEP + AES-GCM, RSA-PSS signatures),
  per-deal rooms, keys never leave the browser (IndexedDB)
- Accounts with Argon2id passwords, TOTP 2FA, Telegram login/linking,
  saved wallets, trust logs, 9-char Telegram account verification
- In-app (SSE live) + Telegram notifications, 15-language UI (RTL Arabic),
  dark/light themes

## Stack

Next.js (App Router) + React TSX, strict TypeScript end to end:
typed API route handlers, `mysql2/promise`, Argon2id, zod, lucide icons.
No PHP, no Composer, no CDN dependencies. MySQL/MariaDB schema, WebCrypto
formats, TON and Telegram contracts are preserved from the original
PHP build — existing data keeps working. See
[`docs/typescript-migration.md`](docs/typescript-migration.md).

```text
src/app         pages + /api route handlers
src/components  providers, chrome, deals, chat, market, profile
src/lib         client API, WebCrypto E2E, QR, image, sound
src/server      env, DB pool, auth, chains, deals, telegram, verify
src/shared      types, chain metadata, i18n dictionaries
scripts/        cleanup CLI        tests/   Vitest suites
```

## Run locally

```bash
npm ci
cp .env.example .env        # fill in DB + secrets
mysql -u root -p -e "CREATE DATABASE gorilla_mm"
mysql -u root -p gorilla_mm < schema.sql
npm run dev                 # http://localhost:3000
```

Production: `npm run build && npm start` behind your reverse proxy.
`schema.sql` is the single source of truth for a fresh install; older
upgrade steps live in `docs/migrations/`. Chat/signing need a secure
context (HTTPS or localhost) for WebCrypto.

## Scripts

```bash
npm run dev        # Next.js dev server
npm run build      # production build
npm start          # serve production build
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit (strict)
npm test           # Vitest
npm run cleanup    # purge 48h chat/logs, expired sessions/deals
```

## Tests

Vitest suites cover amount matching, TON address normalization, canonical
deal terms, TOTP, Telegram widget/initData HMACs, bot HMAC, Argon2id
compatibility, origin/CIDR checks and deal state-machine guards
(24h cancel lock, 5h dispute window). CI runs typecheck, lint, tests
and a production build on Node 22.

## Security notes

- Secrets come from the environment only; weak placeholders are refused
  outside `GORILLA_DEV=1`. See `.env.example`.
- Non-custodial by design: payment goes buyer → escrow/seller on TON,
  the server only verifies. No private keys server-side.
- Rate-limited auth/verification, generic client errors, CSP with
  per-request nonces, security headers, origin + trusted-proxy checks,
  masked bot tokens (raw tokens are never returned to the client).

## Docs

- `docs/typescript-migration.md` — what changed, what stayed identical
- `docs/database.md` — schema and upgrade notes
- `docs/verification.md` — account verification system
- `docs/changelog.md` — version history

## Status

Working product, actively developed. Dispute juror tables exist in the
schema; the council voting flow is not wired up yet.

## License

MIT
