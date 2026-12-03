'use strict';

// Mirrors tools-hmac-gate/policy.mjs. Verified against the gateway contract.
const jobId = /^[A-Za-z0-9_-]{1,64}$/;
const localPart = /^[A-Za-z0-9_+!#$%&'*\/=?^{}|~-]+(?:\.[A-Za-z0-9_+!#$%&'*\/=?^{}|~-]+)*$/;
const domain = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

function validGrantEmail(email) {
 if(typeof email!=='string'||email.length>254) return false;
 const [local,host,extra]=email.split('@');
 return extra===undefined&&local.length<=64&&localPart.test(local)&&domain.test(host??'');
}

function validJobId(value) {
 return typeof value==='string'&&jobId.test(value);
}

module.exports={validGrantEmail,validJobId};
