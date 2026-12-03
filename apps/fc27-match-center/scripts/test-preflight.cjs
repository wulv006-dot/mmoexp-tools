'use strict';
const assert=require('node:assert/strict');
assert.throws(()=>require('../local/preflight').check(),/configuration incomplete/);
Object.assign(process.env,{P2_DATA_DIR:'/data',APP_ORIGIN:'https://shop.example.test',
 MC_ADMIN_ORIGIN:'https://ops.example.test',MC_SESSION_PEPPER:'x'.repeat(64),P2_LOGIN_MODE:'mmoexp'});
for(const name of ['../local/preflight','../local/http-security'])delete require.cache[require.resolve(name)];
assert.doesNotThrow(()=>require('../local/preflight').check(),'mmoexp does not require mail');
process.env.APP_ORIGIN='http://shop.example.test';
assert.throws(()=>require('../local/preflight').check(),/HTTPS/);
console.log('PASS: mmoexp preflight without mail, production HTTPS and session pepper validation.');
