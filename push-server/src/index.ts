/**
 * Gym Log's push server: sends "Rest's up" to the phone when a rest ends, so
 * it arrives with the phone locked or another app in front.
 *
 * The phone says "ping me in N ms" (POST /schedule) and "never mind"
 * (POST /cancel). Each phone gets its own Durable Object, whose alarm fires
 * at the right moment and sends one Web Push. Nothing about workouts is
 * stored here: only the phone's push address until the alert has gone.
 */
import { DurableObject } from 'cloudflare:workers';
import { sendPush, type PushSubscriptionData } from './webpush';

export interface Env {
  REST_ALARM: DurableObjectNamespace<RestAlarm>;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
  /** Comma-separated origins the app is served from. */
  ALLOWED_ORIGINS: string;
  /** "1" only in local testing: lets pushes go to any http(s) address. */
  ALLOW_ANY_PUSH_HOST?: string;
}

interface Alert {
  title: string;
  body: string;
}

interface Pending {
  subscription: PushSubscriptionData;
  alert: Alert;
  /** When it should arrive (server time). */
  at: number;
}

/** Longer than any rest. */
const MAX_DELAY = 60 * 60 * 1000;
/** An alarm this late is about a rest that's long over: drop it. */
const TOO_LATE = 60 * 1000;
const MAX_BODY = 4096;

/** The push services the browsers use. Anything else is refused. */
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export class RestAlarm extends DurableObject<Env> {
  /** Requests can arrive out of order (+30 s then Skip): only newer ones count. */
  private async newer(seq: number): Promise<boolean> {
    const last = (await this.ctx.storage.get<number>('seq')) ?? -Infinity;
    if (seq <= last) return false;
    await this.ctx.storage.put('seq', seq);
    return true;
  }

  async schedule(seq: number, delayMs: number, subscription: PushSubscriptionData, alert: Alert): Promise<void> {
    if (!(await this.newer(seq))) return;
    const at = Date.now() + delayMs;
    await this.ctx.storage.put<Pending>('pending', { subscription, alert, at });
    await this.ctx.storage.setAlarm(at);
  }

  async cancel(seq: number): Promise<void> {
    if (!(await this.newer(seq))) return;
    await this.ctx.storage.delete('pending');
    await this.ctx.storage.deleteAlarm();
  }

  async alarm(): Promise<void> {
    // Never throw from here: a failed alarm is retried, which would send a late duplicate.
    try {
      const pending = await this.ctx.storage.get<Pending>('pending');
      await this.ctx.storage.delete('pending');
      if (!pending || Date.now() - pending.at > TOO_LATE) return;
      const vapid = { publicKey: this.env.VAPID_PUBLIC_KEY, privateKey: this.env.VAPID_PRIVATE_KEY, subject: this.env.VAPID_SUBJECT };
      const { status, reply } = await sendPush(pending.subscription, { ...pending.alert, tag: 'rest' }, vapid);
      // See these with `npx wrangler tail`. 404/410: the phone dropped this subscription.
      if (status >= 400) console.log(`push failed: ${status} ${new URL(pending.subscription.endpoint).host} ${reply}`);
    } catch (err) {
      console.log(`push error: ${String(err)}`);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
    const cors: Record<string, string> = allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
      : {};
    const reply = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { ...cors, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      });

    if (request.method === 'OPTIONS') return reply(204);
    const { pathname } = new URL(request.url);

    if (request.method === 'GET' && pathname === '/key') return reply(200, { publicKey: env.VAPID_PUBLIC_KEY });
    if (request.method !== 'POST' || (pathname !== '/schedule' && pathname !== '/cancel')) return reply(404);
    if (!allowed.includes(origin)) return reply(403);

    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413);
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return reply(400);
    }

    const { device, seq } = data;
    if (typeof device !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(device)) return reply(400);
    if (typeof seq !== 'number' || !Number.isFinite(seq)) return reply(400);
    const stub = env.REST_ALARM.get(env.REST_ALARM.idFromName(device));

    if (pathname === '/cancel') {
      await stub.cancel(seq);
      return reply(204);
    }

    const { delayMs, subscription, title, body } = data;
    if (typeof delayMs !== 'number' || !(delayMs >= 0 && delayMs <= MAX_DELAY)) return reply(400);
    const sub = checkSubscription(subscription, env.ALLOW_ANY_PUSH_HOST === '1');
    if (!sub) return reply(400);
    const alert = { title: short(title, "Rest's up"), body: short(body, '') };
    await stub.schedule(seq, delayMs, sub, alert);
    return reply(204);
  },
} satisfies ExportedHandler<Env>;

function short(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.slice(0, 120) : fallback;
}

function checkSubscription(value: unknown, anyHost: boolean): PushSubscriptionData | null {
  if (!value || typeof value !== 'object') return null;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== 'string' || typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  if (keys.p256dh.length > 200 || keys.auth.length > 100) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  const ok = anyHost ? url.protocol === 'https:' || url.protocol === 'http:' : url.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(url.hostname));
  return ok ? { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } } : null;
}
