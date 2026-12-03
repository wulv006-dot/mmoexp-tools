'use strict';
const {DatabaseSync}=require('node:sqlite'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{createWallet}=require('../local/wallet');
async function scenario(league,kind){
 const db=new DatabaseSync(':memory:');
 const S={q:{exec:s=>db.exec(s),get:(s,...a)=>db.prepare(s).get(...a),all:(s,...a)=>db.prepare(s).all(...a),run:(s,...a)=>db.prepare(s).run(...a)},tx(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},audit(){},hashKey:s=>crypto.createHash('sha256').update(s).digest('hex')};
 let now=Date.parse('2026-11-27T12:00:00Z'),fail=false;
 const match={label:league+' fixture',hasDraw:true,lockAt:now+60000,completed:false,result:'Draw'};
 const wallet=createWallet(S,{}, {now:()=>now,getMatch:async(l,id)=>{assert.equal(l,league);assert.equal(id,'101');if(fail)throw Error('upstream_unavailable');return {...match};}});
 const identity={owner:'account:test-football',account:{id:'test-football',email:'football@example.invalid'},A:wallet.engine()};
 const state=()=>wallet.stateFor(identity).state;
 const pick=option=>wallet.act(identity,'pick',{id:'101',league,option});
 try{
  await wallet.act(identity,'daily',{});const tickets=state().tickets;
  await assert.rejects(()=>pick('unsupported'),/invalid_pick/);assert.equal(state().tickets,tickets);
  await pick('Home win');assert.equal(state().tickets,tickets-1);
  await pick('Home win');await pick('Draw');await pick('Away win');
  assert.equal(state().picks.length,1);assert.equal(state().tickets,tickets-1);
  const option=kind==='away'?'Away win':kind==='home'?'Home win':'Draw';await pick(option);
  await wallet.settle(identity);assert.equal(state().balance,0);
  now=match.lockAt;await assert.rejects(()=>pick('Home win'),/prediction_locked/);
  now++;await wallet.settle(identity);assert.equal(state().picks[0].settled,false);
  if(kind==='cancel'){match.voided=true;}
  else if(kind==='delay'){match.postponed=true;await wallet.settle(identity);assert.equal(state().picks[0].sourceStatus,'postponed');assert.equal(state().picks[0].settled,false);match.postponed=false;match.completed=true;}
  else if(kind==='retry'){fail=true;await wallet.settle(identity);assert.equal(state().picks[0].settled,false);assert.equal(state().picks[0].sourceFailures,1);fail=false;now+=60001;match.completed=true;}
  else {match.completed=true;match.result=kind==='loss'?'Home win':option;}
  await wallet.settle(identity);await wallet.settle(identity);await wallet.sweep();
  const s=state(),p=s.picks[0];assert.equal(p.settled,true);
  const won=!['cancel','loss'].includes(kind);assert.equal(s.balance,won?20:0);
  assert.equal(s.tickets,tickets-(kind==='cancel'?0:1));assert.equal(p.status,kind==='cancel'?'void':won?'won':'lost');
  assert.equal(s.ledger.filter(x=>x.type==='settle').length,kind==='cancel'?0:1);
  assert.equal(s.ticketLedger.filter(x=>x.type==='match_refund').length,kind==='cancel'?1:0);
  const reread=createWallet(S,{}, {now:()=>now,getMatch:async()=>({...match})});assert.deepEqual(reread.stateFor({...identity,A:reread.engine()}).state,s);
  console.log('PASS '+league+' '+kind+' (edit, cutoff, persistence, idempotency)');
 }finally{db.close();}
}
(async()=>{for(const league of ["por-1","ned-1","eng-1","esp-1","ita-1","ger-1","fra-1","uefa-champions","uefa-europa","uefa-europa-conf","eng-fa","esp-copa_del_rey","eng-league_cup","ger-dfb_pokal","ita-coppa_italia","fra-coupe_de_france","usa-1","uefa-nations","ksa-1","uefa-euro","conmebol-america","fifa-world","esp-super_cup","eng-charity","ita-super_cup","ger-super_cup","fra-super_cup"])for(const kind of ['home','away','draw','loss','cancel','delay','retry'])await scenario(league,kind);console.log('PASS: 189 isolated football flow scenarios; no production accounts, rewards or mail modified.');})().catch(e=>{console.error(e);process.exitCode=1;});
