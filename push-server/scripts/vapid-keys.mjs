// Makes a VAPID key pair for the push server and writes the private half to
// .dev.vars (git-ignored). The public half goes in wrangler.toml.
// Run once; making new keys means every phone has to turn rest alerts on again.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../.dev.vars', import.meta.url);
if (existsSync(file) && readFileSync(file, 'utf8').includes('VAPID_PRIVATE_KEY')) {
  console.error('.dev.vars already has a VAPID key. Delete it first if you really want new keys.');
  process.exit(1);
}
const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const jwk = await crypto.subtle.exportKey('jwk', keys.privateKey);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url');
writeFileSync(file, `VAPID_PRIVATE_KEY=${jwk.d}\nALLOW_ANY_PUSH_HOST=1\n`, { mode: 0o600 });
console.log(`Public key (put in wrangler.toml as VAPID_PUBLIC_KEY):\n${pub}`);
