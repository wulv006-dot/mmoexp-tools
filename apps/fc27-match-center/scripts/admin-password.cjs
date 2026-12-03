'use strict';
const fs=require('node:fs');
const {passwordHash,username}=require('../local/admin-session');
async function main(){
 const [operation,name]=process.argv.slice(2);
 if(!['hash','set'].includes(operation)||operation==='set'&&!username(name)) throw Error('usage: admin-password.cjs hash | set <username> (password via stdin)');
 if(process.stdin.isTTY)throw Error('Pipe the password from a no-echo prompt via stdin');
 const hash=await passwordHash(fs.readFileSync(0,'utf8').replace(/\r?\n$/,''));
 if(operation==='hash'){console.log(hash);return;}
 if(!process.env.P2_DATA_DIR)throw Error('P2_DATA_DIR required');
 const S=require('../local/store');
 S.tx(()=>{
  const user=S.q.get('SELECT id FROM admin_users WHERE username=?',username(name));
  if(!user)throw Error('admin_not_found');
  S.q.run('UPDATE admin_users SET password_hash=?,auth_version=auth_version+1,failed_attempts=0,locked_until=0 WHERE id=?',hash,user.id);
  S.q.run('DELETE FROM mc_admin_sessions WHERE admin_id=?',user.id);
  S.audit('admin.password.rotated',{id:user.id});
 });
 console.log('Password rotated');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
