'use strict';
const {createHash}=require('node:crypto');
// A request snapshot, never an authentication credential. Last-seen updates do not change it.
function version(admin){return createHash('sha256').update(JSON.stringify([String(admin.id),admin.auth_version||0,admin.key_hash,admin.role,admin.active,admin.name])).digest('hex');}
module.exports={version};
