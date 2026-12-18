import { createHash } from 'node:crypto';
import { execute, query, queryOne, type Row } from '@/server/db';
import {
  apiHandler, optionsHandler, HttpError, s, int, byteLen, mbSubstr, tgEscape,
} from '@/server/http';
import { requireUser, mysqlDatetime } from '@/server/auth';
import { chainById, chainValidateTx } from '@/shared/chains';
import { tonEscrowAddress, tonDealMemo, chainVerifyTx } from '@/server/chains';
import {
  dealSlug, canonicalTerms, dealBuyerId, dealSellerId, loadDealByPublic,
  userCanViewDeal, dealEvent, transition, cancelGuard, disputeGuard, parseMysqlUtc,
  seedsInit, seedsSetClientSeed, seedsReveal, seedsToPublic, saveListingMeta,
  listingToPublic, dealToPublic,
} from '@/server/deals';
import { appNotify } from '@/server/notifications';
import { telegramNotify } from '@/server/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

async function loadViewable(user: Row, publicId: string): Promise<Row> {
  const deal = await loadDealByPublic(publicId);
  if (!deal || !userCanViewDeal(user, deal)) throw new HttpError('Deal not found.', 404);
  return deal;
}

function normalizeAmount(raw: string): string {
  let amount = raw.trim().replace(/ /g, '').replace(/,/g, '.');
  if ((amount.match(/\./g) ?? []).length > 1) {
    const first = amount.indexOf('.');
    amount = amount.slice(0, first + 1) + amount.slice(first + 1).replace(/\./g, '');
  }
  return amount;
}

