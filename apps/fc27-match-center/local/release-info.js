'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
function fingerprint(){const h=crypto.createHash('sha256');const names=['serve.js','web/assets/arena-store.js',...fs.readdirSync(path.join(root,'local')).filter(x=>x.endsWith('.js')).sort().map(x=>'local/'+x)];for(const name of names)h.update(name).update(fs.readFileSync(path.join(root,name)));return h.digest('hex').slice(0,16);}
module.exports={fingerprint};
