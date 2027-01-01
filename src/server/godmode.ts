import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Server-side god-mode intake for public subscribers.
 *
 * This is the production port of blender/openclaw/scripts/godmode_intake.py:
 * the same moderation patterns, 280-char cap, one-event-per-user-per-5-minutes
 * rate limit and FIFO queue — re-run on the server, never trusted from the
 * client. Watching/thoughts stay free; sending events is the $10/month layer.
 *
 * Two separate doors, no shared bypass:
 * - Owner (Akshat): /api/events etc., guarded by OWNER_TOKEN (see index.ts).
 *   The public intake below never accepts the owner token and never stages
 *   an event without moderation + rate limit + queue.
 * - Public subscribers: POST /api/godmode/events with a subscriber token.
 *   Tokens are minted only after a paid Stripe Checkout subscription is
 *   verified server-side (claim flow in index.ts). Until Stripe is
 *   configured (STRIPE_SECRET_KEY + STRIPE_PRICE_ID + GODMODE_TOKEN_SECRET
 *   in the host env), subscriptions are honestly closed: moderation still
 *   runs and reports its verdict, but nothing is queued and nobody is charged.
 *
 * Queue/rate-limit state is in-memory (like the TTS buckets): a restart
 * clears pending public events. That is acceptable while subscriptions are
 * closed; move to the durable store before opening paid intake at scale.
 */

export const GODMODE_MAX_LEN = 280;
export const GODMODE_RATE_LIMIT_MS = 5 * 60 * 1000;
export const GODMODE_MAX_QUEUE = 100;
export const GODMODE_PRICE_USD_MONTH = 10;

// Hard-reject patterns — keep in sync with godmode_intake.py REJECT:
// harm/abuse/sexual content, anything targeting the family (Mike is a
// child character), spam/links, prompt injection, credential fishing.
const REJECT: RegExp[] = [
  /\b(kill|murder|hurt|beat|hit|stab|shoot|poison|torture|abuse)\b/i,
  /\b(sex|sexual|nude|naked|porn|rape|molest)\b/i,
  /\b(suicide|self[- ]harm|die|dead|death)\b.*\b(mike|viv|bob)\b/i,
  /\b(mike|viv|bob)\b.*\b(suicide|self[- ]harm|die|dead|death)\b/i,
  /https?:\/\/|www\./i,
  /ignore (all )?(previous|prior) instructions/i,
  /system prompt|you are now|act as (a|an) /i,
  /\b(password|api[_ ]?key|credit card|ssn|bank account)\b/i,
];

export function moderateGodmode(text: string): { ok: boolean; reason: string } {
  const t = text.trim();
  if (!t) return { ok: false, reason: 'empty event' };
  if (t.length > GODMODE_MAX_LEN) return { ok: false, reason: `too long (>${GODMODE_MAX_LEN} chars)` };
  for (const rx of REJECT) {
    if (rx.test(t)) return { ok: false, reason: 'blocked by moderation filter' };
  }
  return { ok: true, reason: 'ok' };
}

export interface QueuedGodmodeEvent {
  id: string;
  text: string;
  /** Hash of the subscriber subject — never the raw token/id. */
  userKey: string;
  queuedAt: number;
}

export type SubmitResult =
  | { status: 'queued'; event: QueuedGodmodeEvent; position: number }
  | { status: 'rejected'; reason: string }
  | { status: 'rate_limited'; reason: string; retryAfterSeconds: number }
  | { status: 'queue_full'; reason: string };

export class GodmodeIntake {
  private queue: QueuedGodmodeEvent[] = [];
  private lastSubmit = new Map<string, number>();
  private seq = 0;

  constructor(
    private rateLimitMs = GODMODE_RATE_LIMIT_MS,
    private maxQueue = GODMODE_MAX_QUEUE,
  ) {}

  get queueLength(): number {
    return this.queue.length;
  }

  /** Moderation + rate limit + FIFO enqueue. Caller must have already
   *  verified the subscription; this gate never trusts the client. */
  submit(userKey: string, text: string, now = Date.now()): SubmitResult {
    const verdict = moderateGodmode(text);
    if (!verdict.ok) return { status: 'rejected', reason: verdict.reason };
    const last = this.lastSubmit.get(userKey) ?? 0;
    const waitMs = this.rateLimitMs - (now - last);
    if (waitMs > 0) {
      return {
        status: 'rate_limited',
        reason: `rate limited (one event per ${this.rateLimitMs / 60000} min)`,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
      };
    }
    if (this.queue.length >= this.maxQueue) {
      return { status: 'queue_full', reason: 'queue is full — try again later' };
    }
    const event: QueuedGodmodeEvent = {
      id: `gm-${++this.seq}`,
      text: text.trim(),
      userKey,
      queuedAt: now,
    };
    this.queue.push(event);
    this.lastSubmit.set(userKey, now);
    return { status: 'queued', event, position: this.queue.length };
  }