export const POST = apiHandler(async (_req, body) => {
  const action = s(body.action);
  const token = s(body.token);
  const publicId = s(body.public_id).trim();

  switch (action) {
    case 'create': {
      const user = await requireUser(token);
      let counterUsername = s(body.counter_username).trim();
      if (counterUsername.startsWith('@')) counterUsername = counterUsername.replace(/^@+/, '');
      const role = s(body.role);
      const chain = 'ton';
      const amount = normalizeAmount(s(body.amount ?? '0'));
      const description = s(body.description).trim();
      let deadline: string | null = null;

      if (!['buyer', 'seller'].includes(role)) {
        throw new HttpError('Pick whether you are buyer or seller.', 400);
      }
      if (counterUsername === '') throw new HttpError("Enter the other party's username.", 400);
      if (counterUsername.toLowerCase() === s(user.username).toLowerCase()) {
        throw new HttpError("You can't deal with yourself.", 400);
      }
      const meta = chainById(chain);
      if (!meta) throw new HttpError('GRAM support is currently offline. Please try again shortly.', 503);
      if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) {
        throw new HttpError('Enter a valid amount greater than zero.', 400);
      }
      const sellerAddress = tonEscrowAddress();
      if (sellerAddress === '') {
        throw new HttpError('Escrow contract not configured. Contact support.', 503);
      }
      if (description === '' || byteLen(description) > 500) {
        throw new HttpError("Describe what's being delivered (1-500 chars).", 400);
      }
      if (body.deadline_at) {
        const raw = s(body.deadline_at);
        const ts = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
          ? parseMysqlUtc(raw)
          : Math.floor(Date.parse(raw) / 1000);
        if (!ts || ts < Math.floor(Date.now() / 1000)) {
          throw new HttpError('Deadline must be in the future.', 400);
        }
        deadline = mysqlDatetime(new Date(ts * 1000));
      }
      const counter = await queryOne('SELECT * FROM users WHERE LOWER(username) = LOWER(?)', [counterUsername]);
      if (!counter) throw new HttpError('No Gorilla MM user with that username.', 404);
      if (!user.username) throw new HttpError('Set a username on your profile first.', 400);

      const newPublicId = dealSlug();
      const res = await execute(
        `INSERT INTO deals
           (public_id, initiator_id, counter_id, role_initiator,
            chain, asset_symbol, amount, seller_address, description, deadline_at, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,'proposed')`,
        [newPublicId, Number(user.id), Number(counter.id), role, chain, meta.symbol,
          amount, sellerAddress, description, deadline],
      );
      const dealId = res.insertId;
      await dealEvent(dealId, Number(user.id), 'created');
      const deal = (await queryOne('SELECT * FROM deals WHERE id = ?', [dealId]))!;
      const canonical = canonicalTerms(deal);
      await seedsInit(dealId, createHash('sha256').update(canonical).digest('hex'));

      const clientSeed = s(body.client_seed).trim();
      if (clientSeed !== '' && /^[0-9a-f]{32,128}$/i.test(clientSeed)) {
        await seedsSetClientSeed(dealId, Number(user.id), Number(user.id), clientSeed);
      }
      if (role === 'seller' && body.listing && typeof body.listing === 'object') {
        await saveListingMeta(dealId, body.listing);
      }
      await appNotify(
        Number(counter.id), 'deal_proposed',
        `New deal proposal from @${user.username}`,
        `Amount: ${amount} ${meta.symbol} · ${mbSubstr(description, 0, 120)}`,
        `deal.html?id=${newPublicId}`,
      );
      return {
        public_id: newPublicId,
        canonical_doc: canonical,
        deal: await dealToPublic(deal, Number(user.id)),
      };
    }

    case 'sign': {
      const user = await requireUser(token);
      const signedDoc = s(body.signed_doc);
      const signature = s(body.signature);
      const keyFpr = s(body.key_fpr);
      if (publicId === '' || signedDoc === '' || signature === '' || keyFpr === '') {
        throw new HttpError('Missing signature fields.', 400);
      }
      const deal = await loadViewable(user, publicId);
      if (signedDoc !== canonicalTerms(deal)) {
        throw new HttpError("The terms you signed don't match the current deal.", 409);
      }
      await execute(
        `INSERT INTO deal_signatures (deal_id, user_id, signed_doc, signature, key_fpr)
         VALUES (?,?,?,?,?)
         ON DUPLICATE KEY UPDATE signed_doc = VALUES(signed_doc),
                                 signature = VALUES(signature),
                                 key_fpr = VALUES(key_fpr),
                                 signed_at = NOW()`,
        [Number(deal.id), Number(user.id), signedDoc, signature, keyFpr],
      );
      await dealEvent(Number(deal.id), Number(user.id), 'signed');
      return { public_id: publicId };
    }

    case 'accept': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      if (Number(user.id) !== Number(deal.counter_id)) {
        throw new HttpError('Only the counterparty can accept.', 403);
      }
      if (deal.status !== 'proposed') throw new HttpError('Deal is not pending acceptance.', 409);
      const sigRows = await query('SELECT user_id FROM deal_signatures WHERE deal_id = ?', [Number(deal.id)]);
      const signers = sigRows.map((r) => Number(r.user_id));
      const needSign = !signers.includes(Number(user.id));
      const needInitiator = !signers.includes(Number(deal.initiator_id));
      if (needSign || needInitiator) {
        throw new HttpError('Both parties must sign the terms first.', 409, {
          canonical_doc: canonicalTerms(deal),
          need_sign: needSign,
        });
      }
      await transition(Number(deal.id), 'accepted', ['proposed']);
      await dealEvent(Number(deal.id), Number(user.id), 'accepted');
      await dealEvent(Number(deal.id), Number(user.id), 'chat_unlocked');
      await appNotify(
        Number(deal.initiator_id), 'deal_accepted',
        `Deal accepted by @${user.username}`,
        'Chat is now unlocked. If you are the buyer, pay to lock the deal in.',
        `deal.html?id=${publicId}`,
      );
      const fresh = (await loadDealByPublic(publicId))!;
      return { deal: await dealToPublic(fresh, Number(user.id)) };
    }

    case 'cancel': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      const guard = cancelGuard(deal, Number(user.id));
      if (!guard.ok) throw new HttpError(guard.error, guard.status, guard.data);
      await transition(Number(deal.id), 'cancelled', ['proposed', 'accepted']);
      await dealEvent(Number(deal.id), Number(user.id), 'cancelled');
      await seedsReveal(Number(deal.id));
      const other = Number(user.id) === Number(deal.initiator_id)
        ? Number(deal.counter_id) : Number(deal.initiator_id);
      await appNotify(other, 'deal_cancelled', `Deal cancelled by @${user.username}`, null, `deal.html?id=${publicId}`);
      return { public_id: publicId, status: 'cancelled' };
    }

    case 'submit_tx': {
      const user = await requireUser(token);
      const txHash = s(body.tx_hash).trim();
      const deal = await loadViewable(user, publicId);
      if (Number(user.id) !== dealBuyerId(deal)) {
        throw new HttpError('Only the buyer can submit the payment tx.', 403);
      }
      if (deal.status !== 'accepted') throw new HttpError('Deal must be accepted before funding.', 409);
      if (!chainValidateTx(deal.chain, txHash)) {
        throw new HttpError("That doesn't look like a valid transaction hash for this chain.", 400);
      }
      const upd = await execute(
        "UPDATE deals SET tx_hash = ?, status = 'funded' WHERE id = ? AND status = 'accepted'",
        [txHash, Number(deal.id)],
      );
      if (upd.affectedRows === 0) throw new HttpError('Deal state changed. Reload and try again.', 409);
      await dealEvent(Number(deal.id), Number(user.id), 'funded', { tx_hash: txHash });

      const r = await chainVerifyTx(
        deal.chain, txHash, deal.seller_address, String(deal.amount), tonDealMemo(deal.public_id),
      );
      if (r.ok && r.verified) {
        await execute(
          'UPDATE deals SET tx_verified = 1, tx_verified_at = NOW(), tx_block = ? WHERE id = ?',
          [r.block ?? null, Number(deal.id)],
        );
        await dealEvent(Number(deal.id), null, 'tx_verified', r as unknown as Record<string, unknown>);
      } else {
        await execute('UPDATE deals SET tx_check_count = tx_check_count + 1 WHERE id = ?', [Number(deal.id)]);
      }

      const sellerId = dealSellerId(deal);
      const buyerId = dealBuyerId(deal);
      const parties = await query(
        'SELECT id, username, emergency_telegram FROM users WHERE id IN (?, ?)',
        [sellerId, buyerId],
      );
      const byId = new Map(parties.map((p) => [Number(p.id), p]));
      const sellerRow = byId.get(sellerId) ?? { username: '?', emergency_telegram: null };
      const buyerRow = byId.get(buyerId) ?? { username: '?', emergency_telegram: null };
      const sellerEmergency = s(sellerRow.emergency_telegram).trim();
      const buyerEmergency = s(buyerRow.emergency_telegram).trim();
      const sellerLine = sellerEmergency ? `\nSeller emergency contact: ${tgEscape(sellerEmergency)}` : '';
      const buyerLine = buyerEmergency ? `\nBuyer emergency contact: ${tgEscape(buyerEmergency)}` : '';

      await telegramNotify(
        sellerId, 'deal',
        `🟢 <b>Deal commenced</b>\nBuyer @${tgEscape(buyerRow.username)} has funded the deal.\n` +
          `Tx: <code>${tgEscape(mbSubstr(txHash, 0, 24))}…</code>\n` +
          `Amount: ${tgEscape(String(deal.amount))} ${tgEscape(deal.asset_symbol)}${buyerLine}\n` +
          `Verifying on-chain… You'll be cleared to deliver shortly.`,
      );
      await telegramNotify(
        buyerId, 'deal',
        `🟢 <b>Deal commenced</b>\nYou funded the deal with @${tgEscape(sellerRow.username)}.\n` +
          `Tx: <code>${tgEscape(mbSubstr(txHash, 0, 24))}…</code>${sellerLine}`,
      );
      await appNotify(
        sellerId, 'deal_commenced',
        `Deal commenced — @${buyerRow.username} funded`,
        'Verify on-chain, then mark delivered.',
        `deal.html?id=${publicId}`,
      );
      await appNotify(
        buyerId, 'deal_commenced',
        'Payment submitted — verifying on-chain',
        null,
        `deal.html?id=${publicId}`,
      );
      const fresh = (await loadDealByPublic(publicId))!;
      return { deal: await dealToPublic(fresh, Number(user.id)) };
    }

    case 'recheck_tx': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      if (!deal.tx_hash) throw new HttpError('No tx submitted yet.', 400);
      if (Number(deal.tx_verified) === 1) {
        return { deal: await dealToPublic(deal, Number(user.id)), verified: true };
      }
      const r = await chainVerifyTx(
        deal.chain, deal.tx_hash, deal.seller_address, String(deal.amount), tonDealMemo(deal.public_id),
      );
      if (r.ok && r.verified) {
        await execute(
          'UPDATE deals SET tx_verified = 1, tx_verified_at = NOW(), tx_block = ? WHERE id = ?',
          [r.block ?? null, Number(deal.id)],
        );
        await dealEvent(Number(deal.id), null, 'tx_verified', r as unknown as Record<string, unknown>);
        await telegramNotify(
          dealSellerId(deal), 'deal',
          `✅ <b>Payment confirmed on-chain</b>\nDeal ${tgEscape(publicId)} is now funded. You may deliver.`,
        );
      } else {
        await execute('UPDATE deals SET tx_check_count = tx_check_count + 1 WHERE id = ?', [Number(deal.id)]);
      }
      const fresh = (await loadDealByPublic(publicId))!;
      return { deal: await dealToPublic(fresh, Number(user.id)), check: r };
    }

    case 'mark_delivered': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      if (Number(user.id) !== dealSellerId(deal)) {
        throw new HttpError('Only the seller can mark delivery.', 403);
      }
      if (deal.status !== 'funded') throw new HttpError('Deal must be funded first.', 409);
      await transition(Number(deal.id), 'delivered', ['funded']);
      await dealEvent(Number(deal.id), Number(user.id), 'delivered');
      await appNotify(
        dealBuyerId(deal), 'deal_delivered',
        `Seller @${user.username} marked the deal delivered`,
        'Confirm receipt to release funds.',
        `deal.html?id=${publicId}`,
      );
      const fresh = (await loadDealByPublic(publicId))!;
      return { deal: await dealToPublic(fresh, Number(user.id)) };
    }

    case 'confirm_received': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      if (Number(user.id) !== dealBuyerId(deal)) {
        throw new HttpError('Only the buyer can confirm receipt.', 403);
      }
      if (deal.status !== 'delivered') throw new HttpError('Deal must be delivered first.', 409);
      await transition(Number(deal.id), 'completed', ['delivered']);
      await dealEvent(Number(deal.id), Number(user.id), 'completed');
      await seedsReveal(Number(deal.id));
      await appNotify(
        dealSellerId(deal), 'deal_completed',
        `Deal sealed by @${user.username}`,
        'Buyer confirmed receipt.',
        `deal.html?id=${publicId}`,
      );
      const fresh = (await loadDealByPublic(publicId))!;
      return { deal: await dealToPublic(fresh, Number(user.id)) };
    }

    case 'open_dispute': {
      const user = await requireUser(token);
      const reason = s(body.reason).trim();
      const deal = await loadViewable(user, publicId);
      if (!['funded', 'delivered', 'completed'].includes(deal.status)) {
        throw new HttpError(
          'Disputes can only be opened on funded, delivered, or recently completed deals.', 409,
        );
      }
      if (reason === '' || byteLen(reason) > 1000) {
        throw new HttpError('Provide a reason (1-1000 chars) when opening a dispute.', 400);
      }
      let completedAt: string | null = null;
      if (deal.status === 'completed') {
        const row = await queryOne(
          `SELECT created_at FROM deal_events WHERE deal_id = ? AND event_kind = 'completed'
           ORDER BY id ASC LIMIT 1`,
          [Number(deal.id)],
        );
        completedAt = row?.created_at ?? null;
      }
      const guard = disputeGuard(deal, completedAt);
      if (!guard.ok) throw new HttpError(guard.error, guard.status, guard.data);
      await transition(Number(deal.id), 'disputed', ['funded', 'delivered', 'completed']);
      await dealEvent(Number(deal.id), Number(user.id), 'disputed', { reason: mbSubstr(reason, 0, 200) });
      await execute(
        'INSERT INTO deal_evidence (deal_id, submitter_id, kind, body) VALUES (?,?,?,?)',
        [Number(deal.id), Number(user.id), 'text', reason],
      );
      const other = Number(user.id) === Number(deal.initiator_id)
        ? Number(deal.counter_id) : Number(deal.initiator_id);
      await appNotify(
        other, 'deal_disputed',
        `@${user.username} opened a dispute`,
        'Add your evidence in the deal page.',
        `deal.html?id=${publicId}`,
      );
      const fresh = (await loadDealByPublic(publicId))!;
      return { deal: await dealToPublic(fresh, Number(user.id)) };
    }

    case 'add_evidence': {
      const user = await requireUser(token);
      const evidenceBody = s(body.body).trim();
      const evidenceKind = ['text', 'image', 'url'].includes(s(body.kind)) ? s(body.kind) : 'text';
      const deal = await loadViewable(user, publicId);
      if (deal.status !== 'disputed') {
        throw new HttpError('Evidence can only be added during a dispute.', 409);
      }
      const cap = evidenceKind === 'image' ? 2_000_000 : 4000;
      if (evidenceBody === '' || byteLen(evidenceBody) > cap) {
        throw new HttpError(evidenceKind === 'image' ? 'Evidence image is too large.' : 'Evidence must be 1-4000 chars.', 400);
      }
      if (evidenceKind === 'image' && !/^data:image\/(jpe?g|png|webp|gif);base64,/.test(evidenceBody)) {
        throw new HttpError('Evidence image must be a JPEG, PNG, WebP or GIF data URL.', 400);
      }
      if (evidenceKind === 'url' && !/^https?:\/\//i.test(evidenceBody)) {
        throw new HttpError('Evidence URL must start with http:// or https://.', 400);
      }
      await execute(
        'INSERT INTO deal_evidence (deal_id, submitter_id, kind, body) VALUES (?,?,?,?)',
        [Number(deal.id), Number(user.id), evidenceKind, evidenceBody],
      );
      await dealEvent(Number(deal.id), Number(user.id), 'evidence_added');
      return { public_id: publicId };
    }

    case 'set_listing': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      if (Number(user.id) !== dealSellerId(deal)) {
        throw new HttpError('Only the seller can edit the listing.', 403);
      }
      if (!['proposed', 'accepted'].includes(deal.status)) {
        throw new HttpError('Listing is locked once the deal is funded.', 409);
      }
      if (!body.listing || typeof body.listing !== 'object' || Array.isArray(body.listing)) {
        throw new HttpError('Missing listing payload.', 400);
      }
      await saveListingMeta(Number(deal.id), body.listing);
      return { listing: await listingToPublic(Number(deal.id)) };
    }

    case 'get_listing': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      return { listing: await listingToPublic(Number(deal.id)) };
    }

    case 'set_client_seed': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      const clientSeed = s(body.client_seed).trim();
      if (!/^[0-9a-f]{32,128}$/i.test(clientSeed)) {
        throw new HttpError('Client seed must be 32-128 hex chars.', 400);
      }
      await seedsSetClientSeed(Number(deal.id), Number(user.id), Number(deal.initiator_id), clientSeed);
      return { trust: await seedsToPublic(Number(deal.id)) };
    }

    case 'get_trust': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      const trust = await seedsToPublic(Number(deal.id));
      const fpRows = await query(
        `SELECT u.username AS username, k.fingerprint AS fingerprint, u.id AS uid
         FROM users u LEFT JOIN user_keys k ON k.user_id = u.id
         WHERE u.id IN (?, ?)`,
        [Number(deal.initiator_id), Number(deal.counter_id)],
      );
      const parties = fpRows.map((r) => ({
        role: Number(r.uid) === dealBuyerId(deal) ? 'buyer' : 'seller',
        username: r.username,
        key_fingerprint: r.fingerprint,
      }));
      const sigRows = await query(
        'SELECT user_id, signed_at FROM deal_signatures WHERE deal_id = ?',
        [Number(deal.id)],
      );
      const signatures: Record<string, unknown> = {};
      for (const r of sigRows) signatures[String(r.user_id)] = r.signed_at;
      return {
        public_id: deal.public_id,
        status: deal.status,
        trust,
        parties,
        signatures,
        canonical_doc: canonicalTerms(deal),
        crypto: {
          identity_signing: 'RSA-PSS-2048 + SHA-256',
          message_encryption: 'RSA-OAEP-2048 + AES-GCM-256',
          key_fingerprint_alg: 'SHA-256(SPKI public key, base64)',
          seed_algorithm: 'SHA-256 commit/reveal',
          combined_fingerprint: 'SHA-256(server_seed | client_seed_initiator | client_seed_counter | terms_hash)',
        },
      };
    }

    case 'list': {
      const user = await requireUser(token);
      const rows = await query(
        `SELECT * FROM deals WHERE initiator_id = ? OR counter_id = ?
         ORDER BY updated_at DESC LIMIT 200`,
        [Number(user.id), Number(user.id)],
      );
      const deals = [];
      for (const d of rows) deals.push(await dealToPublic(d, Number(user.id)));
      return { deals };
    }

    case 'live_state': {
      const user = await requireUser(token);
      const sinceEventId = Math.max(0, int(body.since_event_id));
      const rows = await query(
        `SELECT id, public_id, status, updated_at, tx_verified
         FROM deals WHERE initiator_id = ? OR counter_id = ?
         ORDER BY updated_at DESC LIMIT 200`,
        [Number(user.id), Number(user.id)],
      );
      const compact = [];
      let hashAccum = '';
      const dealIds: number[] = [];
      for (const r of rows) {
        dealIds.push(Number(r.id));
        compact.push({
          public_id: r.public_id,
          status: r.status,
          updated_at: r.updated_at,
          tx_verified: !!r.tx_verified,
        });
        hashAccum += `${r.id}:${r.status}:${r.updated_at}:${Number(r.tx_verified)}|`;
      }
      const stateHash = createHash('sha256').update(hashAccum).digest('hex').slice(0, 16);
      const newEvents = [];
      let maxEventId = sinceEventId;
      if (dealIds.length) {
        const placeholders = dealIds.map(() => '?').join(',');
        const events = await query(
          `SELECT e.id, e.deal_id, e.actor_id, e.event_kind, e.payload, e.created_at,
                  d.public_id
           FROM deal_events e JOIN deals d ON d.id = e.deal_id
           WHERE e.deal_id IN (${placeholders}) AND e.id > ?
           ORDER BY e.id ASC LIMIT 100`,
          [...dealIds, sinceEventId],
        );
        for (const e of events) {
          maxEventId = Math.max(maxEventId, Number(e.id));
          newEvents.push({
            id: Number(e.id),
            deal_public: e.public_id,
            actor_id: e.actor_id !== null ? Number(e.actor_id) : null,
            event_kind: e.event_kind,
            created_at: e.created_at,
          });
        }
      }
      return {
        state_hash: stateHash,
        deals: compact,
        new_events: newEvents,
        max_event_id: maxEventId,
        self_id: Number(user.id),
        server_time: mysqlDatetime(new Date()),
      };
    }

    case 'get': {
      const user = await requireUser(token);
      const deal = await loadViewable(user, publicId);
      const events = await query(
        'SELECT actor_id, event_kind, payload, created_at FROM deal_events WHERE deal_id = ? ORDER BY id ASC',
        [Number(deal.id)],
      );
      let evidence: Row[] = [];
      if (['disputed', 'resolved'].includes(deal.status)) {
        evidence = await query(
          `SELECT e.id, e.kind, e.body, e.created_at, u.username
           FROM deal_evidence e JOIN users u ON u.id = e.submitter_id
           WHERE e.deal_id = ? ORDER BY e.id ASC`,
          [Number(deal.id)],
        );
      }
      const signatures = await query(
        `SELECT s.signed_doc, s.signature, s.key_fpr, s.signed_at, u.username
         FROM deal_signatures s JOIN users u ON u.id = s.user_id
         WHERE s.deal_id = ?`,
        [Number(deal.id)],
      );
      return {
        deal: await dealToPublic(deal, Number(user.id)),
        canonical_doc: canonicalTerms(deal),
        events,
        evidence,
        signatures,
      };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
