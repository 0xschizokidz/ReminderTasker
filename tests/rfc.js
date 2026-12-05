const p = require('../tools/push.js');
const assert = require('assert');
const r = p.encryptPayload('When I grow up, I want to be a watermelon',
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  'BTBZMqHH6r4Tts7J_aSIgg',
  { salt: 'DGv6ra1nlYgDCS1FRnbzlw', asPrivateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' });
const d = r.debug;
assert.equal(p.b64u(d.ecdhSecret), 'kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs');
assert.equal(p.b64u(d.prkKey), 'Snr3JMxaHVDXHWJn5wdC52WjpCtd2EIEGBykDcZW32k');
assert.equal(p.b64u(d.ikm), 'S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg');
assert.equal(p.b64u(d.prk), '09_eUZGrsvxChDCGRCdkLiDXrReGOEVeSCdCcPBSJSc');
assert.equal(p.b64u(d.cek), 'oIhVW04MRdy2XN9CiKLxTg');
assert.equal(p.b64u(d.nonce), '4h_95klXJ5E_qnoN');
const msg = p.b64u(r.message);
const exp3 = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' + 'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' + 'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
assert.ok(msg.startsWith(exp3), 'message prefix mismatch:\n' + msg);
console.log('RFC 8291 vector: all intermediate values + first 192 chars of message match. Total len', msg.length);
// VAPID token for PyJWT check
const k = p.generateVapidKeys();
const h = p.vapidAuthHeader('https://web.push.apple.com/abc', 'mailto:test@example.com', k.publicKey, k.privateKey);
require('fs').writeFileSync('vapid.json', JSON.stringify({ h, pub: k.publicKey }));
