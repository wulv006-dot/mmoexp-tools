'use strict';
const path=require('node:path');
const store=require('../local/store');
const data=path.dirname(store.DB_FILE);
async function main(){
 const mode=process.argv[2];
 if(process.argv.length!==3||!['cleanup','archive','dry-run'].includes(mode)||!process.env.P2_DATA_DIR)
  throw Error('usage: set P2_DATA_DIR and run maintenance.cjs cleanup | archive | dry-run');
 if(mode==='archive'){
  const counts=await require('../serve').archiveSports();
  store.audit('maintenance.sports_archive',counts);
  console.log(JSON.stringify(counts));
  if(counts.failures)process.exitCode=1;
 }else{
  const counts=require('../local/maintenance').clean(store,{
   uploads:process.env.P2_UPLOAD_DIR||path.join(data,'uploads'),
   cache:process.env.P2_ESPN_CACHE_FILE,
   archive:path.join(data,'audit-archive'),dryRun:mode==='dry-run'
  });
  console.log(JSON.stringify({dryRun:mode==='dry-run',...counts}));
 }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
