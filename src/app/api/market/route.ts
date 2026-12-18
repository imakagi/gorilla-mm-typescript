import { createHash } from 'node:crypto';
import { execute, query, queryOne, withTransaction, type Db, type Row } from '@/server/db';
import { apiHandler, optionsHandler, HttpError, s, int, mbSubstr } from '@/server/http';
import { requireUser, getUserFromToken } from '@/server/auth';
import { tonEscrowAddress } from '@/server/chains';
import {
  dealSlug, marketSlug, reqSlug, canonicalTerms, dealEvent, seedsInit, saveListingMeta,
} from '@/server/deals';
import { appNotify } from '@/server/notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

async function optionalUser(token: string): Promise<Row | null> {
  if (!token || token.length < 32) return null;
  try {
    return await getUserFromToken(token);
  } catch {
    return null;
  }
}

async function listingShape(row: Row, viewerId: number | null, conn?: Db): Promise<Record<string, unknown>> {
  let images: unknown[] = [];
  if (row.images_json) {
    try {
      const decoded = JSON.parse(row.images_json);
      if (Array.isArray(decoded)) images = decoded;
    } catch { /* keep empty */ }
  }
  const seller = (await queryOne(
    'SELECT username, avatar, verified FROM users WHERE id = ?',
    [Number(row.seller_id)],
    conn,
  )) ?? { username: null, avatar: null, verified: 0 };
  const rc = await queryOne(
    'SELECT COUNT(*) AS c FROM market_requests WHERE listing_id = ? AND status = ?',
    [Number(row.id), 'pending'],
    conn,
  );
  const shape: Record<string, unknown> = {
    public_id: row.public_id,
    seller,
    chain: row.chain,
    asset_symbol: row.asset_symbol,
    amount: row.amount,
    description: row.description,
    title: row.title,
    category: row.category,
    condition: row.condition_val,
    delivery_method: row.delivery_method,
    delivery_eta: row.delivery_eta,
    images,
    status: row.status,
    auto_repost: !!row.auto_repost,
    request_count: Number(row.request_count),
    pending_requests: Number(rc?.c ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
    my_request: null,
  };
  if (viewerId !== null) {
    const myReq = await queryOne(
      `SELECT public_id, status, deal_id FROM market_requests
       WHERE listing_id = ? AND buyer_id = ? ORDER BY id DESC LIMIT 1`,
      [Number(row.id), viewerId],
      conn,
    );
    shape.my_request = myReq ?? null;
  }
  return shape;
}

const ALLOWED_MAGIC = ['ffd8ff', '89504e47', '52494646', '47494638'];

export const POST = apiHandler(async (_req, body) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'post': {
      const user = await requireUser(token);
      if (!user.username) throw new HttpError('Set a username on your profile first.', 400);
      const chain = s(body.chain).trim();
      const symbol = s(body.asset_symbol ?? 'GRAM').trim().toUpperCase() || 'GRAM';
      const amount = s(body.amount).replace(/ /g, '').replace(/,/g, '.').trim();
      const desc = mbSubstr(s(body.description).trim(), 0, 400);
      const title = mbSubstr(s(body.title).trim(), 0, 120);
      const cat = s(body.category).trim().toLowerCase();
      const cond = s(body.condition).trim().toLowerCase();
      const deliv = s(body.delivery_method).trim().toLowerCase();
      const eta = body.delivery_eta_days !== undefined && body.delivery_eta_days !== null &&
        Number.isFinite(Number(body.delivery_eta_days))
        ? int(body.delivery_eta_days)
        : null;
      const autoR = body.auto_repost ? 1 : 0;

      if (!chain) throw new HttpError('Select a chain.', 400);
      if (!amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        throw new HttpError('Enter a valid amount.', 400);
      }
      if (!desc) throw new HttpError('Description is required.', 400);

      const images: { data_url: string; caption: string }[] = [];
      if (Array.isArray(body.images)) {
        for (const img of body.images.slice(0, 8)) {
          const dataUrl = s(img?.data_url);
          if (!dataUrl) continue;
          const m = dataUrl.match(/^data:([a-zA-Z/]+);base64,(.+)$/);
          if (!m || !/^[A-Za-z0-9+/=\s]+$/.test(m[2])) continue;
          const raw = Buffer.from(m[2], 'base64');
          if (raw.length < 4) continue;
          const hex = raw.subarray(0, 4).toString('hex');
          if (!ALLOWED_MAGIC.some((magic) => hex.startsWith(magic))) continue;
          images.push({ data_url: dataUrl, caption: mbSubstr(s(img?.caption).trim(), 0, 100) });
        }
      }
      if (images.length === 0) {
        throw new HttpError(
          'At least one photo is required. Please upload a real image (JPEG, PNG, WebP or GIF).', 400,
        );
      }

      const publicId = marketSlug();
      await execute(
        `INSERT INTO market_listings
           (public_id, seller_id, chain, asset_symbol, amount, description,
            title, category, condition_val, delivery_method, delivery_eta,
            images_json, auto_repost)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [publicId, Number(user.id), chain, symbol, amount, desc,
          title || null, cat || null, cond || null, deliv || null,
          eta, JSON.stringify(images), autoR],
      );
      const row = (await queryOne('SELECT * FROM market_listings WHERE public_id = ?', [publicId]))!;
      return { listing: await listingShape(row, Number(user.id)) };
    }

    case 'list': {
      const user = await optionalUser(token);
      const cat = s(body.category).trim();
      const chain = s(body.chain).trim();
      // Bug 4.2#7: integer coercion + clamp for LIMIT/OFFSET.
      const limit = Math.max(1, Math.min(100, int(body.limit ?? 40, 40)));
      const offset = Math.max(0, int(body.offset ?? 0));
      const where = ['l.status = ?'];
      const params: unknown[] = ['open'];
      if (cat) { where.push('l.category = ?'); params.push(cat); }
      if (chain) { where.push('l.chain = ?'); params.push(chain); }
      const rows = await query(
        `SELECT l.* FROM market_listings l WHERE ${where.join(' AND ')}
         ORDER BY l.created_at DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      const vid = user ? Number(user.id) : null;
      const listings = [];
      for (const r of rows) listings.push(await listingShape(r, vid));
      return { listings };
    }

    case 'get': {
      const user = await optionalUser(token);
      const publicId = s(body.public_id).trim();
      if (!publicId) throw new HttpError('public_id required.', 400);
      const row = await queryOne('SELECT * FROM market_listings WHERE public_id = ?', [publicId]);
      if (!row) throw new HttpError('Listing not found.', 404);
      return { listing: await listingShape(row, user ? Number(user.id) : null) };
    }

    case 'request': {
      const user = await requireUser(token);
      if (!user.username) throw new HttpError('Set a username on your profile first.', 400);
      const publicId = s(body.public_id).trim();
      const message = mbSubstr(s(body.message).trim(), 0, 300);
      if (!publicId) throw new HttpError('public_id required.', 400);
      const listing = await queryOne('SELECT * FROM market_listings WHERE public_id = ?', [publicId]);
      if (!listing) throw new HttpError('Listing not found.', 404);
      if (listing.status !== 'open') throw new HttpError('This listing is no longer open.', 409);
      if (Number(listing.seller_id) === Number(user.id)) {
        throw new HttpError('You cannot request your own listing.', 400);
      }
      const dup = await queryOne(
        'SELECT id FROM market_requests WHERE listing_id = ? AND buyer_id = ? AND status = ?',
        [Number(listing.id), Number(user.id), 'pending'],
      );
      if (dup) throw new HttpError('You already have a pending request on this listing.', 409);

      const reqId = reqSlug();
      await execute(
        'INSERT INTO market_requests (public_id, listing_id, buyer_id, message) VALUES (?,?,?,?)',
        [reqId, Number(listing.id), Number(user.id), message || null],
      );
      await execute(
        'UPDATE market_listings SET request_count = request_count + 1, updated_at = NOW() WHERE id = ?',
        [Number(listing.id)],
      );
      const listingTitle = listing.title || mbSubstr(s(listing.description), 0, 40) + '…';
      await appNotify(
        Number(listing.seller_id), 'market_request',
        `@${user.username ?? 'someone'} wants your listing`,
        listingTitle,
        'market.html',
      );
      return { request_public_id: reqId, message: 'Request sent. The seller will be notified.' };
    }

    case 'cancel_request': {
      const user = await requireUser(token);
      const reqId = s(body.request_public_id).trim();
      if (!reqId) throw new HttpError('request_public_id required.', 400);
      const reqRow = await queryOne('SELECT * FROM market_requests WHERE public_id = ?', [reqId]);
      if (!reqRow) throw new HttpError('Request not found.', 404);
      if (Number(reqRow.buyer_id) !== Number(user.id)) throw new HttpError('Not your request.', 403);
      if (reqRow.status !== 'pending') {
        throw new HttpError(`Request is already ${reqRow.status}.`, 409);
      }
      const upd = await execute(
        "UPDATE market_requests SET status = 'cancelled' WHERE public_id = ? AND status = 'pending'",
        [reqId],
      );
      if (upd.affectedRows === 0) throw new HttpError('Request state changed. Reload and try again.', 409);
      return { message: 'Request cancelled.' };
    }

    case 'accept_request': {
      const user = await requireUser(token);
      const reqId = s(body.request_public_id).trim();
      if (!reqId) throw new HttpError('request_public_id required.', 400);
      const reqRow = await queryOne('SELECT * FROM market_requests WHERE public_id = ?', [reqId]);
      if (!reqRow) throw new HttpError('Request not found.', 404);
      if (reqRow.status !== 'pending') {
        throw new HttpError(`Request is already ${reqRow.status}.`, 409);
      }
      const listing = await queryOne('SELECT * FROM market_listings WHERE id = ?', [Number(reqRow.listing_id)]);
      if (!listing) throw new HttpError('Listing not found.', 404);
      if (Number(listing.seller_id) !== Number(user.id)) throw new HttpError('Not your listing.', 403);
      if (listing.status !== 'open') {
        throw new HttpError(`Listing is already ${listing.status}.`, 409);
      }
      const buyer = await queryOne('SELECT username FROM users WHERE id = ?', [Number(reqRow.buyer_id)]);
      if (!buyer?.username) throw new HttpError('Buyer has no username set.', 400);

      // Bug 4.2#4: real escrow address + d_ slug (legacy wrote '' and mk...).
      const sellerAddress = tonEscrowAddress();
      if (sellerAddress === '') {
        throw new HttpError('Escrow contract not configured. Contact support.', 503);
      }
      const dealPublicId = dealSlug();
      let declinedBuyerIds: number[] = [];
      try {
        await withTransaction(async (conn) => {
          const pending = await query(
            `SELECT buyer_id FROM market_requests
             WHERE listing_id = ? AND status = 'pending' AND public_id != ?`,
            [Number(listing.id), reqId],
            conn,
          );
          declinedBuyerIds = pending.map((r) => Number(r.buyer_id));

          const res = await execute(
            `INSERT INTO deals
               (public_id, initiator_id, counter_id, role_initiator,
                chain, asset_symbol, amount, seller_address, description, status)
             VALUES (?,?,?,?,?,?,?,?,?,'proposed')`,
            [dealPublicId, Number(listing.seller_id), Number(reqRow.buyer_id), 'seller',
              listing.chain, listing.asset_symbol, listing.amount, sellerAddress, listing.description],
            conn,
          );
          const dealDbId = res.insertId;

          // Commit-reveal + created event, same as deals create.
          const deal = (await queryOne('SELECT * FROM deals WHERE id = ?', [dealDbId], conn))!;
          const termsHash = createHash('sha256').update(canonicalTerms(deal)).digest('hex');
          await seedsInit(dealDbId, termsHash, conn);
          await dealEvent(dealDbId, Number(user.id), 'created', null, conn);

          if (listing.title || listing.category || listing.condition_val ||
              listing.delivery_method || listing.delivery_eta !== null) {
            await saveListingMeta(dealDbId, {
              title: listing.title,
              category: listing.category,
              condition: listing.condition_val,
              delivery_method: listing.delivery_method,
              delivery_eta_days: listing.delivery_eta,
            }, conn);
          }
          if (listing.images_json) {
            let imgs: any[] = [];
            try { imgs = JSON.parse(listing.images_json); } catch { imgs = []; }
            if (Array.isArray(imgs)) {
              for (let pos = 0; pos < imgs.length; pos++) {
                const dataUrl = s(imgs[pos]?.data_url);
                if (!dataUrl) continue;
                let mime = 'image/jpeg';
                let data = dataUrl;
                const m = dataUrl.match(/^data:([a-zA-Z/]+);base64,(.+)$/);
                if (m) { mime = m[1]; data = m[2]; }
                await execute(
                  `INSERT INTO deal_listing_images (deal_id, position, mime_type, image_data, caption)
                   VALUES (?,?,?,?,?)`,
                  [dealDbId, pos, mime, data, imgs[pos]?.caption ?? null],
                  conn,
                );
              }
            }
          }

          const accepted = await execute(
            `UPDATE market_requests SET status = 'accepted', deal_id = ?
             WHERE public_id = ? AND status = 'pending'`,
            [dealPublicId, reqId],
            conn,
          );
          if (accepted.affectedRows === 0) {
            throw new HttpError('Request state changed. Reload and try again.', 409);
          }
          await execute(
            `UPDATE market_requests SET status = 'declined'
             WHERE listing_id = ? AND status = 'pending' AND public_id != ?`,
            [Number(listing.id), reqId],
            conn,
          );
          const closed = await execute(
            `UPDATE market_listings SET status = 'closed', updated_at = NOW()
             WHERE id = ? AND status = 'open'`,
            [Number(listing.id)],
            conn,
          );
          if (closed.affectedRows === 0) {
            throw new HttpError('Listing state changed. Reload and try again.', 409);
          }
        });
      } catch (e) {
        if (e instanceof HttpError) throw e;
        console.error('[market] accept_request failed:', (e as Error).message);
        throw new HttpError('Could not create deal. Please try again.', 500);
      }

      const listingTitle = listing.title || mbSubstr(s(listing.description), 0, 40) + '…';
      await appNotify(
        Number(reqRow.buyer_id), 'market_accepted',
        `@${user.username ?? 'the seller'} accepted your request`,
        `Your escrow deal is ready. ${listingTitle}`,
        `deal.html?id=${dealPublicId}`,
      );
      for (const buyerId of declinedBuyerIds) {
        await appNotify(
          buyerId, 'market_declined',
          'Your request was not selected',
          `${listingTitle} — the seller chose another buyer.`,
          'market.html',
        );
      }
      return {
        deal_public_id: dealPublicId,
        message: 'Deal created. Both parties can now sign and proceed.',
      };
    }

    case 'cancel_post': {
      const user = await requireUser(token);
      const publicId = s(body.public_id).trim();
      const autoR = !!body.auto_repost;
      if (!publicId) throw new HttpError('public_id required.', 400);
      const listing = await queryOne('SELECT * FROM market_listings WHERE public_id = ?', [publicId]);
      if (!listing) throw new HttpError('Listing not found.', 404);
      if (Number(listing.seller_id) !== Number(user.id)) throw new HttpError('Not your listing.', 403);
      if (listing.status !== 'open') {
        throw new HttpError(`Listing is already ${listing.status}.`, 409);
      }
      await execute(
        "UPDATE market_requests SET status = 'declined' WHERE listing_id = ? AND status = 'pending'",
        [Number(listing.id)],
      );
      const upd = await execute(
        `UPDATE market_listings SET status = 'cancelled', updated_at = NOW()
         WHERE id = ? AND status = 'open'`,
        [Number(listing.id)],
      );
      if (upd.affectedRows === 0) throw new HttpError('Listing state changed. Reload and try again.', 409);

      let newPublicId: string | null = null;
      if (autoR) {
        newPublicId = marketSlug();
        await execute(
          `INSERT INTO market_listings
             (public_id, seller_id, chain, asset_symbol, amount, description,
              title, category, condition_val, delivery_method, delivery_eta,
              images_json, auto_repost)
           SELECT ?, seller_id, chain, asset_symbol, amount, description,
                  title, category, condition_val, delivery_method, delivery_eta,
                  images_json, auto_repost
           FROM market_listings WHERE id = ?`,
          [newPublicId, Number(listing.id)],
        );
      }
      return {
        message: autoR ? 'Listing cancelled and re-posted to the market.' : 'Listing cancelled.',
        new_public_id: newPublicId,
      };
    }

    case 'my_posts': {
      const user = await requireUser(token);
      const rows = await query(
        'SELECT * FROM market_listings WHERE seller_id = ? ORDER BY created_at DESC LIMIT 50',
        [Number(user.id)],
      );
      const listings = [];
      for (const r of rows) listings.push(await listingShape(r, Number(user.id)));
      return { listings };
    }

    case 'my_requests': {
      const user = await requireUser(token);
      const requests = await query(
        `SELECT r.public_id, r.status, r.deal_id, r.created_at,
                l.public_id AS listing_public_id,
                l.description AS listing_desc,
                l.amount, l.asset_symbol, l.chain,
                l.status AS listing_status
         FROM market_requests r
         JOIN market_listings l ON l.id = r.listing_id
         WHERE r.buyer_id = ?
         ORDER BY r.created_at DESC LIMIT 50`,
        [Number(user.id)],
      );
      return { requests };
    }

    case 'listing_requests': {
      const user = await requireUser(token);
      const publicId = s(body.public_id).trim();
      if (!publicId) throw new HttpError('public_id required.', 400);
      const listing = await queryOne('SELECT * FROM market_listings WHERE public_id = ?', [publicId]);
      if (!listing) throw new HttpError('Listing not found.', 404);
      if (Number(listing.seller_id) !== Number(user.id)) throw new HttpError('Not your listing.', 403);
      const requests = await query(
        `SELECT r.public_id, r.status, r.deal_id, r.message, r.created_at,
                u.username AS buyer_username,
                u.avatar AS buyer_avatar,
                u.verified AS buyer_verified
         FROM market_requests r
         JOIN users u ON u.id = r.buyer_id
         WHERE r.listing_id = ?
         ORDER BY r.created_at ASC`,
        [Number(listing.id)],
      );
      return { listing: await listingShape(listing, Number(user.id)), requests };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
