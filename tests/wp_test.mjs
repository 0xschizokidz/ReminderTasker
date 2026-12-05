import fs0 from 'fs'; import ts from 'typescript';
const src0 = fs0.readFileSync(new URL('../supabase/functions/send-reminders/index.ts', import.meta.url), 'utf8');
const block = src0.slice(src0.indexOf('// ===== webpush start'), src0.indexOf('// ===== webpush end'));
fs0.writeFileSync(new URL('./.webpush_extract.mjs', import.meta.url), ts.transpileModule(block, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
const { encryptPayload, vapidHeader } = await import('./.webpush_extract.mjs');
import assert from 'assert'; import fs from 'fs';
const b64u=b=>Buffer.from(b).toString('base64url');
const pub=Buffer.from('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8','base64url');
const r=await encryptPayload('When I grow up, I want to be a watermelon','BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4','BTBZMqHH6r4Tts7J_aSIgg',
 {salt:'DGv6ra1nlYgDCS1FRnbzlw', asPrivate:{d:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x:b64u(pub.subarray(1,33)), y:b64u(pub.subarray(33))}});
assert.equal(b64u(r.debug.cek),'oIhVW04MRdy2XN9CiKLxTg'); assert.equal(b64u(r.debug.nonce),'4h_95klXJ5E_qnoN');
assert.equal(b64u(r.body),'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
console.log('Edge function encryption matches RFC 8291 exactly');
const {createRequire}=await import('module'); const req=createRequire(import.meta.url);
const k=req('../tools/push.js').generateVapidKeys();
fs.writeFileSync('vapid2.json',JSON.stringify({h:await vapidHeader('https://fcm.googleapis.com/fcm/send/x','mailto:a@b.c',k.publicKey,k.privateKey)}));
