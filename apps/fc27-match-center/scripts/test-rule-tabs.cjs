'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
// Deliberately resolve the old account request after the user changes tabs.
const tabs=['points','checkin'].map(name=>({dataset:{ruleTab:name},classList:{toggle(){}},setAttribute(k,v){this[k]=v;}}));
const content={children:[],replaceChildren(node){this.children=[node];}},box={querySelector(){return content;},querySelectorAll(){return tabs;}};
let finishOld;
const window={mcMarkup:String,PointsAdmin:{render(node){return new Promise(resolve=>{finishOld=()=>{node.textContent='old rules result';resolve();};});}},TicketCheckin:{async render(node){node.textContent='current check-in rules';}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../admin/assets/reward-rules.js'),'utf8'),{window,document:{createElement(){return {textContent:'',className:''};}}});
(async()=>{const initial=window.RewardRules.render(box);assert.equal(typeof finishOld,'function');await tabs[1].onclick();finishOld();await initial;assert.equal(content.children[0].textContent,'current check-in rules');assert.equal(tabs[1]['aria-selected'],'true');assert.equal(tabs[0]['aria-selected'],'false');console.log('PASS: a delayed response cannot overwrite the currently selected reward-rule tab.');})().catch(e=>{console.error(e);process.exitCode=1;});
