import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
import ece from 'http_ece';
import { describe, expect, it } from 'vitest';
import { b64urlDecode, b64urlEncode, encryptPayload, vapidAuthorization } from '../push-server/src/webpush';

/** A phone's subscription, made with Node's own crypto. */
function phone() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    sub: {
      endpoint: 'https://web.push.apple.com/abc',
      keys: { p256dh: b64urlEncode(ecdh.getPublicKey()), auth: b64urlEncode(auth) },
    },
  };
}

describe('web push encryption', () => {
  it('can be decrypted by the reference implementation (http_ece)', async () => {
    const { ecdh, auth, sub } = phone();
    const message = JSON.stringify({ title: "Rest's up", body: 'Set 2 next' });
    const body = await encryptPayload(sub, new TextEncoder().encode(message));
    const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ecdh, authSecret: auth });
    expect(plain.toString('utf8')).toBe(message);
  });

  it('writes the aes128gcm header: salt, 4096 record size, the sender key', async () => {
    const { sub } = phone();
    const body = await encryptPayload(sub, new TextEncoder().encode('hi'));
    const view = new DataView(body.buffer);
    expect(view.getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
    expect(body[21]).toBe(4); // uncompressed point
  });

  it('refuses bad keys', async () => {
    await expect(
      encryptPayload({ endpoint: 'https://x', keys: { p256dh: 'AAAA', auth: 'AAAA' } }, new Uint8Array(1)),
    ).rejects.toThrow();
  });
});

describe('VAPID', () => {
  it('signs a JWT the public key verifies, for the push service origin', async () => {
    const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey('jwk', keys.privateKey);
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
    const vapid = { publicKey: b64urlEncode(pub), privateKey: jwk.d!, subject: 'https://example.com/' };

    const header = await vapidAuthorization('https://web.push.apple.com', vapid, 1_000_000_000_000);
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(vapid.publicKey);

    const [h, c, s] = jwt.split('.');
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
    expect(claims).toEqual({ aud: 'https://web.push.apple.com', exp: 1_000_000_000 + 12 * 3600, sub: 'https://example.com/' });

    const nodeKey = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x!, y: jwk.y! }, format: 'jwk' });
    const ok = verify('sha256', Buffer.from(`${h}.${c}`), { key: nodeKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(b64urlDecode(s)));
    expect(ok).toBe(true);
  });
});
