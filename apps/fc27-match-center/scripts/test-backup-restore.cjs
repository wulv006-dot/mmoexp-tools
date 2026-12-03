'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {DatabaseSync,backup}=require('node:sqlite');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mmoexp-restore-'));
 let source,restored;
 try{
  source=new DatabaseSync(':memory:');
  source.exec('CREATE TABLE wallet(id TEXT PRIMARY KEY, coins INTEGER); CREATE TABLE orders(id TEXT PRIMARY KEY, status TEXT);');
  source.prepare('INSERT INTO wallet VALUES(?,?)').run('test-account',240);
  source.prepare('INSERT INTO orders VALUES(?,?)').run('test-order','pending');
  const target=path.join(dir,'backup.db');await backup(source,target);source.close();source=null;
  restored=new DatabaseSync(target);
  assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(restored.prepare('SELECT coins FROM wallet').get().coins,240);
  assert.equal(restored.prepare('SELECT status FROM orders').get().status,'pending');
  restored.prepare('UPDATE wallet SET coins=coins+20').run();
  assert.equal(restored.prepare('SELECT coins FROM wallet').get().coins,260);
  console.log('PASS: SQLite backup restores intact, preserves records and remains writable. Isolated test data only.');
 }finally{if(source)source.close();if(restored)restored.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
