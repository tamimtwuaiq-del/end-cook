import test from 'node:test';import assert from 'node:assert/strict';
import worker from '../index.js';import {makeEnv} from './d1.mjs';
const pw=c=>c.repeat(64),D=86400e3;
const env=makeEnv();
async function call(path,body,token){const r=await worker.fetch(new Request('http://x'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined}),env);return {s:r.status,...await r.json()}}
function days(n){const out=[];for(let t=Date.now()+D;out.length<n;t+=D){const d=new Date(t+3*36e5);if(d.getUTCDay()<=4)out.push(d.toISOString().slice(0,10))}return out}
const [d1]=days(1);let admin,stu,sid,other;let g=0;const gid=()=>'testgroup'+(++g);
const order=(o={},t=stu)=>call('/orders',{group:gid(),items:{m44:2},mode:'daily',dates:[d1],pay:'wallet',total:18,...o},t);
const st=t=>call('/state',null,t);

test('setup, register, activation',async()=>{
  assert.equal((await call('/setup',{code:'wrong',name:'Admin One',ident:'0500000009',pw:pw('a')})).s,403);
  admin=(await call('/setup',{code:'local-setup',name:'Admin One',ident:'0500000009',pw:pw('a')})).token;assert.ok(admin);
  assert.equal((await call('/setup',{code:'local-setup',name:'Admin Two',ident:'0500000008',pw:pw('a')})).s,409);
  assert.equal((await call('/register',{name:'Student A',ident:'0500000001',nid:'1234567890',pw:pw('b')})).s,400);
  stu=(await call('/register',{name:'Student A',ident:'0500000001',nid:'1000000008',pw:pw('b'),role:'staff',admin:1,status:'active'})).token;
  const s=await st(stu);sid=s.me.id;assert.equal(s.me.role,'student');assert.equal(s.me.status,'pending');assert.equal(s.me.admin,false);
  assert.equal((await call('/register',{name:'Student B',ident:'0500000002',nid:'1000000008',pw:pw('b')})).s,409);
  other=(await call('/register',{name:'Student B',ident:'0500000002',nid:'2000000006',pw:pw('c')})).token;
  assert.equal((await order({pay:'cash'})).s,403);
});
test('student cannot use staff endpoints',async()=>{
  for(const [p,b] of [['/wallet',{id:sid,amount:50,ref:'cheatcheat1'}],['/students/status',{id:sid,status:'active'}],['/students/nid',{id:sid}],['/orders/status',{ids:['x'],to:'ready'}],['/staff',{}],['/reset',{id:sid,pw:pw('d')}]])assert.equal((await call(p,b,stu)).s,403,p);
  assert.equal((await call('/wallet',{id:sid,amount:50,ref:'cheatcheat1'})).s,401);
});
test('top-up is recorded once and never negative',async()=>{
  assert.equal((await call('/wallet',{id:sid,amount:50,ref:'topup00001'},admin)).s,409);
  await call('/students/status',{id:sid,status:'active'},admin);
  assert.equal((await call('/wallet',{id:sid,amount:50,ref:'topup00001'},admin)).wallet,50);
  assert.equal((await call('/wallet',{id:sid,amount:50,ref:'topup00001'},admin)).wallet,50);
  assert.equal((await call('/wallet',{id:sid,amount:-60,ref:'withdraw01'},admin)).s,409);
  for(const a of [0,501,'x',NaN,0.001])assert.equal((await call('/wallet',{id:sid,amount:a,ref:'badamount1'},admin)).s,400);
  assert.equal((await st(stu)).me.wallet,50);
});
test('orders: pricing, balance, idempotency',async()=>{
  assert.equal((await order({total:1})).s,409);
  for(const items of [{m44:-1},{m44:1.5},{constructor:1},{q01:1,m01:1},{},{'m44|ZZ':1}])assert.equal((await order({items})).s,400);
  for(const dates of [['2020-01-01'],[],['2099-01-04'],['x']])assert.equal((await order({dates})).s,400);
  const id=gid(),a=await call('/orders',{group:id,items:{m44:2},mode:'daily',dates:[d1],pay:'wallet',total:18},stu),b=await call('/orders',{group:id,items:{m44:2},mode:'daily',dates:[d1],pay:'wallet',total:18},stu);
  assert.equal(a.s,200);assert.equal(b.s,200);let s=await st(stu);assert.equal(s.orders.length,1);assert.equal(s.me.wallet,32);
  assert.equal((await order({items:{m44:4},total:36})).s,402);assert.equal((await st(stu)).orders.length,1);
  assert.equal((await order({promo:'EC10',total:16.2})).s,400);
});
test('two simultaneous orders cannot overspend',async()=>{
  const r=await Promise.all([order(),order()]);assert.deepEqual(r.map(x=>x.s).sort(),[200,402]);assert.equal((await st(stu)).me.wallet,14);
});
test('cancel refunds once, only own pending orders',async()=>{
  const o=(await st(stu)).orders;const id=o[0].id;
  assert.equal((await call('/orders/cancel',{id},other)).s,409);
  assert.equal((await call('/orders/cancel',{id},stu)).refund,true);assert.equal((await call('/orders/cancel',{id},stu)).s,409);
  assert.equal((await st(stu)).me.wallet,32);
  const id2=o[1].id;assert.equal((await call('/orders/status',{ids:[id2],to:'ready'},admin)).done,0);
  assert.equal((await call('/orders/status',{ids:[id2],to:'preparing'},admin)).done,1);
  assert.equal((await call('/orders/cancel',{id:id2},stu)).s,409);assert.equal((await st(stu)).me.wallet,32);
  await call('/orders/status',{ids:[id2],to:'ready'},admin);await call('/orders/status',{ids:[id2],to:'delivered'},admin);
  assert.equal((await call('/orders/rate',{id:id2,stars:5,text:'ok'},stu)).s,200);assert.equal((await call('/orders/rate',{id:id2,stars:1},stu)).s,409);
});
test('weekly plan splits to the exact total',async()=>{
  const dates=days(3);const r=await order({items:{h21:1},mode:'weekly',dates,pay:'cash',total:41.32});assert.equal(r.s,200,r.error);
  const o=(await st(stu)).orders.filter(x=>x.mode==='weekly');assert.equal(Math.round(o.reduce((a,x)=>a+x.total,0)*100),4132);
});
test('Tuwaiq 25% discount on ruqaq only, stacked with the plan',async()=>{
  assert.equal((await order({items:{q01:2},pay:'cash',total:18})).s,409);
  assert.equal((await order({items:{q01:2},pay:'cash',total:13.5})).s,200);
  assert.equal((await order({items:{'q01|TW':1},mode:'weekly',dates:days(3),pay:'cash',total:32.06})).s,200);
  assert.equal((await order({items:{b76:1},pay:'cash',total:16})).s,200);
});
test('ledger always equals wallet',async()=>{
  const r=env.raw.prepare("SELECT u.wallet w,(SELECT COALESCE(SUM(amount),0) FROM ledger WHERE user_id=u.id) l FROM users u").all();r.forEach(x=>assert.equal(x.w,x.l));
  assert.equal(env.raw.prepare('SELECT COUNT(*) n FROM ledger WHERE balance IS NULL').get().n,0);
});
test('national id is encrypted, masked, and audited',async()=>{
  const row=env.raw.prepare('SELECT * FROM users WHERE id=?').get(sid);assert.ok(!JSON.stringify(row).includes('1000000008'));
  assert.ok(!JSON.stringify(await st(admin)).includes('1000000008'));
  assert.equal((await call('/students/nid',{id:sid},admin)).nid,'1000000008');assert.equal(env.raw.prepare("SELECT COUNT(*) n FROM audit WHERE action='view-nid'").get().n,1);
});
test('isolation between students',async()=>{const s=await st(other);assert.equal(s.orders.length,0);assert.equal(s.users.length,0);assert.equal(s.ledger.length,0)});
test('passwords: lockout, reset, forced change',async()=>{
  assert.equal((await call('/login',{ident:'0500000001',pw:pw('b')})).s,200);
  for(let i=0;i<6;i++)assert.equal((await call('/login',{ident:'0500000001',pw:pw('0')})).s,401);
  assert.equal((await call('/login',{ident:'0500000001',pw:pw('b')})).s,429);
  await call('/reset',{id:sid,pw:pw('e')},admin);assert.equal((await st(stu)).s,401);
  stu=(await call('/login',{ident:'0500000001',pw:pw('e')})).token;assert.equal((await order({pay:'cash'})).s,403);
  assert.equal((await call('/password',{old:pw('1'),pw:pw('f')},stu)).s,403);assert.equal((await call('/password',{old:pw('e'),pw:pw('f')},stu)).s,200);
  assert.equal((await order({pay:'cash'})).s,200);
});
test('staff accounts: only admin adds or blocks',async()=>{
  await call('/staff',{name:'Staff Two',ident:'0500000007',pw:pw('7')},admin);let t=(await call('/login',{ident:'0500000007',pw:pw('7')})).token;
  assert.equal((await call('/wallet',{id:sid,amount:5,ref:'topup00009'},t)).s,403);
  await call('/password',{old:pw('7'),pw:pw('8')},t);assert.equal((await call('/wallet',{id:sid,amount:5,ref:'topup00009'},t)).s,200);
  assert.equal((await call('/staff',{name:'Staff Three',ident:'0500000006',pw:pw('7')},t)).s,403);
  const u=(await st(admin)).users.find(x=>x.name==='Staff Two');await call('/staff/status',{id:u.id,status:'blocked'},admin);assert.equal((await st(t)).s,401);
});
test('state version short-circuits',async()=>{const s=await st(stu);assert.equal((await call('/state?v='+encodeURIComponent(s.ver),null,stu)).same,true)});
