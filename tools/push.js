#!/usr/bin/env node
/*
 * Phase 0, Spike B: send one test web push notification.
 * No npm install needed. Requires Node.js 18 or later (uses built-in crypto and fetch).
 *
 *   node push.js keys                         make a VAPID key pair (once)
 *   node push.js send subscription.json "Hi"  send one notification to a phone
 *
 * Keys are read from environment variables first:
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com)
 * and otherwise from vapid-keys.json next to this script (keep that file private).
 *
 * Implements RFC 8291 (message encryption, aes128gcm) and RFC 8292 (VAPID).
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEY_FILE = path.join(__dirname, 'vapid-keys.json');

// ---------- helpers ----------
function b64u(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}
function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

// ---------- VAPID keys ----------
function generateVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]);
  void publicKey;
  return { publicKey: b64u(pub), privateKey: jwk.d };
}

function vapidPrivateKeyObject(publicKeyB64u, privateKeyB64u) {
  const pub = unb64u(publicKeyB64u);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID public key must be a 65-byte uncompressed P-256 key');
  return crypto.createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: privateKeyB64u }
  });
}

// RFC 8292: Authorization: vapid t=<JWT>, k=<public key>
function vapidAuthHeader(endpoint, subject, publicKeyB64u, privateKeyB64u, nowSeconds) {
  const aud = new URL(endpoint).origin;
  const exp = (nowSeconds || Math.floor(Date.now() / 1000)) + 12 * 60 * 60; // 12 h (max allowed is 24 h)
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: aud, exp: exp, sub: subject }));
  const unsigned = header + '.' + claims;
  const sig = crypto.sign('sha256', Buffer.from(unsigned), {
    key: vapidPrivateKeyObject(publicKeyB64u, privateKeyB64u),
    dsaEncoding: 'ieee-p1363'
  });
  return 'vapid t=' + unsigned + '.' + b64u(sig) + ', k=' + publicKeyB64u;
}

// ---------- RFC 8291 encryption ----------
// opts.salt and opts.asPrivateKey let the self-test reproduce the RFC example.
function encryptPayload(plaintext, p256dhB64u, authB64u, opts) {
  opts = opts || {};
  const uaPublic = unb64u(p256dhB64u);
  const authSecret = unb64u(authB64u);
  if (uaPublic.length !== 65) throw new Error('subscription keys.p256dh is not a 65-byte P-256 key');
  if (authSecret.length !== 16) throw new Error('subscription keys.auth is not 16 bytes');

  const ecdh = crypto.createECDH('prime256v1');
  if (opts.asPrivateKey) ecdh.setPrivateKey(unb64u(opts.asPrivateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // uncompressed, 65 bytes
  const ecdhSecret = ecdh.computeSecret(uaPublic);

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public, 32)
  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));

  const salt = opts.salt ? unb64u(opts.salt) : crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);

  // Single record: plaintext followed by the 0x02 "last record" delimiter, no padding.
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic]);
  if (header.length + body.length > 4096) throw new Error('payload too large for one web push record; keep it under about 3,900 bytes');
  return { message: Buffer.concat([header, body]), debug: { ecdhSecret, prkKey, ikm, prk, cek, nonce } };
}

// ---------- key loading ----------
function loadKeys() {
  let pub = process.env.VAPID_PUBLIC_KEY;
  let priv = process.env.VAPID_PRIVATE_KEY;
  let subject = process.env.VAPID_SUBJECT;
  if ((!pub || !priv) && fs.existsSync(KEY_FILE)) {
    const f = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
    pub = pub || f.publicKey;
    priv = priv || f.privateKey;
    subject = subject || f.subject;
  }
  if (!pub || !priv) fail('No VAPID keys found. Run "node push.js keys" first, or set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.');
  if (!subject || !/^(mailto:|https:\/\/)/.test(subject)) {
    fail('VAPID_SUBJECT must be "mailto:your@email" (Apple rejects anything else). Set it, or edit "subject" in vapid-keys.json.');
  }
  return { pub: pub.trim(), priv: priv.trim(), subject: subject.trim() };
}

function fail(msg) {
  console.error('\n  ✗ ' + msg + '\n');
  process.exit(1);
}

// ---------- commands ----------
function cmdKeys() {
  if (fs.existsSync(KEY_FILE)) {
    fail('vapid-keys.json already exists. Delete it only if you mean to replace the keys (every phone must then subscribe again).');
  }
  const k = generateVapidKeys();
  const data = { publicKey: k.publicKey, privateKey: k.privateKey, subject: 'mailto:CHANGE-ME@example.com' };
  fs.writeFileSync(KEY_FILE, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  console.log('\nVAPID keys created in tools/vapid-keys.json (keep this file private, never upload it).\n');
  console.log('1) Open tools/vapid-keys.json and change "subject" to mailto: plus your real email.');
  console.log('2) Paste this PUBLIC key into web/config.js (VAPID_PUBLIC_KEY):\n');
  console.log('   ' + k.publicKey + '\n');
  console.log('Later, the real app reads these as environment variables:');
  console.log('   VAPID_PUBLIC_KEY=' + k.publicKey);
  console.log('   VAPID_PRIVATE_KEY=(the privateKey value in vapid-keys.json)');
  console.log('   VAPID_SUBJECT=mailto:you@example.com\n');
}

async function cmdSend(file, text) {
  if (typeof fetch !== 'function') fail('This needs Node.js 18 or later. Check with: node --version');
  if (!file) fail('Usage: node push.js send subscription.json "Your message"');
  let sub;
  try {
    sub = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail('Could not read ' + file + ' as JSON. Paste exactly what the phone showed. (' + e.message + ')');
  }
  if (!sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) fail('That file is not a push subscription (needs endpoint, keys.p256dh, keys.auth).');

  const keys = loadKeys();
  const payload = JSON.stringify({
    title: 'Family app test',
    body: text || 'Spike B works! Sent ' + new Date().toLocaleTimeString(),
    url: './'
  });
  const enc = encryptPayload(payload, sub.keys.p256dh, sub.keys.auth);
  const host = new URL(sub.endpoint).host;
  console.log('\nSending to ' + host + ' ...');

  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      TTL: '3600',
      Urgency: 'normal',
      Authorization: vapidAuthHeader(sub.endpoint, keys.subject, keys.pub, keys.priv)
    },
    body: enc.message
  });
  const detail = await res.text().catch(function () { return ''; });
  if (res.status >= 200 && res.status < 300) {
    console.log('  ✓ Accepted by the push service (HTTP ' + res.status + '). The notification should appear within a few seconds.\n');
    return;
  }
  const hints = {
    400: 'Bad request. Usually the subject is not mailto:, or the subscription text was changed while copying.',
    403: 'Key mismatch. The public key in web/config.js (VAPID_PUBLIC_KEY) must match vapid-keys.json. Fix it, redeploy, and subscribe again on the phone.',
    404: 'Subscription no longer exists. Tap "Turn on notifications" again on the phone and copy the new text.',
    410: 'Subscription expired or was removed. Subscribe again on the phone.',
    413: 'Message too long.',
    429: 'Too many requests. Wait a minute and try again.'
  };
  console.error('  ✗ Push service said HTTP ' + res.status + '. ' + (hints[res.status] || ''));
  if (detail) console.error('    ' + detail.slice(0, 300));
  process.exit(1);
}

module.exports = { b64u, unb64u, encryptPayload, vapidAuthHeader, generateVapidKeys };

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'keys') cmdKeys();
  else if (cmd === 'send') cmdSend(process.argv[3], process.argv[4]).catch(function (e) { fail(e.message); });
  else {
    console.log('Usage:\n  node push.js keys\n  node push.js send subscription.json "Your message"');
  }
}