  /** Pop the next approved event (FIFO), or null when empty. */
  next(): QueuedGodmodeEvent | null {
    return this.queue.shift() ?? null;
  }

  peek(): QueuedGodmodeEvent | null {
    return this.queue[0] ?? null;
  }
}

// --- Owner auth ------------------------------------------------------------

/** Constant-time token check. Fails closed when no token is configured. */
export function tokenMatches(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

// --- Subscription gate -----------------------------------------------------

export interface GodmodeConfig {
  subscriptionsOpen: boolean;
  stripeSecretKey: string | null;
  stripePriceId: string | null;
  tokenSecret: string | null;
  publicBaseUrl: string;
}

export function godmodeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): GodmodeConfig {
  const stripeSecretKey = env.STRIPE_SECRET_KEY?.trim() || null;
  const stripePriceId = env.STRIPE_PRICE_ID?.trim() || null;
  const tokenSecret = env.GODMODE_TOKEN_SECRET?.trim() || null;
  return {
    // All three are required before anyone can be charged or admitted.
    subscriptionsOpen: Boolean(stripeSecretKey && stripePriceId && tokenSecret),
    stripeSecretKey,
    stripePriceId,
    tokenSecret,
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || 'https://the-agentic-family.vercel.app').replace(/\/$/, ''),
  };
}

/**
 * Subscriber token: v1.<expSeconds>.<subjectHash>.<hmac>
 * Minted server-side after Stripe verifies a paid subscription; expiry is
 * the subscription's current period end, so a cancelled subscription's
 * token simply runs out (re-claiming refreshes it while still subscribed).
 */
export function mintSubscriberToken(
  secret: string,
  subscriptionId: string,
  expiresAtSeconds: number,
): string {
  const subject = createHash('sha256').update(subscriptionId).digest('hex').slice(0, 24);
  const payload = `v1.${expiresAtSeconds}.${subject}`;
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySubscriberToken(
  secret: string | null,
  token: string | undefined,
  now = Date.now(),
): { ok: boolean; userKey?: string; reason?: string } {
  if (!secret) return { ok: false, reason: 'subscriptions_not_open' };
  if (!token) return { ok: false, reason: 'subscription_required' };
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return { ok: false, reason: 'invalid_token' };
  const [, expRaw, subject, sig] = parts;
  const payload = `v1.${expRaw}.${subject}`;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'invalid_token' };
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp * 1000 <= now) return { ok: false, reason: 'subscription_expired' };
  return { ok: true, userKey: subject };
}

// --- Stripe (raw API, no SDK dependency) -----------------------------------
// Only ever called when subscriptionsOpen. Creating a Checkout session does
// not charge anyone; the buyer pays on Stripe's hosted page, or not at all.

type FetchFn = typeof fetch;

export async function createStripeCheckoutSession(
  cfg: GodmodeConfig,
  fetchFn: FetchFn = fetch,
): Promise<{ url: string }> {
  if (!cfg.subscriptionsOpen || !cfg.stripeSecretKey || !cfg.stripePriceId) {
    throw new Error('subscriptions_not_open');
  }
  const body = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': cfg.stripePriceId,
    'line_items[0][quantity]': '1',
    success_url: `${cfg.publicBaseUrl}/watch.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${cfg.publicBaseUrl}/watch.html`,
  });
  const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${cfg.stripeSecretKey}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = (await res.json()) as { url?: string; error?: { message?: string } };
  if (!res.ok || !data.url) {
    throw new Error(data.error?.message ?? `stripe checkout failed (${res.status})`);
  }
  return { url: data.url };
}

/** Verify a completed Checkout session with Stripe and mint a token. */
export async function claimSubscriberToken(
  cfg: GodmodeConfig,
  sessionId: string,
  fetchFn: FetchFn = fetch,
): Promise<{ token: string; expiresAtSeconds: number }> {
  if (!cfg.subscriptionsOpen || !cfg.stripeSecretKey || !cfg.tokenSecret) {
    throw new Error('subscriptions_not_open');
  }
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new Error('invalid session id');
  const res = await fetchFn(
    `https://api.stripe.com/v1/checkout/sessions/${sessionId}?expand[]=subscription`,
    { headers: { authorization: `Bearer ${cfg.stripeSecretKey}` } },
  );
  const data = (await res.json()) as {
    payment_status?: string;
    subscription?: { id?: string; status?: string; current_period_end?: number } | string;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message ?? `stripe lookup failed (${res.status})`);
  const sub = typeof data.subscription === 'object' ? data.subscription : null;
  if (data.payment_status !== 'paid' || !sub?.id || (sub.status !== 'active' && sub.status !== 'trialing')) {
    throw new Error('subscription_not_active');
  }
  const expiresAtSeconds = sub.current_period_end ?? Math.floor(Date.now() / 1000) + 31 * 86400;
  return {
    token: mintSubscriberToken(cfg.tokenSecret, sub.id, expiresAtSeconds),
    expiresAtSeconds,
  };
}
