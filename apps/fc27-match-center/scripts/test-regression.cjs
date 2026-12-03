'use strict';
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const suites=['checkin-zones', 'main-login', 'operations', 'experience-status', 'checkin-calendar', 'audit-context', 'backup-restore', 'browser-sync', 'remote-session-boundary', 'preflight', 'backup-bundle', 'backup-worker', 'added-football-flow', 'football-source', 'american-sports-flow', 'american-sports-source', 'prediction-switch', 'mailer', 'host-integration', 'reward-delivery', 'wallet-snapshot-version', 'extra-time-settlement', 'disrupted-matches', 'result-corrections', 'score-polling', 'rule-tabs', 'account-resume', 'redemption-quote', 'order-numbers', 'result-review', 'markup-field-names'];
for(const name of suites){
 const result=spawnSync(process.execPath,[path.join(__dirname,'test-'+name+'.cjs')],{stdio:'inherit',timeout:10000});
 if(result.error||result.status!==0)throw Error('Regression failed: '+name,{cause:result.error});
}
console.log('PASS: '+suites.length+' application regression scripts');
