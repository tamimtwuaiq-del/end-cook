// بديل محلي لـ D1 فوق node:sqlite — للاختبار فقط
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
export function makeEnv(extra={}){
  const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  const exec=(sql,args)=>{const s=db.prepare(sql);const num=/\?\d/.test(sql);
    const a=num?[Object.fromEntries(args.map((v,i)=>['?'+(i+1),v]))]:args;
    if(/^\s*(SELECT|WITH)/i.test(sql)||/RETURNING/i.test(sql))return {results:s.all(...a),meta:{changes:0}};
    const r=s.run(...a);return {results:[],meta:{changes:Number(r.changes)}}};
  const stmt=(sql,args=[])=>({sql,args,bind:(...a)=>stmt(sql,a),run:async()=>exec(sql,args),all:async()=>exec(sql,args),first:async()=>exec(sql,args).results[0]??null});
  return {raw:db,APP_SECRET:'local-test-secret-0123456789abcdef',SETUP_CODE:'local-setup',SITE_ORIGIN:'http://localhost:8791',
    DB:{prepare:s=>stmt(s),batch:async l=>{db.exec('BEGIN');try{const r=l.map(x=>exec(x.sql,x.args));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}},...extra};
}
