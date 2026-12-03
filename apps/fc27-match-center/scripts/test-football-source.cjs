'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../local/wallet'),'utf8');
const catalog=require('../local/football-leagues');
const leagues=Object.fromEntries(catalog.map(l=>[l.id,['soccer',l.path]]));
Object.assign(leagues,{'eng-1':['soccer','eng.1'],'esp-1':['soccer','esp.1'],'ita-1':['soccer','ita.1'],'ger-1':['soccer','ger.1'],'fra-1':['soccer','fra.1'],'uefa-champions':['soccer','uefa.champions']});
(async()=>{let count=0;for(const [league,path]of Object.entries(leagues))for(const scores of [['2','1'],['0','0'],['0','3'],[null,null],['',''],[' ','0'],[undefined,'0'],['NaN','0']]){
 const valid=scores.every(s=>s!=null&&String(s).trim()!==''&&Number.isFinite(Number(s)));
 const header={id:'101',competitions:[{date:'2026-11-27T20:00:00Z',status:{type:{completed:true,name:'STATUS_FULL_TIME'}},competitors:[{homeAway:'home',score:scores[0],team:{displayName:'Home'}},{homeAway:'away',score:scores[1],team:{displayName:'Away'}}]}]};
 const ctx={module:{exports:{}},createWallet(){},LEAGUES:leagues,matchCache:new Map(),Date,AbortSignal,fetch:async url=>{assert(url.includes('/'+path[1]+'/summary?event=101'));return {ok:true,json:async()=>({header})};}};
 const fetchMatch=vm.runInNewContext(source.slice(source.indexOf('async function fetchMatch('))+';fetchMatch',ctx);
 const m=await fetchMatch(league,'101');assert.equal(m.completed,valid,league+' '+JSON.stringify(scores));assert.equal(m.hasDraw,true);assert.equal(m.lockAt,Date.parse('2026-11-27T19:30:00Z'));
 if(valid)assert.equal(m.result,Number(scores[0])>Number(scores[1])?'Home win':Number(scores[0])<Number(scores[1])?'Away win':'Draw');count++;
 }const core=fs.readFileSync(require.resolve('../web/assets/core.js'),'utf8');
 const helper=core.slice(core.indexOf('  async function fetchMatchDetails('),core.indexOf('  /* ---- one request for a whole board'));
 const normalizer=core.slice(core.indexOf('  function normalizeEvent('),core.indexOf('  /* ---------------- prediction models'));
 for(const f of require('./fixtures/football-detail-headers.json')){
  const lg={id:f.league,sport:'soccer',path:leagues[f.league][1],versus:true};
  const detail=vm.runInNewContext(helper+normalizer+';fetchMatchDetails',{global:{},leagueById:()=>lg,API_SITE:[],fetchFrom:async(_,path)=>{assert(path.includes(lg.path+'/summary?event='));return {header:f.header};},Date,Number,encodeURIComponent});
  const m=await detail(f.league,f.id);assert.equal(m.id,f.id);assert.equal(m.league,f.league);assert(m.home.nm&&m.away.nm);assert.equal(m.date,f.header.competitions[0].date);
  await assert.rejects(()=>detail(f.league,'999'),/unavailable/);
 }
 console.log('PASS: 27 captured real summary headers normalize correctly; mismatched event IDs rejected.');
 console.log('PASS: '+count+' football source parsing cases, including missing/blank scores that must not settle.');})().catch(e=>{console.error(e);process.exitCode=1;});
