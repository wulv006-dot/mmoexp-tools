'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../web/assets/reward-delivery.js'),'utf8');
function fixture(){
 let resolve,reject,calls=0,opened=0,valid=true;
 const button={disabled:false},error={textContent:''},form={reportValidity:()=>valid,querySelector:()=>button};
 const modal={open:false,dataset:{},querySelector:s=>s==='form'?form:s==='#delivery-error'?error:{},showModal(){this.open=true;},close(){this.open=false;},remove(){},addEventListener(){}};
 const reward={id:'item',name:'Test item',kind:'product',cost:10};let available=true,latest=reward;
 const data={playerId:'player',platform:'PC',server:'EU',notes:''};
 const window={mcMarkup:String,ArenaStore:{read:()=>({verified:true}),rules:()=>({rewards:available?[latest]:[]}),write(){},rewardQuote:r=>JSON.stringify({cost:r.cost,kind:r.kind,name:r.name}),redeemReward:()=>{calls++;return new Promise((a,b)=>{resolve=a;reject=b;});}}};
 vm.runInNewContext(source,{window,document:{createElement:()=>modal,body:{append(){}}},FormData:class{[Symbol.iterator](){return Object.entries(data)[Symbol.iterator]();}},CouponView:{summary:()=>'',watchSummary:()=>()=>{},open(){opened++;}}});
 window.RewardDelivery.open(reward);
 return {modal,form,button,error,data,submit:()=>form.onsubmit({preventDefault(){},target:form}),resolve:o=>resolve(o),reject:e=>reject(e),invalid:()=>valid=false,unavailable:()=>available=false,changed:()=>latest={...reward,cost:11},get calls(){return calls;},get opened(){return opened;}};
}
(async()=>{
 const a=fixture();const first=a.submit();await a.submit();assert.equal(a.calls,1);assert(a.button.disabled);a.resolve({orderId:'test'});await first;assert.equal(a.opened,1);assert(!a.modal.open);
 const b=fixture();b.data.playerId='  ';await b.submit();assert.equal(b.calls,0);assert.match(b.error.textContent,/required/);
 const c=fixture();c.unavailable();await c.submit();assert.equal(c.calls,0);assert.match(c.error.textContent,/no longer available/);
 const d=fixture();const failed=d.submit();d.reject(Error('server_unavailable'));await failed;assert(!d.button.disabled);assert.match(d.error.textContent,/Check My rewards/);
 const retry=d.submit();assert.equal(d.error.textContent,'');d.resolve({});await retry;assert.equal(d.calls,2);
 const e=fixture();const closed=e.submit();e.modal.close();e.resolve({});await closed;assert.equal(e.opened,0,'late response cannot reopen order modal');
 const f=fixture();f.invalid();await f.submit();assert.equal(f.calls,0);
 const g=fixture();g.changed();await g.submit();assert.equal(g.calls,0);assert.match(g.error.textContent,/has changed/);
 console.log('PASS: delivery validation, unavailable reward, duplicate submission lock, network retry and closed-dialog response. No real orders.');
})().catch(e=>{console.error(e);process.exitCode=1;});
