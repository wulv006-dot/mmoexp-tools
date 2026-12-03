const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const read = p => fs.readFileSync(require('node:path').join(__dirname, '..', p), 'utf8');
const core = read('web/assets/core.js');
const finalHelper=core.slice(core.indexOf('  function matchDisruption('),core.indexOf('  function stateText('));
const awaitingFinal=vm.runInNewContext(finalHelper+';awaitingFinal');
const needsScoreRefresh=vm.runInNewContext(finalHelper+';needsScoreRefresh');
assert.equal(awaitingFinal({state:'post',completed:false,home:{score:'2'},away:{score:'1'}}),true);
assert.equal(awaitingFinal({state:'post',completed:true,home:{score:''},away:{score:'1'}}),true);
assert.equal(awaitingFinal({state:'post',completed:true,home:{score:'2'},away:{score:'1'}}),false);
const poll = core.match(/pollSec\(\) \{([\s\S]*?)\n    \},/)[1];
const pollSec = vm.runInNewContext('(function(){' + poll + '})');
for (const [value, expected] of [[undefined,5],[5,5],[8,8],[60,60],[1,5],[99,5]]) assert.equal(pollSec.call({data:{pollSec:value}}),expected);
const helper = core.slice(core.indexOf('  function visibleScoreTargets('),core.indexOf('  function tickClockLabels('));
const rects = { a:{width:100,height:80,top:100,bottom:180,left:0,right:100},b:{width:100,height:80,top:900,bottom:980,left:0,right:100},c:{width:0,height:0,top:0,bottom:0,left:0,right:0} };
const visible = vm.runInNewContext(helper+';visibleScoreTargets',{Set,global:{innerHeight:844,innerWidth:390},document:{querySelector:s=>{const id=s.match(/data-id="([^"]+)/)[1];return rects[id]?{getBoundingClientRect:()=>rects[id]}:null;}}});
const targets = [['nfl','20261127'],['nba','20261127'],['mlb','20261127']];
const matches = ['a','b','c'].map((id,i)=>({id,league:targets[i][0],bucket:'20261127'}));
assert.equal(JSON.stringify(visible(targets,matches)),JSON.stringify([targets[0]]));
const rpc = read('local/rpc.js');
const save = rpc.slice(rpc.indexOf('RPC.admin_save_config ='),rpc.indexOf('/* Advertising changes'));
let stored;
const context = {RPC:{},need:()=>{},configRow:()=>({version:1,data:{theme:'dark',pollSec:10}}),S:{q:{run:(_,data)=>stored=JSON.parse(data)},nowISO:()=>'',audit:()=>{}},JSON,Math,Number,Object};
vm.runInNewContext(save,context);
for(const [value,expected]of [[5,5],[9,9],[60,60],[2,5],[90,60]]) { const result=context.RPC.admin_save_config({p_data:{pollSec:value}});assert.equal(result.data.pollSec,expected);assert.equal(stored.pollSec,expected);assert.equal(stored.theme,'dark'); }
for(const page of ['index-page','sports','match']) assert(read('web/assets/'+page+'.js').includes('P2.Cfg.pollSec() * 1000'),page+' must use admin interval');
for (const page of ['index-page','sports','match']) {
  const source=read('web/assets/'+page+'.js');
  const scheduler=source.match(/function scheduleLive\(\) \{([\s\S]*?)\n  \}/)[1];
  let delay, seconds=5;
  const ctx={P2:{OFFLINE:false,Cfg:{pollSec:()=>seconds},awaitingFinal,needsScoreRefresh},Date,Math,liveTimer:null,clearTimeout(){},setTimeout:(_,ms)=>{delay=ms;return 1;},tickLive(){},voteTick(){},all:[{state:'in'}],matches:[{state:'in'}],match:{state:'in',date:new Date().toISOString()},targets:()=>[[]],liveTargets:()=>[[]]};
  const run=vm.runInNewContext('(function(){'+scheduler+'})',ctx);
  run();assert.equal(delay,5000,page+' default timer');
  seconds=9;run();assert.equal(delay,9000,page+' changed admin setting');
  ctx.match={state:'post',completed:false,date:new Date().toISOString()};run();assert.equal(delay,9000,page+' must keep polling unconfirmed finals');
}
console.log('PASS: 5-second default, configurable interval, server bounds, visible-match selection and all three page schedulers');
