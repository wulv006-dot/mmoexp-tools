'use strict';
const assert=require('node:assert/strict'),{createProvider}=require('../local/mmoexp-provider');
const mock=async(_url,init)=>{
 assert.equal(init.headers.Cookie,'ba-user-token=test-fixture');
 assert.equal(init.redirect,'error');
 return {ok:true,json:async()=>({code:1,data:{logged_in:true,uid:21,account:'u***@example.test'}})};
};
(async()=>{
 const masked=await createProvider({fetcher:mock,emailSource:'account'}).verify('test-fixture');
 assert.deepEqual(masked,{uid:'21',email:null});
 const gateway={member:async id=>({list:[{id,email:'user@example.test'}]})};
 assert.deepEqual(await createProvider({fetcher:mock,emailSource:'member',gateway}).verify('test-fixture'),{uid:'21',email:'user@example.test'});
 gateway.member=async id=>({rows:[{id,email:'user@example.test'}],total:1});
 assert.deepEqual(await createProvider({fetcher:mock,emailSource:'member',gateway}).verify('test-fixture'),{uid:'21',email:'user@example.test'});
 gateway.member=async id=>({list:[{id,email:'user@example.test'}],rows:[],total:1});
 assert.equal((await createProvider({fetcher:mock,emailSource:'member',gateway}).verify('test-fixture')).email,null);
 const nullProvider=createProvider({fetcher:async()=>({ok:true,json:async()=>null})});
 await assert.rejects(nullProvider.verify('test-fixture'),{message:'main_identity_unavailable',status:503});
 gateway.member=async()=>({list:[{id:212,email:'other@example.test'}]});
 assert.equal((await createProvider({fetcher:mock,emailSource:'member',gateway}).verify('test-fixture')).email,null);
 console.log('PASS: verifies member UID, rejects masked and mismatched email, allows browsing while issuance is paused.');
})().catch(error=>{console.error(error);process.exitCode=1;});
