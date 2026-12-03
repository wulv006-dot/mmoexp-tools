'use strict';
const {DatabaseSync}=require('node:sqlite'),assert=require('node:assert/strict'),{createWallet}=require('../local/wallet');
const db=new DatabaseSync(':memory:'),S={q:{exec:s=>db.exec(s),get:(s,...a)=>db.prepare(s).get(...a),all:(s,...a)=>db.prepare(s).all(...a),run:(s,...a)=>db.prepare(s).run(...a)},tx(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},audit(){}};
try{
 db.exec('CREATE TABLE arena_wallets(owner TEXT PRIMARY KEY,state TEXT NOT NULL,updated_at INTEGER NOT NULL,converted_to TEXT)');
 const stored={balance:7,tickets:2,ticketVersion:1,ticketLedger:[],picks:[],redemptions:[],ledger:[]};db.prepare('INSERT INTO arena_wallets VALUES(?,?,?,NULL)').run('account:test',JSON.stringify(stored),1);
 const options={now:()=>1000,getMatch:async()=>({})},wallet=createWallet(S,{},options),id={owner:'account:test',account:{id:'test',email:'test@example.invalid'},A:wallet.engine()};
 const first=wallet.stateFor(id),second=wallet.stateFor(id);assert(second.revision>first.revision,'same-millisecond updates must have distinct versions');assert.equal(first.state.balance,7);assert.equal(second.state.tickets,2);assert.equal(first.owner,id.owner);assert.equal(first.snapshotEpoch,second.snapshotEpoch);assert.deepEqual(first.state,second.state);
 const restarted=createWallet(S,{},options),third=restarted.stateFor({...id,A:restarted.engine()});assert(third.revision>second.revision);assert(third.snapshotEpochAt>second.snapshotEpochAt);assert.notEqual(third.snapshotEpoch,second.snapshotEpoch);assert.deepEqual(third.state,second.state);
 assert(S.q.all('PRAGMA table_info(arena_wallets)').some(c=>c.name==='version'));assert.equal(S.q.get('SELECT converted_to FROM arena_wallets').converted_to,null);
 console.log('PASS: existing wallet schema upgrade preserves funds/history, versions increase within one millisecond, and restart metadata remains account-scoped.');
}finally{db.close();}
