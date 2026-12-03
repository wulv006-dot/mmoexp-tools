'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../local/wallet'),'utf8');
const leagues={nba:['basketball','nba'],nfl:['football','nfl'],'college-football':['football','college-football'],mlb:['baseball','mlb']};
(async()=>{let count=0;for(const [league,path]of Object.entries(leagues))for(const scores of [['2','1'],['0','0'],['0','3'],[null,null],['',''],[' ','0'],[undefined,'0'],['NaN','0']]){
 const valid=scores.every(s=>s!=null&&String(s).trim()!==''&&Number.isFinite(Number(s)));
 const header={id:'101',competitions:[{date:'2026-11-27T20:00:00Z',status:{type:{completed:true,name:'STATUS_FULL_TIME'}},competitors:[{homeAway:'home',score:scores[0],team:{displayName:'Home'}},{homeAway:'away',score:scores[1],team:{displayName:'Away'}}]}]};
 const ctx={module:{exports:{}},createWallet(){},LEAGUES:leagues,matchCache:new Map(),Date,AbortSignal,fetch:async url=>{assert(url.includes('/'+path[1]+'/summary?event=101'));return {ok:true,json:async()=>({header})};}};
 const fetchMatch=vm.runInNewContext(source.slice(source.indexOf('async function fetchMatch('))+';fetchMatch',ctx);
 const m=await fetchMatch(league,'101');assert.equal(m.completed,valid,league+' '+JSON.stringify(scores));assert.equal(m.hasDraw,false);assert.equal(m.lockAt,Date.parse('2026-11-27T19:30:00Z'));
 if(valid)assert.equal(m.result,Number(scores[0])>Number(scores[1])?'Home win':Number(scores[0])<Number(scores[1])?'Away win':'Draw');count++;
 }const core=fs.readFileSync(require.resolve('../web/assets/core.js'),'utf8');
 const helper=core.slice(core.indexOf('  async function fetchMatchDetails('),core.indexOf('  /* ---- one request for a whole board'));
 const normalizer=core.slice(core.indexOf('  function normalizeEvent('),core.indexOf('  /* ---------------- prediction models'));
 for(const f of require('./fixtures/american-sports-detail-headers.json')){
  const lg={id:f.league,sport:f.sport,path:leagues[f.league][1],versus:true};
  const detail=vm.runInNewContext(helper+normalizer+';fetchMatchDetails',{global:{},leagueById:()=>lg,API_SITE:[],fetchFrom:async(_,path)=>{assert(path.includes(lg.path+'/summary?event='));return {header:f.header};},Date,Number,encodeURIComponent});
  const m=await detail(f.league,f.id);assert.equal(m.id,f.id);assert.equal(m.league,f.league);assert(m.home.nm&&m.away.nm);assert.equal(m.date,f.header.competitions[0].date);
  await assert.rejects(()=>detail(f.league,'999'),/unavailable/);
 }
 const matchSource=fs.readFileSync(require.resolve('../web/assets/match.js'),'utf8');
 const note=matchSource.slice(matchSource.indexOf('  function noteText()'),matchSource.indexOf('  /* ---------- vote ----------'));
 for(const sport of ['basketball','football','baseball']){
  const render=vm.runInNewContext(note+';noteText',{lg:{sport},match:{home:{nm:'Home',record:'8-2'},away:{nm:'Away',record:'2-8'}},pred:{home:0.7,away:0.3},esc:s=>String(s)});
  const html=render();assert(!/goals|λ=|Most likely score|over 2.5/.test(html));assert(html.includes('8-2'));assert(html.includes(sport==='basketball'?'home-court':'home-field'));
  const neutral=vm.runInNewContext(note+';noteText',{lg:{sport},match:{home:{nm:'Home'},away:{nm:'Away'}},pred:{home:0.5,away:0.5,lowConfidence:true},esc:s=>String(s)})();
  assert(neutral.includes('neutral 50% / 50%'));assert(!/leans|edge/.test(neutral));
 }
 const side=matchSource.slice(matchSource.indexOf('  function renderAISide()'),matchSource.indexOf('  /* ---------- boot ----------'));
 let sideNode={innerHTML:''};vm.runInNewContext(side+';renderAISide()',{window:{mcMarkup:String},pred:{lowConfidence:true,home:0.5,away:0.5},$:()=>sideNode});assert(sideNode.innerHTML.includes('No team is favoured'));assert(!sideNode.innerHTML.includes('Model leans'));
 console.log('PASS: basketball, football and baseball model explanations match their sports.');
 console.log('PASS: 6 captured real summary headers normalize correctly; mismatched event IDs rejected.');
 console.log('PASS: '+count+' American sports source parsing cases, including missing/blank scores that must not settle.');})().catch(e=>{console.error(e);process.exitCode=1;});
