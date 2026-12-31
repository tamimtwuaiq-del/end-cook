import test from 'node:test';import assert from 'node:assert/strict';
import worker from '../index.js';import {makeEnv} from './d1.mjs';
const pw=c=>c.repeat(64),D=86400e3;
const env=makeEnv();
// الاختبارات تشمل كل المطاعم، و«قريباً» لها اختبارها
const REST=globalThis.EC_MENU.REST,SOON=Object.keys(REST).filter(k=>REST[k].soon);SOON.forEach(k=>delete REST[k].soon);
const HELD=globalThis.EC_MENU.MENU.filter(m=>m.hold);HELD.forEach(m=>{m.hold=false});
async function call(path,body,token){const r=await worker.fetch(new Request('http://x'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined}),env);return {s:r.status,...await r.json()}}
function days(n){const out=[];for(let t=Date.now()+D;out.length<n;t+=D){const d=new Date(t+3*36e5);if(d.getUTCDay()<=4)out.push(d.toISOString().slice(0,10))}return out}
const [d1]=days(1);let admin,stu,sid,other;let g=0;const gid=()=>'testgroup'+(++g);
// طلب كامل مثل الحقيقي: رابط دفع، ثم زيرو تقول اندفع، ثم التأكيد
async function order(o={},t=stu){
  const {pay,...b}={group:gid(),items:{m44:2},mode:'daily',dates:[d1],total:18,...o},old=globalThis.fetch,key=env.ZERO_KEY,id='helper-'+b.group;let sum;
  env.raw.exec("DELETE FROM throttle WHERE k LIKE 'pay:%' OR k='zero'");env.ZERO_KEY='sk_live_test';
  globalThis.fetch=async(u,x)=>{if(String(u).endsWith('/paylinks/quick')){sum=JSON.parse(x.body).amount;return Response.json({data:{paylinkId:id,url:'https://00pays.com/paylink/'+id}})}return Response.json({data:{paylinkId:id,paymentStatus:'paid',amount:sum,currency:'SAR'}})};
  try{const a=await call('/pay',b,t);if(a.s!==200)return a;const c=await call('/pay/check',{group:b.group},t);assert.equal(c.state,'ordered');return c}
  finally{globalThis.fetch=old;if(key)env.ZERO_KEY=key;else delete env.ZERO_KEY}
}
const st=t=>call('/state',null,t);

test('setup, register, activation',async()=>{
  assert.equal((await call('/setup',{code:'wrong',name:'Admin One',ident:'0500000009',pw:pw('a')})).s,403);
  admin=(await call('/setup',{code:'local-setup',name:'Admin One',ident:'0500000009',pw:pw('a')})).token;assert.ok(admin);
  assert.equal((await call('/setup',{code:'local-setup',name:'Admin Two',ident:'0500000008',pw:pw('a')})).s,409);
  assert.equal((await call('/register',{name:'Student A',ident:'0500000001',nid:'1234567890',pw:pw('b')})).s,400);
  stu=(await call('/register',{name:'Student A',ident:'0500000001',nid:'1000000008',pw:pw('b'),role:'staff',admin:1,status:'active'})).token;
  const s=await st(stu);sid=s.me.id;assert.equal(s.me.role,'student');assert.equal(s.me.status,'active');assert.equal(s.me.admin,false);
  assert.equal((await call('/register',{name:'Student B',ident:'0500000002',nid:'1000000008',pw:pw('b')})).s,409);
  other=(await call('/register',{name:'Student B',ident:'0500000002',nid:'2000000006',pw:pw('c')})).token;
  env.raw.prepare("UPDATE users SET status='pending' WHERE id=?").run(sid); // حساب غير مفعّل ما يطلب ولا ينشحن
  assert.equal((await order({})).s,403);
});
test('student cannot use staff endpoints',async()=>{
  for(const [p,b] of [['/refund',{id:sid,amount:50,ref:'cheatcheat1'}],['/students/status',{id:sid,status:'active'}],['/students/nid',{id:sid}],['/orders/status',{ids:['x'],to:'ready'}],['/staff',{}],['/reset',{id:sid,pw:pw('d')}]])assert.equal((await call(p,b,stu)).s,403,p);
  assert.equal((await call('/refund',{id:sid,amount:50,ref:'cheatcheat1'})).s,401);
});
test('no wallet: nobody tops up, and nothing is ordered without paying',async()=>{
  await call('/students/status',{id:sid,status:'active'},admin);
  assert.equal((await call('/wallet',{id:sid,amount:50,ref:'topup00001'},admin)).s,404);
  for(const pay of ['wallet','cash'])assert.equal((await call('/orders',{group:gid(),items:{m44:2},mode:'daily',dates:[d1],pay,total:18},stu)).s,409);
  assert.equal((await st(stu)).orders.length,0);
});
test('orders: pricing, no promo codes, no notes',async()=>{
  assert.equal((await order({total:1})).s,409);
  for(const items of [{m44:-1},{m44:1.5},{constructor:1},{},{'m44|ZZ':1}])assert.equal((await order({items})).s,400);
  for(const dates of [['2020-01-01'],[],['2099-01-04'],['x']])assert.equal((await order({dates})).s,400);
  assert.equal((await order({promo:'EC10',total:16.2})).s,409);
  assert.equal((await order({note:'hello',promo:'EC10'})).s,200);assert.equal((await order()).s,200);
  const s=await st(stu);assert.equal(s.orders.length,2);assert.equal(s.me.wallet,0);assert.ok(s.orders.every(o=>o.note===''&&o.promo===''&&o.discount===0));
});
test('ordering closes at each restaurant time: maps 8:00, the rest 7:00, mixed cart at the earliest',async()=>{
  const real=Date.now,at=(h,m)=>Date.parse(d1+'T00:00:00Z')+(h-3)*36e5+m*6e4;const e=makeEnv();e.ZERO_KEY='sk_live_test';
  const t=(await (await worker.fetch(new Request('http://x/register',{method:'POST',body:JSON.stringify({name:'Student T',ident:'0500000001',nid:'1000000008',pw:pw('b')})}),e)).json()).token;
  const old=globalThis.fetch;globalThis.fetch=async()=>Response.json({data:{paylinkId:'late'+Math.random().toString(36).slice(2,10),url:'https://00pays.com/paylink/x'}});
  const go=async(items={m44:2})=>(await worker.fetch(new Request('http://x/pay',{method:'POST',headers:{Authorization:'Bearer '+t},body:JSON.stringify({group:gid(),items,mode:'daily',dates:[d1],total:18})}),e)).status;
  try{const tea={q02:2},mix={q02:1,m44:1};Date.now=()=>at(6,59);for(const i of [undefined,tea,mix])assert.equal(await go(i),200);Date.now=()=>at(7,0);assert.equal(await go(),200);assert.equal(await go(tea),400);assert.equal(await go(mix),400);Date.now=()=>at(7,59);assert.equal(await go(),200);Date.now=()=>at(8,0);assert.equal(await go(),400)}finally{Date.now=real;globalThis.fetch=old}
});
test('same-day orders: noon to 7:59 pm, then the next day; cancel follows the order\'s own window',async()=>{
  const real=Date.now,old=globalThis.fetch,at=(h,m)=>Date.parse(d1+'T00:00:00Z')+(h-3)*36e5+m*6e4,e=makeEnv();e.ZERO_KEY='sk_live_test';let sum,paid=false,badge;
  const c=async(p,b,t)=>{const r=await worker.fetch(new Request('http://x'+p,{method:b?'POST':'GET',headers:t?{Authorization:'Bearer '+t}:{},body:b?JSON.stringify(b):undefined}),e);return {s:r.status,...await r.json()}};
  globalThis.fetch=async(u,x)=>{const id='late'+gid();if(String(u).endsWith('/paylinks/quick')){const j=JSON.parse(x.body);sum=j.amount;badge=j.display.header.badge_value;return Response.json({data:{paylinkId:id,url:'https://00pays.com/paylink/'+id}})}return Response.json({data:{paylinkId:String(u).split('/').at(-2),paymentStatus:'paid',amount:sum,currency:'SAR'}})};
  try{
    Date.now=()=>at(6,0);const t=(await c('/register',{name:'Student T',ident:'0500000001',nid:'1000000008',pw:pw('b')})).token,body=()=>({group:gid(),items:{m44:2},mode:'daily',dates:[d1],total:18});
    const buy=async()=>{const b=body(),r=await c('/pay',b,t);return r.s!==200?r.s:(await c('/pay/check',{group:b.group},t)).state};
    assert.equal(await buy(),'ordered');assert.equal(badge,'08:30');
    for(const [h,m,x] of [[8,0,400],[11,59,400],[12,0,'ordered'],[19,59,'ordered'],[20,0,400]]){Date.now=()=>at(h,m);assert.equal(await buy(),x,h+':'+m)}
    assert.equal(badge,'عند الجاهزية');
    const l=e.raw.prepare('SELECT id FROM orders ORDER BY created_at').all().map(o=>o.id);Date.now=()=>at(19,59);
    assert.equal((await c('/orders/cancel',{id:l[0]},t)).s,409);assert.equal((await c('/orders/cancel',{id:l[1]},t)).refund,true);
    Date.now=()=>at(20,0);assert.equal((await c('/orders/cancel',{id:l[2]},t)).s,409);
  }finally{Date.now=real;globalThis.fetch=old}
});
test('cancel refunds once, only own pending orders',async()=>{
  const o=(await st(stu)).orders;const id=o[0].id;
  assert.equal((await call('/orders/cancel',{id},other)).s,409);
  assert.equal((await call('/orders/cancel',{id},stu)).refund,true);assert.equal((await call('/orders/cancel',{id},stu)).s,409);
  assert.equal((await st(stu)).me.wallet,18);assert.ok((await st(admin)).notifs.some(n=>/للإرجاع.*18\.00/.test(n.text)));
  const id2=o[1].id;assert.equal((await call('/orders/status',{ids:[id2],to:'ready'},admin)).done,0);
  assert.equal((await call('/orders/status',{ids:[id2],to:'preparing'},admin)).done,1);
  assert.equal((await call('/orders/cancel',{id:id2},stu)).s,409);assert.equal((await st(stu)).me.wallet,18);
  await call('/orders/status',{ids:[id2],to:'ready'},admin);await call('/orders/status',{ids:[id2],to:'delivered'},admin);
  assert.equal((await call('/orders/rate',{id:id2,stars:5,text:'ok'},stu)).s,200);assert.equal((await call('/orders/rate',{id:id2,stars:1},stu)).s,409);
});
test('money owed is marked returned once, never more than owed',async()=>{
  const back=(amount,ref)=>call('/refund',{id:sid,amount,ref},admin);
  for(const a of [0,-5,'x',null,0.001])assert.equal((await back(a,'badamount1')).s,400);
  assert.equal((await back(18.01,'refund0001')).s,409);
  assert.equal((await back(18,'refund0002')).s,200);assert.equal((await back(18,'refund0002')).s,200);assert.equal((await back(18,'refund0003')).s,409);
  const s=await st(stu);assert.equal(s.me.wallet,0);assert.equal(s.notifs.filter(n=>n.text.includes('أُعيد إليك 18.00')).length,1);assert.deepEqual((await st(admin)).ledger.map(l=>l.amount),[-18]);
});
test('no restaurant discount: full price, and none for many days',async()=>{
  assert.equal((await order({items:{q02:2},total:13.5})).s,409);assert.equal((await order({items:{q02:2},total:18})).s,200);
  assert.equal((await order({items:{'q02|TW':1},mode:'weekly',dates:days(3),total:45})).s,409);assert.equal((await order({items:{'q02|TW':1},mode:'weekly',dates:days(1),total:15})).s,200);
  assert.ok(Object.values(globalThis.EC_MENU.REST).every(r=>!r.off));
});
test('rehab: open, menu prices, allergy notes',async()=>{
  const M=globalThis.EC_MENU;assert.ok(!REST.rehab.soon);assert.equal(M.MENU.filter(m=>m.cat==='rehab').length,12);
  assert.deepEqual(['r01','r01|L','r21','r21|L','r02','r02|L','r03','r04','r05','r06','r41','r42','r43','r44','r45'].map(k=>M.PRICES[k]),[7,9,7,9,17,18,9,16,15,16,14,14,14,9,9]);
  assert.ok(M.MENU.find(m=>m.id==='r43').al.includes('nuts'));
});
test('held items: new orders are refused, only the listed MAPS sweets are held',async()=>{
  assert.deepEqual(HELD.map(m=>m.id),['m41','m44','m45','m46','m52','m53','m55','m56','m57']);HELD[0].hold=true;
  try{assert.equal((await order({items:{m44:1,m41:1}})).s,409)}finally{HELD[0].hold=false}
});
test('coming soon: no new order or chat, only khathra is closed, an already paid order still goes through',async()=>{
  assert.deepEqual(SOON,['khathra']);REST.ruqaq.soon=1;
  try{
    for(const items of [{q02:2},{q02:1,m44:1}])assert.equal((await order({items})).s,409);
    assert.equal((await call('/chat',{rest:'ruqaq',text:'hi',ref:'soonchat01'},stu)).s,409);
  }finally{delete REST.ruqaq.soon}
  const old=globalThis.fetch,g=gid();let sum;env.raw.exec('DELETE FROM throttle');env.ZERO_KEY='sk_live_test';
  globalThis.fetch=async(u,x)=>{if(String(u).endsWith('/paylinks/quick')){sum=JSON.parse(x.body).amount;return Response.json({data:{paylinkId:'soon-1',url:'https://00pays.com/paylink/soon-1'}})}return Response.json({data:{paylinkId:'soon-1',paymentStatus:'paid',amount:sum,currency:'SAR'}})};
  try{assert.equal((await call('/pay',{group:g,items:{q02:2},mode:'daily',dates:[d1],total:18},stu)).s,200);REST.ruqaq.soon=1;assert.equal((await call('/pay/check',{group:g},stu)).state,'ordered')}
  finally{globalThis.fetch=old;delete env.ZERO_KEY;delete REST.ruqaq.soon}
});
test('academies: apple has maps only, the order keeps its place and maps sees it, old pages mean tuwaiq',async()=>{
  const S=globalThis.EC_MENU.SITES;assert.deepEqual(S.apple.rests.filter(k=>!SOON.includes(k)),['maps']);assert.deepEqual(S.tuwaiq.rests.slice().sort(),Object.keys(REST).sort());
  for(const items of [{q02:2},{q02:1,m44:1}])assert.equal((await order({items,site:'apple'})).s,409);
  for(const site of ['mars','constructor','',5])assert.equal((await order({site})).s,400);
  const a=gid(),b=gid();assert.equal((await order({group:a,site:'apple'})).s,200);assert.equal((await order({group:b})).s,200);
  const find=(s,x)=>s.orders.find(o=>o.groupId===x);const s=await st(stu),w=await st(admin);
  assert.equal(find(s,a).site,'apple');assert.equal(find(s,b).site,'tuwaiq');assert.equal(find(w,a).site,'apple');
  const n=env.raw.prepare("SELECT text FROM notifs WHERE target='staff:maps' AND kind='new' ORDER BY id DESC LIMIT 2").all();assert.match(n[1].text,/أكاديمية أبل$/);assert.match(n[0].text,/أكاديمية طويق$/);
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
  stu=(await call('/login',{ident:'0500000001',pw:pw('e')})).token;assert.equal((await order({})).s,403);
  assert.equal((await call('/password',{old:pw('1'),pw:pw('f')},stu)).s,403);assert.equal((await call('/password',{old:pw('e'),pw:pw('f')},stu)).s,200);
  assert.equal((await order({})).s,200);
});
test('staff accounts: only admin adds or blocks',async()=>{
  await call('/staff',{name:'Staff Two',ident:'0500000007',pw:pw('7')},admin);let t=(await call('/login',{ident:'0500000007',pw:pw('7')})).token;
  assert.equal((await call('/refund',{id:sid,amount:5,ref:'topup00009'},t)).s,403);
  await call('/password',{old:pw('7'),pw:pw('8')},t);assert.equal((await call('/refund',{id:sid,amount:5,ref:'topup00009'},t)).s,409);
  assert.equal((await call('/staff',{name:'Staff Three',ident:'0500000006',pw:pw('7')},t)).s,403);
  const u=(await st(admin)).users.find(x=>x.name==='Staff Two');await call('/staff/status',{id:u.id,status:'blocked'},admin);assert.equal((await st(t)).s,401);
});
test('state version short-circuits',async()=>{const s=await st(stu);assert.equal((await call('/state?v='+encodeURIComponent(s.ver),null,stu)).same,true)});

/* ---------- الدخول بالإيميل ---------- */
const E=makeEnv({BREVO_KEY:'k',MAIL_FROM:'from@example.test'});let sent=[],mailOk=true;
globalThis.fetch=async(u,o)=>{assert.equal(String(u),'https://api.brevo.com/v3/smtp/email');const b=JSON.parse(o.body);sent.push([b.to[0].email,b.subject.slice(0,6)]);return new Response('{}',{status:mailOk?201:500})};
async function ec(path,body,token){const r=await worker.fetch(new Request('http://x'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined}),E);return {s:r.status,...await r.json()}}
const unthrottle=()=>E.raw.exec('DELETE FROM throttle');
const mail=async id=>{unthrottle();const r=await ec('/code',{ident:id});assert.equal(r.s,200,r.error);return sent.at(-1)[1]};
const wrong=c=>c==='111111'?'222222':'111111';
test('email off: old way still works',async()=>{assert.equal((await call('/')).email,false);assert.equal((await call('/code',{ident:'a@b.co'})).s,503)});
test('email: register needs a verified address',async()=>{
  assert.equal((await ec('/')).email,true);
  assert.equal((await ec('/register',{name:'Student E',ident:'e@school.sa',nid:'1000000008',pw:pw('b')})).s,403);
  assert.equal((await ec('/code',{ident:'0500000001'})).s,400);
  const c=await mail('E@School.sa');assert.equal(sent.at(-1)[0],'e@school.sa');assert.ok(!JSON.stringify(E.raw.prepare('SELECT * FROM codes').all()).includes(c));
  assert.equal((await ec('/code',{ident:'e@school.sa'})).s,429);
  assert.equal((await ec('/verify',{ident:'e@school.sa',code:wrong(c)})).s,403);
  const v=await ec('/verify',{ident:'e@school.sa',code:c});assert.equal(v.fresh,true);
  assert.equal((await ec('/verify',{ident:'e@school.sa',code:c})).s,410);
  assert.equal((await ec('/register',{name:'Thief',ident:'other@school.sa',ticket:v.ticket,nid:'1000000008'})).s,403);
  const r=await ec('/register',{name:'Student E',ident:'e@school.sa',ticket:v.ticket,nid:'1000000008'});assert.equal(r.s,200,r.error);
  const s=await ec('/state',null,r.token);assert.equal(s.me.status,'active');assert.equal(s.me.role,'student');assert.equal(s.me.hasPw,false);assert.equal(s.email,true);
  for(const p of ['b','0'])assert.equal((await ec('/login',{ident:'e@school.sa',pw:pw(p)})).s,401);
});
test('email: five wrong tries kill the code, expiry works',async()=>{
  let c=await mail('e@school.sa');for(let i=0;i<4;i++)assert.equal((await ec('/verify',{ident:'e@school.sa',code:wrong(c)})).s,403);
  assert.equal((await ec('/verify',{ident:'e@school.sa',code:wrong(c)})).s,410);assert.equal((await ec('/verify',{ident:'e@school.sa',code:c})).s,410);
  c=await mail('e@school.sa');E.raw.exec('UPDATE codes SET expires_at=1');assert.equal((await ec('/verify',{ident:'e@school.sa',code:c})).s,410);
  c=await mail('e@school.sa');const r=await Promise.all([1,2].map(()=>ec('/verify',{ident:'e@school.sa',code:c})));assert.deepEqual(r.map(x=>x.s).sort(),[200,410]);
});
test('email: password is optional, forgot clears it and ends other sessions',async()=>{
  const a=(await ec('/verify',{ident:'e@school.sa',code:await mail('e@school.sa')})).token;
  assert.equal((await ec('/password',{pw:pw('d')},a)).s,200);assert.equal((await ec('/password',{pw:pw('c')},a)).s,400);
  assert.equal((await ec('/login',{ident:'e@school.sa',pw:pw('d')})).s,200);
  const b=(await ec('/verify',{ident:'e@school.sa',code:await mail('e@school.sa'),forgot:true})).token;
  assert.equal((await ec('/state',null,a)).s,401);assert.equal((await ec('/state',null,b)).me.hasPw,false);
});
test('email: admin adds staff without a password; phone account links an email',async()=>{
  const adm=(await ec('/setup',{code:'local-setup',name:'Admin One',ident:'0500000009',pw:pw('a')})).token;
  assert.equal((await ec('/staff',{name:'Rest One',ident:'rest@school.sa'},adm)).s,200);assert.equal((await ec('/staff',{name:'Rest Two',ident:'0500000003'},adm)).s,400);
  const t=(await ec('/verify',{ident:'rest@school.sa',code:await mail('rest@school.sa')})).token;const s=await ec('/state',null,t);assert.equal(s.me.role,'staff');assert.equal(s.me.mustChange,false);assert.equal(s.me.admin,false);
  assert.equal((await ec('/email',{ident:'e@school.sa',code:'123456'},adm)).s,409);
  const c=await mail('boss@school.sa');assert.equal((await ec('/email',{ident:'boss@school.sa',code:wrong(c)},adm)).s,403);assert.equal((await ec('/email',{ident:'boss@school.sa',code:c},adm)).s,200);
  assert.equal((await ec('/state',null,adm)).me.identifier,'boss@school.sa');assert.equal((await ec('/login',{ident:'0500000009',pw:pw('a')})).s,401);
});
test('email: provider failure is reported',async()=>{mailOk=false;unthrottle();assert.equal((await ec('/code',{ident:'x@school.sa'})).s,502);mailOk=true});

/* ---------- Gmail ---------- */
import {smtp} from '../smtp.js';
const te=new TextEncoder(),td=new TextDecoder();
function fakeSmtp(log,{auth='235 ok',split=false,mute=false}={}){return (addr,opt)=>{
  let out,data=null;const send=x=>{if(mute)return;if(split)for(const ch of x)out.enqueue(te.encode(ch));else out.enqueue(te.encode(x))};
  log.push([addr.hostname,addr.port,opt.secureTransport]);
  return {close:async()=>{log.push('closed')},readable:new ReadableStream({start(c){out=c;send('220 hi\r\n')}}),writable:new WritableStream({write(b){
    const t=td.decode(b);
    if(data!==null){data+=t;if(data.endsWith('\r\n.\r\n')){log.push(['msg',data]);data=null;send('250 ok\r\n')}return}
    log.push(t.trim());
    if(t.startsWith('EHLO'))send('250-smtp.gmail.com\r\n250-AUTH PLAIN\r\n250 SMTPUTF8\r\n');else if(t.startsWith('AUTH'))send(auth+'\r\n');else if(t.startsWith('DATA')){data='';send('354 go\r\n')}else if(!t.startsWith('QUIT'))send('250 ok\r\n');
  }})}}}
test('gmail: code is sent over TLS and works',async()=>{
  const log=[],g=makeEnv({GMAIL_PASS:'abcd efgh ijkl mnop',MAIL_FROM:'from@gmail.com',SMTP_CONNECT:fakeSmtp(log,{split:true})});
  const gc=async(p,b)=>{const r=await worker.fetch(new Request('http://x'+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}),g);return {s:r.status,...await r.json()}};
  for(const x of ['a>b@c.co','a@b.co>','"a"@b.co'])assert.equal((await gc('/code',{ident:x})).s,400,x);
  assert.equal((await gc('/code',{ident:'to@school.sa'})).s,200);
  assert.deepEqual(log[0],['smtp.gmail.com',465,'on']);
  assert.equal(atob(log.find(x=>String(x).startsWith('AUTH')).slice(11)),'\0from@gmail.com\0abcdefghijklmnop');
  assert.ok(log.includes('MAIL FROM:<from@gmail.com>')&&log.includes('RCPT TO:<to@school.sa>')&&log.includes('closed'));
  const m=log.find(x=>x[0]==='msg')[1];m.split('\r\n').forEach(l=>assert.ok(l.length<=100&&/^[\x20-\x7e]*$/.test(l),l));
  const subj=m.match(/Subject: (=\?UTF-8\?B\?(.+?)\?=)/);assert.ok(subj[1].length<=75);
  const code=Buffer.from(subj[2],'base64').toString().slice(0,6);assert.match(code,/^\d{6}$/);
  const html=Buffer.from(m.split('text/html')[1].split('\r\n\r\n')[1].split('\r\n--')[0],'base64').toString();assert.ok(html.includes(code)&&html.endsWith('</div>'));
  assert.equal((await gc('/verify',{ident:'to@school.sa',code})).fresh,true);
  g.SMTP_CONNECT=fakeSmtp([],{auth:'535 bad'});assert.equal((await gc('/code',{ident:'t2@school.sa'})).s,502);
});
test('gmail: silent server times out',async()=>{const log=[];await assert.rejects(smtp({user:'a@b.co',pass:'x',timeout:50,connect:fakeSmtp(log,{mute:true})},{to:'c@d.co',subject:'s',text:'t',html:'h'}),/timeout/);assert.ok(log.includes('closed'))});
test('email: first admin is created with a verified address',async()=>{
  let subj='';const g=makeEnv({BREVO_KEY:'k',MAIL_FROM:'f@e.co'}),old=globalThis.fetch;globalThis.fetch=async(u,o)=>{subj=JSON.parse(o.body).subject;return new Response('{}')};
  const gc=async(p,b)=>{const r=await worker.fetch(new Request('http://x'+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}),g);return {s:r.status,...await r.json()}};
  const a={code:'local-setup',name:'Boss One',ident:'boss@x.co'};assert.equal((await gc('/setup',a)).s,403);
  await gc('/code',{ident:a.ident});const {ticket}=await gc('/verify',{ident:a.ident,code:subj.slice(0,6)});
  assert.equal((await gc('/setup',{...a,ticket,code:'bad'})).s,403);assert.equal((await gc('/setup',{...a,ticket,ident:'z@x.co'})).s,403);
  assert.ok((await gc('/setup',{...a,ticket})).token);assert.equal((await gc('/setup',{...a,ticket})).s,409);globalThis.fetch=old;
});

test('restaurant account sees and changes only its own orders',async()=>{
  assert.equal((await call('/staff',{name:'Bad Rest',ident:'0500000021',pw:pw('7'),rest:'nope'},admin)).s,400);
  const mk=async(id,rest)=>{assert.equal((await call('/staff',{name:'Rest '+rest,ident:id,pw:pw('7'),rest},admin)).s,200);const t=(await call('/login',{ident:id,pw:pw('7')})).token;assert.equal((await call('/password',{old:pw('7'),pw:pw('8')},t)).s,200);return t};
  const m=await mk('0500000021','maps'),r=await mk('0500000022','ruqaq');
  const token=(await call('/login',{ident:'0500000002',pw:pw('c')})).token,uid=(await st(token)).me.id;await call('/students/status',{id:uid,status:'active'},admin);
  const mb=(await st(m)).orders.length;assert.equal((await order({},token)).s,200);
  const s=await st(m),x=await st(r);assert.equal(s.me.rest,'maps');assert.equal(s.orders.length,mb+1);assert.ok(s.orders.every(o=>o.rest==='maps'));assert.ok(x.orders.every(o=>o.rest==='ruqaq'));
  assert.equal(s.users.length,0);assert.equal(s.ledger.length,0);assert.ok(s.notifs.some(n=>n.text.includes('MAPS')));assert.ok(!x.notifs.some(n=>n.text.includes('MAPS')));
  const id=s.orders.at(-1).id;assert.equal((await call('/orders/status',{ids:[id],to:'preparing'},r)).done,0);assert.equal((await call('/orders/status',{ids:[id],to:'preparing'},m)).done,1);
  for(const [p,b] of [['/refund',{id:uid,amount:5,ref:'resttopup1'}],['/students/nid',{id:uid}],['/students/status',{id:uid,status:'blocked'}],['/staff',{name:'Xxx',ident:'0500000023',pw:pw('7')}],['/reset',{id:uid,pw:pw('d')}]])assert.equal((await call(p,b,m)).s,403,p);
  await call('/profile',{allergies:[],favs:[],rest:'khathra'},m);assert.equal((await st(m)).me.rest,'maps');
  assert.ok((await st(admin)).notifs.some(n=>n.text.includes('MAPS')));
});
test('restaurant levels: worker sees today without money, owner sees no live orders',async()=>{
  const today=new Date(Date.now()+3*36e5).toISOString().slice(0,10),m=(await call('/login',{ident:'0500000021',pw:pw('8')})).token,id=(await st(m)).me.id,lv=(l,t=admin)=>call('/staff/level',{id,level:l},t);
  const ins=(o,d)=>env.raw.prepare("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,date,mode,pay,status,code,created_at,history) VALUES(?,?,?,'maps','[{\"id\":\"m44\",\"name\":\"x\",\"qty\":2,\"price\":9}]',1800,1800,?,'daily','wallet','pending',?,1,'[]')").run(o,o,sid,d,o);
  ins('LV-001',today);ins('LV-002','2099-01-01');ins('LV-003','2020-01-01');
  assert.equal((await st(m)).me.level,'lead');let ids=(await st(m)).orders.map(o=>o.id);assert.ok(ids.includes('LV-001')&&ids.includes('LV-002')&&!ids.includes('LV-003'));
  assert.equal((await lv('owner',m)).s,403);assert.equal((await lv('boss')).s,400);assert.equal((await call('/staff/level',{id:sid,level:'work'},admin)).s,404);
  assert.equal((await lv('work')).s,200);let s=await st(m);assert.equal(s.me.level,'work');assert.ok(s.orders.length&&s.orders.every(o=>o.date===today&&o.total===0&&o.subtotal===0&&o.items.every(i=>i.price===0)));assert.deepEqual(s.stats,[]);
  await call('/profile',{allergies:[],favs:[],level:'owner'},m);assert.equal((await st(m)).me.level,'work');
  assert.equal((await call('/orders/status',{ids:['LV-001'],to:'ready'},m)).done,0);assert.equal((await call('/orders/status',{ids:['LV-001'],to:'preparing'},m)).done,1);
  assert.ok((await st(env.raw&&(await call('/login',{ident:'0500000001',pw:pw('d')})).token||stu)).notifs.some(n=>/LV-001 قيد التحضير، ويجهز خلال 2–5/.test(n.text)));
  assert.equal((await lv('owner')).s,200);s=await st(m);assert.deepEqual([s.orders,s.stats],[[],[]]);assert.ok(s.notifs.every(n=>n.kind==='info'));
  assert.equal((await call('/orders/status',{ids:['LV-001'],to:'ready'},m)).s,403);assert.equal((await call('/orders/pick',{id:'LV-001',code:'LV-001'},m)).s,403);
  assert.equal((await lv('lead')).s,200);assert.equal((await call('/orders/status',{ids:['LV-001'],to:'ready'},m)).done,1);
  assert.equal((await call('/staff',{name:'Bad Level',ident:'0500000029',pw:pw('7'),rest:'maps',level:'x'},admin)).s,400);
  env.raw.exec("DELETE FROM orders WHERE id LIKE 'LV-%'");
});
test('daily stats match delivered orders and stay inside the restaurant',async()=>{
  const t=new Date(Date.now()+3*36e5).toISOString().slice(0,10),o=(await st(admin)).orders;const m=(await call('/login',{ident:'0500000021',pw:pw('8')})).token;
  env.raw.prepare("UPDATE orders SET date=?,status='delivered' WHERE id=?").run(t,o.find(x=>x.rest==='maps'&&x.status==='preparing').id);env.raw.prepare("UPDATE orders SET date=? WHERE id=?").run(t,o.find(x=>x.rest==='ruqaq'&&x.status==='pending').id);
  env.raw.exec("UPDATE meta SET v=v+1");const s=(await st(m)).stats.filter(x=>x.date===t);assert.deepEqual(s,[{date:t,rest:'maps',status:'delivered',pay:'wallet',n:1,t:18}]);
  assert.ok((await st(admin)).stats.some(x=>x.date===t&&x.rest==='ruqaq'));assert.equal((await st(stu)).stats?.length||0,0);
});
test('barcode pickup: right restaurant, right code, today only, once',async()=>{
  const today=new Date(Date.now()+3*36e5).toISOString().slice(0,10),login=async id=>(await call('/login',{ident:id,pw:pw('8')})).token,m=await login('0500000021'),r=await login('0500000022');
  assert.equal((await order()).s,200);const o=(await st(stu)).orders[0],go=(t,b={})=>call('/orders/pick',{id:o.id,code:o.code,...b},t);assert.equal(o.status,'pending');
  assert.equal((await go(stu)).s,403);assert.equal((await go(r)).s,404);assert.equal((await go(m,{code:'AAAAAA'})).s,404);assert.equal((await go(m)).s,409);
  env.raw.prepare('UPDATE orders SET date=? WHERE id=?').run(today,o.id);
  assert.deepEqual((await Promise.all([go(m),go(m)])).map(x=>x.s).sort(),[200,409]);assert.equal((await go(m)).s,409);
  const s=await st(stu),d=s.orders.find(x=>x.id===o.id);assert.equal(d.status,'delivered');assert.equal(d.history.at(-1).by,'Rest maps');assert.equal(s.notifs.filter(n=>n.text.includes(o.id)).length,1);
});
test('menu info is public without personal data',async()=>{const r=await call('/');assert.deepEqual(Object.keys(r).sort(),['email','ok','pop','ratings','s','service'])});

/* ---------- الدفع الإلكتروني ---------- */
const Z={paid:{},made:[],down:false,over:{}};
async function withZero(fn){const old=globalThis.fetch;env.ZERO_KEY='sk_live_test';
  globalThis.fetch=async(u,o={})=>{u=String(u);if(!u.startsWith('https://zero.com.sa/api/v1/'))return old(u,o);assert.equal(o.headers.Authorization,'Bearer sk_live_test');if(Z.down)return new Response('x',{status:500});
    if(u.endsWith('/paylinks/quick')){const b=JSON.parse(o.body);if(Z.noDisplay&&b.display)return Response.json({error:'x'},{status:400});const id='link0000'+(Z.made.length+1);Z.made.push({id,...b});return Response.json({status:'ok',data:{paylinkId:id,url:'https://00pays.com/paylink/'+id}},{status:201})}
    const id=u.split('/').at(-2),m=Z.made.find(x=>x.id===id);return Response.json({status:'ok',data:{paylinkId:id,paymentStatus:Z.paid[id]?'paid':'unpaid',amount:m.amount,currency:'SAR',...Z.over}})};
  try{await fn()}finally{globalThis.fetch=old;delete env.ZERO_KEY;Z.down=false;Z.noDisplay=false;Z.over={}}}
const again=()=>env.raw.exec('UPDATE payments SET checked_at=0');
const buy=(group,t=stu,o={})=>call('/pay',{group,items:{m44:2},mode:'daily',dates:[d1],total:18,...o},t);
test('fees: we send price + our 5% (no minimum), and show exactly what zero charges on its page',()=>{
  const {paySend,payGate,payTotal}=globalThis.EC_MENU;assert.equal(paySend(10),10.5);assert.equal(payTotal(10),12.13);assert.equal(paySend(8),8.4);assert.equal(payTotal(2),3.35);
  for(const [sent,page] of [[3.7,5.02],[62.4,66.42],[22.1,24.27]])assert.equal(Math.round((sent+payGate(sent))*100)/100,page); // أرقام من صفحة زيرو نفسها
  for(let h=100;h<=300000;h+=7){assert.equal(Math.round(paySend(h/100)*100)-h,Math.round(h*.05))}
});
test('online payment is closed without a live key',async()=>{
  assert.equal((await buy(gid())).s,503);assert.equal((await st(stu)).online,false);
  env.ZERO_KEY='sk_test_x';assert.equal((await buy(gid())).s,503);delete env.ZERO_KEY;
});
test('paid once: order placed, wallet unchanged, repeats ignored',()=>withZero(async()=>{
  const g=gid(),w=(await st(stu)).me.wallet,n=(await st(stu)).orders.length,a=await buy(g);assert.equal(a.s,200,a.error);assert.equal(a.charge,20.92);assert.equal(Z.made.at(-1).amount,18.9);
  assert.ok(!JSON.stringify(Z.made).includes('Student'));assert.equal((await buy(g)).url,a.url);assert.equal(Z.made.length,1);
  assert.equal((await call('/pay/check',{group:g},stu)).state,'open');assert.equal((await st(stu)).orders.length,n);
  assert.equal((await call('/pay/check',{group:g},(await call('/login',{ident:'0500000002',pw:pw('c')})).token)).s,404);
  Z.paid[Z.made[0].id]=1;assert.equal((await call('/pay/check',{group:g},stu)).state,'open');again();
  const r=await Promise.all([1,2,3].map(()=>{again();return call('/pay/check',{group:g},stu)}));assert.ok(r.some(x=>x.state==='ordered'));
  await worker.scheduled({},env);assert.equal((await call('/pay/check',{group:g},stu)).state,'ordered');
  const s=await st(stu);assert.equal(s.me.wallet,w);assert.equal(s.orders.length,n+1);assert.equal(env.raw.prepare("SELECT COUNT(*) n FROM ledger WHERE ref=?").get('zero:'+g).n,1);
}));
test('zero page shows the restaurant, day and basket, and its lines add up to what we send',()=>withZero(async()=>{
  assert.equal((await buy(gid(),stu,{items:{m44:2,'m01|L':1},total:28})).s,200);const m=Z.made.at(-1),D=m.display,site=env.SITE_ORIGIN.split(',')[0];
  assert.equal(D.header.title,'MAPS');assert.equal(D.header.image,site+'/assets/logo-maps.jpg');assert.equal(D.header.badge_value,'08:30');
  assert.match(D.header.subtitle,new RegExp('^\\S+ '+Number(d1.slice(8))+' \\S+ · أكاديمية طويق$'));
  assert.deepEqual(D.items.map(x=>[x.quantity,x.price]),[[2,9],[1,10]]);assert.ok(D.items.every(x=>x.image.startsWith(site+'/assets/food/')));
  const h=x=>Math.round(x*100);assert.equal(D.summary.reduce((s,x)=>s+h(x.amount),0),h(m.amount));assert.equal(D.items.reduce((s,x)=>s+h(x.price)*x.quantity,0),h(D.summary[0].amount));
  assert.equal(m.customer,undefined);
  await buy(gid(),stu,{items:{m44:1,q02:1},total:18});const T=Z.made.at(-1).display;assert.equal(T.header.title,'End Cook');assert.deepEqual(T.items.map(x=>x.note).sort(),['MAPS','شاي ورقاق']);
}));
test('payment still works if zero refuses the display details',()=>withZero(async()=>{
  Z.noDisplay=true;const r=await buy(gid());assert.equal(r.s,200,r.error);assert.equal(Z.made.at(-1).display,undefined);assert.equal(Z.made.at(-1).amount,18.9);
}));
test('wrong amount, price change, and provider outage never place an order',()=>withZero(async()=>{
  assert.equal((await buy(gid(),stu,{total:1})).s,409);
  const n=(await st(stu)).orders.length,g=gid();await buy(g);Z.paid[Z.made.at(-1).id]=1;
  for(const o of [{amount:1},{currency:'USD'},{paylinkId:'else'}]){Z.over=o;again();assert.equal((await call('/pay/check',{group:g},stu)).state,'open')}
  Z.over={amount:20.97};again();assert.equal((await call('/pay/check',{group:g},stu)).state,'open');
  Z.over={};Z.down=true;again();assert.equal((await call('/pay/check',{group:g},stu)).s,502);assert.equal((await buy(gid())).s,502);
  assert.equal((await st(stu)).orders.length,n);Z.down=false;
  // الصفحة مقفلة: المراجعة الدورية تكمل الطلب
  again();await worker.scheduled({},env);assert.equal((await st(stu)).orders.length,n+1);
}));
test('zero may report the amount with its own fee on top',()=>withZero(async()=>{
  const g=gid();const a=await buy(g);Z.paid[Z.made.at(-1).id]=1;Z.over={amount:a.charge};again();assert.equal((await call('/pay/check',{group:g},stu)).state,'ordered');assert.equal((await st(stu)).pays[g].fee,2.92);
}));
test('a link opened at an old price still becomes an order when paid',()=>withZero(async()=>{
  const g=gid(),n=(await st(stu)).orders.length;await buy(g);const m=Z.made.at(-1);Z.paid[m.id]=1;m.amount=16;
  env.raw.prepare("UPDATE payments SET base=1350,charge=1600,body=json_set(body,'$.total',13.5,'$.promo','EC10') WHERE id=?").run(g);again();
  assert.equal((await call('/pay/check',{group:g},stu)).state,'ordered');const s=await st(stu);assert.equal(s.orders.length,n+1);assert.equal(s.orders[0].total,13.5);
}));
test('paid after closing time: money is owed back once',()=>withZero(async()=>{
  const g=gid(),w=(await st(stu)).me.wallet,n=(await st(stu)).orders.length;await buy(g);Z.paid[Z.made.at(-1).id]=1;
  env.raw.prepare("UPDATE payments SET body=json_set(body,'$.dates',json('[\"2020-01-01\"]')) WHERE id=?").run(g);again();
  assert.equal((await call('/pay/check',{group:g},stu)).state,'wallet');await worker.scheduled({},env);
  const s=await st(stu);assert.equal(s.me.wallet,w+18);assert.equal(s.orders.length,n);assert.equal(s.notifs.filter(x=>x.text.includes('بعد إغلاق')).length,1);assert.ok((await st(admin)).notifs.some(x=>/للإرجاع.*18\.00/.test(x.text)));
  env.raw.prepare('SELECT u.wallet w,(SELECT COALESCE(SUM(amount),0) FROM ledger WHERE user_id=u.id) l FROM users u').all().forEach(x=>assert.equal(x.w,x.l));
}));
test('only our own sites may call the server',async()=>{
  const e={...env,SITE_ORIGIN:'https://endcook.com,https://x.github.io'},o=async h=>(await worker.fetch(new Request('http://x/',{headers:h?{Origin:h}:{}}),e)).headers.get('Access-Control-Allow-Origin');
  assert.equal(await o('https://endcook.com'),'https://endcook.com');assert.equal(await o('https://x.github.io'),'https://x.github.io');assert.equal(await o('https://evil.com'),'https://endcook.com');assert.equal(await o(),'https://endcook.com');
});
test('codes go out from our own domain when the mail service is on',async()=>{
  const sent=[],e={...makeEnv(),GMAIL_PASS:'x',MAIL_FROM:'old@gmail.com',CODE_FROM:'login@endcook.com',EMAIL:{send:async m=>{sent.push(m);return {messageId:'m1'}}}};
  const go=()=>worker.fetch(new Request('http://x/code',{method:'POST',body:JSON.stringify({ident:'new@student.sa'})}),e);
  assert.equal((await go()).status,200);assert.equal(sent.length,1);assert.equal(sent[0].from.email,'login@endcook.com');assert.equal(sent[0].to,'new@student.sa');assert.match(sent[0].subject,/^\d{6} /);
  e.raw.exec('DELETE FROM throttle');e.EMAIL.send=async()=>{throw Object.assign(new Error('x'),{code:'E_DAILY_LIMIT_EXCEEDED'})};assert.equal((await go()).status,502);
});
test('gmail is the fallback when the domain mail is refused',async()=>{
  let used=0;const e={...makeEnv(),GMAIL_PASS:'x',MAIL_FROM:'old@gmail.com',CODE_FROM:'login@endcook.com',SMTP_CONNECT:()=>{used++;throw new Error('no net')},EMAIL:{send:async()=>{throw Object.assign(new Error('x'),{code:'E_RECIPIENT_PLAN_RESTRICTED'})}}};
  const r=await worker.fetch(new Request('http://x/code',{method:'POST',body:JSON.stringify({ident:'new@student.sa'})}),e);assert.equal(r.status,502);assert.equal(used,1);
});
const hook=async(b,sec='hook-secret',e=env)=>{const {createHmac}=await import('node:crypto'),raw=JSON.stringify(b);const r=await worker.fetch(new Request('http://x/zero/hook',{method:'POST',headers:sec?{'X-Zero-Signature':'sha256='+createHmac('sha256',sec).update(raw).digest('hex')}:{},body:raw}),e);return r.status};
test('zero webhook: signed, verified with zero, and only once',()=>withZero(async()=>{
  const g=gid(),n=(await st(stu)).orders.length;await buy(g);const m=Z.made.at(-1),ev={event:'order.paid',data:{paylinkId:m.id,amount:m.amount}};
  assert.equal(m.redirect_url,env.SITE_ORIGIN.split(',')[0]+'/app.html');
  assert.equal(await hook(ev),404);env.ZERO_HOOK='hook-secret';
  assert.equal(await hook(ev,''),401);assert.equal(await hook(ev,'wrong'),401);
  assert.equal(await hook(ev),503);assert.equal((await st(stu)).orders.length,n); // موقّع لكن زيرو تقول ما اندفع
  Z.paid[m.id]=1;assert.deepEqual(await Promise.all([hook(ev),hook(ev)]),[200,200]);assert.equal(await hook(ev),200);
  assert.equal((await st(stu)).orders.length,n+1);assert.equal(env.raw.prepare('SELECT COUNT(*) n FROM ledger WHERE ref=?').get('zero:'+g).n,1);
  assert.equal(await hook({event:'order.paid',data:{paylinkId:'someone-else'}}),200);assert.equal(await hook({event:'order.cancelled',data:{}}),200);delete env.ZERO_HOOK;
}));
/* ---------- سلة من أكثر من مطعم ---------- */
const mix={items:{q02:2,m44:1,'q02|TW':1},mode:'weekly'}; // رقاق 9×2+15=33، و MAPS 9
test('one cart, two restaurants: each gets its own orders and exact share',()=>withZero(async()=>{
  const dates=days(1),total=42,id=gid();
  const w=(await call('/register',{name:'Student M',ident:'0500000077',nid:'1000000214',pw:pw('d')}));assert.equal(w.s,200,w.error);
  env.raw.prepare("UPDATE users SET status='active' WHERE ident='0500000077'").run();const t=w.token,buyIt=()=>{again();return call('/pay/check',{group:id},t)};
  assert.equal((await call('/pay',{group:gid(),...mix,dates,total:total-1},t)).s,409);
  assert.equal((await call('/pay',{group:id,...mix,dates,total},t)).s,200);Z.paid[Z.made.at(-1).id]=1;
  const r=await Promise.all([buyIt(),buyIt()]);r.forEach(x=>assert.equal(x.s,200,x.error));assert.equal((await buyIt()).s,200);
  const o=(await st(t)).orders;assert.equal(o.length,2);assert.equal(new Set(o.map(x=>x.code)).size,2);assert.deepEqual([...new Set(o.map(x=>x.groupId))],[id]);
  const sum=k=>Math.round(o.filter(x=>x.rest===k).reduce((a,x)=>a+x.total,0)*100)/100;
  assert.equal(Math.round((sum('ruqaq')+sum('maps'))*100)/100,total);assert.equal(sum('maps'),9);assert.equal(sum('ruqaq'),33);
  o.forEach(x=>assert.ok(x.items.every(i=>(i.id[0]==='q')===(x.rest==='ruqaq'))));
  const m=(await call('/login',{ident:'0500000021',pw:pw('8')})).token,seen=(await st(m)).orders.filter(x=>x.groupId===id);assert.equal(seen.length,1);assert.ok(seen.every(x=>x.rest==='maps'));
}));
test('one payment covers several restaurants, and a cancelled part refunds only itself',()=>withZero(async()=>{
  const t=(await call('/login',{ident:'0500000077',pw:pw('d')})).token,g=gid(),b={group:g,items:{q02:2,m44:1},mode:'daily',dates:[d1],total:27};
  const a=await call('/pay',b,t);assert.equal(a.s,200,a.error);Z.paid[Z.made.at(-1).id]=1;again();
  assert.equal((await call('/pay/check',{group:g},t)).state,'ordered');await worker.scheduled({},env);
  let s=await st(t);const o=s.orders.filter(x=>x.groupId===g);assert.deepEqual(o.map(x=>x.total).sort((x,y)=>x-y),[9,18]);assert.equal(s.me.wallet,0);
  assert.equal(s.pays[g].fee,Math.round((a.charge-27)*100)/100);
  await call('/orders/cancel',{id:o.find(x=>x.rest==='maps').id},t);assert.equal((await st(t)).me.wallet,9);
}));
test('a day from every restaurant stays inside the free database limit',()=>withZero(async()=>{
  env.raw.exec('DELETE FROM throttle');const t=(await call('/login',{ident:'0500000077',pw:pw('d')})).token,dates=days(1),g=gid();let n=0;const E=globalThis.EC_MENU,items=Object.fromEntries(Object.keys(E.REST).map(k=>[E.MENU.find(m=>m.cat===k).id,1]));
  const r2=x=>Math.round((x+Number.EPSILON)*100)/100,gross=r2(Object.keys(items).reduce((a,i)=>a+E.PRICES[i],0)*dates.length),total=gross;
  const a=await call('/pay',{group:g,items,mode:'monthly',dates,total},t);assert.equal(a.s,200,a.error);Z.paid[Z.made.at(-1).id]=1;again();
  const real=env.DB.batch,e={...env,DB:{...env.DB,batch:l=>{n+=l.length;return real(l)}}};
  const r=await worker.fetch(new Request('http://x/pay/check',{method:'POST',headers:{Authorization:'Bearer '+t},body:JSON.stringify({group:g})}),e),j=await r.json();
  assert.equal(j.state,'ordered',j.error);assert.ok(n<=20,'statements '+n);assert.equal((await st(t)).orders.filter(x=>x.groupId===g).length,Object.keys(E.REST).length);
}));
test('mailjet sends from the domain, and falls back when it refuses',async()=>{
  const old=globalThis.fetch,sent=[];let ok=true;globalThis.fetch=async(u,o)=>{assert.equal(String(u),'https://api.mailjet.com/v3.1/send');sent.push([o.headers.Authorization,JSON.parse(o.body).Messages[0]]);return Response.json(ok?{Messages:[{Status:'success'}]}:{Messages:[{Status:'error',Errors:[{ErrorCode:'x'}]}]},{status:ok?200:401})};
  let g=0;const go=(e,id)=>worker.fetch(new Request('http://x/code',{method:'POST',body:JSON.stringify({ident:id})}),{...makeEnv(),MAILJET_KEY:'k:s',CODE_FROM:'login@endcook.com',...e}).then(r=>r.status);
  try{
    assert.equal(await go({EMAIL:{send:async()=>{throw new Error('plan')}}},'a@s.sa'),200);assert.equal(sent[0][0],'Basic '+btoa('k:s'));assert.equal(sent[0][1].From.Email,'login@endcook.com');
    ok=false;assert.equal(await go({},'b@s.sa'),502);assert.equal(await go({GMAIL_PASS:'x',MAIL_FROM:'o@gmail.com',SMTP_CONNECT:()=>{g++;throw new Error('no')}},'c@s.sa'),502);assert.equal(g,1);
  }finally{globalThis.fetch=old}
});
test('a new student orders right after registering, a blocked one is out',async()=>{
  const r=await call('/register',{name:'Student New',ident:'0500000451',nid:'1000000016',pw:pw('7')});
  assert.ok(r.token,r.error);const id=(await st(r.token)).me.id;
  const o=await order({},r.token);assert.equal(o.error,undefined);
  await call('/students/status',{id,status:'blocked'},admin);
  assert.equal((await order({},r.token)).s,401);
});
test('restaurant accounts do not block the first admin, but an admin does',async()=>{
  const e=makeEnv(),go=(n,i)=>worker.fetch(new Request('http://x/setup',{method:'POST',body:JSON.stringify({code:'local-setup',name:n,ident:i,pw:pw('a')})}),e).then(r=>r.status);
  e.raw.prepare("INSERT INTO users(id,role,name,ident,no,salt,pw,status,prefs,created_at) VALUES('r1','staff','MAPS','box+maps@x.com','STF-1','s','','active','{\"rest\":\"maps\"}',1)").run();
  assert.equal(await go('Admin One','0500000009'),200);assert.equal(await go('Admin Two','0500000008'),409);
});
test('restaurant payouts: by payment time, locked daily at 1:30 pm, paid in full once',async()=>{
  const real=Date.now,at=(d,h)=>Date.parse(`2031-03-0${d}T${h}:00+03:00`),clock=(d,h)=>Date.now=()=>at(d,h);
  const ins=(id,g,total,t,gone)=>env.raw.prepare("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,date,mode,pay,status,code,created_at,history) VALUES(?,?,?,'khathra','[]',?,?,?,'daily','wallet',?,?,?,?)").run(id,g,sid,total,total,'2031-04-0'+id.slice(-1),gone?'cancelled':'pending',id,t,JSON.stringify([{s:'pending',at:t},...(gone?[{s:'cancelled',at:gone}]:[])]));
  const cancel=(id,t)=>env.raw.prepare("UPDATE orders SET status='cancelled',history=json_insert(history,'$[#]',json_object('s','cancelled','at',?)) WHERE id=?").run(t,id);
  const get=(p='')=>call('/payouts'+p,null,admin),of=async()=>{const {due,next,last,done,paid}=(await get()).rests.khathra;return [due,next,last,done,paid]},pay=(amount,d,ref,t=admin)=>call('/payouts',{rest:'khathra',amount,cut:at(d,'13:30'),ref},t),inv=async p=>(await get('/orders?'+p)).list.map(x=>[x.id,x.total]);
  env.raw.exec("DELETE FROM payouts");env.raw.exec("DELETE FROM orders WHERE rest='khathra'");env.raw.exec('UPDATE sessions SET expires_at=9000000000000000');
  try{
    ins('PO-1','pg1',1000,at(3,'09:00'));ins('PO-2','pg2',2050,at(3,'13:29'));ins('PO-3','pg3',500,at(3,'13:30'));ins('PO-4','pg4',700,at(3,'10:00'),at(3,'11:00'));
    clock(3,'13:29');assert.deepEqual((await of()).slice(0,2),[0,35.5]);assert.equal((await pay(30.5,3,'payout0001')).s,400);
    clock(3,'13:31');assert.deepEqual(await of(),[30.5,5,at(3,'13:29'),false,0]);assert.deepEqual(await inv('rest=khathra'),[['PO-2',20.5],['PO-1',10]]);assert.deepEqual(await inv('rest=khathra&next=1'),[['PO-3',5]]);
    assert.equal((await pay(20,3,'payout0001')).s,409);for(const a of [0,-5,'x'])assert.equal((await pay(a,3,'payout0001')).s,400);
    assert.equal((await call('/payouts',{rest:'khathra',amount:30.5,cut:at(3,'12:00'),ref:'payout0001'},admin)).s,400);
    // انلغى بعد القفل: المبلغ المقفول ثابت، والخصم من الحساب الجاي
    cancel('PO-1',at(3,'14:00'));clock(3,'15:00');assert.deepEqual((await of()).slice(0,2),[30.5,-5]);
    const two=await Promise.all(['payout0002','payout0003'].map(r=>pay(30.5,3,r)));assert.deepEqual(two.map(x=>x.s).sort(),[200,409]);const id=two[0].s===200?'payout0002':'payout0003';
    assert.equal((await pay(30.5,3,id)).s,200);assert.deepEqual(await of(),[0,-5,0,true,30.5]);
    ins('PO-5','pg5',900,at(4,'08:00'));ins('PO-6','pg5',900,at(4,'08:00')); // دفعة وحدة ليومين
    clock(4,'13:30');assert.deepEqual((await of()).slice(0,2),[13,0]);
    const l=(await get('/orders?rest=khathra')).list;assert.deepEqual(l.map(x=>[x.id,x.total,x.days,x.at]),[['PO-5',18,2,at(4,'08:00')],['PO-1',-10,1,at(3,'14:00')],['PO-3',5,1,at(3,'13:30')]]);
    // ضغط الزر بعد ما قفل حساب جديد: يتسجل على الحساب اللي شافه
    ins('PO-7','pg7',400,at(4,'20:00'));clock(5,'13:31');assert.deepEqual((await of()).slice(0,2),[17,0]);assert.equal((await pay(13,4,'payout0004')).s,200);assert.deepEqual((await of()).slice(0,2),[4,0]);
    assert.deepEqual(await inv('id='+id),[['PO-2',20.5],['PO-1',10]]);assert.equal((await inv('id=payout0004')).length,3);
    assert.equal((await call('/payouts/undo',{id},admin)).s,409);assert.equal((await call('/payouts/undo',{id:'payout0004'},admin)).s,200);assert.deepEqual((await of()).slice(0,2),[17,0]);
    const r=(await call('/login',{ident:'0500000021',pw:pw('8')})).token;assert.ok(r);
    for(const t of [stu,r]){for(const p of ['/payouts','/payouts/orders?rest=khathra'])assert.notEqual((await call(p,null,t)).s,200);assert.notEqual((await pay(17,5,'payout0009',t)).s,200);assert.notEqual((await call('/payouts/undo',{id},t)).s,200)}
  }finally{Date.now=real}
  env.raw.exec("DELETE FROM orders WHERE id LIKE 'PO-%'");env.raw.exec("DELETE FROM payouts");
});
test('cancelling closes at the restaurant time on the pickup day, and refunds nothing after it',async()=>{
  const real=Date.now,date=new Date(real()+3*36e5).toISOString().slice(0,10),at=(h,m)=>Date.parse(`${date}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00+03:00`);
  const ins=(id,d,rest='khathra')=>env.raw.prepare("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,date,mode,pay,status,code,created_at,history) VALUES(?,?,?,?,'[]',500,500,?,'daily','wallet','pending',?,0,'[]')").run(id,id,sid,rest,d,id);
  env.raw.prepare('UPDATE sessions SET expires_at=? WHERE user_id=?').run(real()+9*D,sid);
  const t=(await call('/login',{ident:'0500000001',pw:pw('d')})).token||stu,go=id=>call('/orders/cancel',{id},t),w=()=>env.raw.prepare('SELECT wallet w FROM users WHERE id=?').get(sid).w,w0=w();
  ins('CX-001',date);ins('CX-002',date);ins('CX-003','2020-01-05');ins('CX-004',date,'maps');
  try{
    Date.now=()=>at(7,0);assert.match((await go('CX-001')).error,/7:00/);Date.now=()=>at(8,0);assert.match((await go('CX-004')).error,/8:00/);Date.now=()=>at(12,0);assert.match((await go('CX-001')).error,/انتهى وقت الإلغاء/);assert.equal((await go('CX-003')).s,409);assert.equal(w(),w0);
    Date.now=()=>at(6,59);assert.equal((await go('CX-002')).s,200);assert.equal(w(),w0+500);Date.now=()=>at(7,59);assert.equal((await go('CX-004')).s,200);assert.equal(w(),w0+1000);
  }finally{Date.now=real}
  assert.equal(env.raw.prepare("SELECT COUNT(*) n FROM orders WHERE id IN('CX-001','CX-003') AND status='pending'").get().n,2);
});
test('report: any period by order time or pickup day, each restaurant sees only its own',async()=>{
  env.raw.exec('UPDATE sessions SET expires_at=9000000000000000');
  const at=(d,h)=>Date.parse(`2024-05-0${d}T${h}+03:00`),ins=(id,rest,total,date,t,s='delivered')=>env.raw.prepare("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,date,mode,pay,status,code,created_at,history) VALUES(?,?,?,?,?,?,?,?,'daily','wallet',?,?,?,'[]')").run(id,id,sid,rest,'[{"id":"m44","name":"x","qty":2}]',total,total,date,s,id,t);
  ins('RP-1','maps',900,'2024-05-06',at(5,'00:30:00'));ins('RP-2','maps',1100,'2024-05-06',at(5,'14:00:59'),'pending');ins('RP-3','khathra',500,'2024-05-07',at(5,'14:01:00'));ins('RP-4','maps',700,'2024-05-07',at(6,'09:00:00'),'cancelled');
  const go=(p,t=admin)=>call('/report?'+p,null,t),made=(a,b,x='')=>`by=made&from=${a}&to=${b}${x}`,ids=r=>r.list.map(o=>o.id).sort();
  const r=await go(made(at(5,'00:00:00'),at(5,'14:00:59')+999));assert.equal(r.s,200,r.error);assert.deepEqual(ids(r),['RP-1','RP-2']);
  assert.deepEqual(r.sums.map(x=>[x.d,x.s,x.n,x.t]).sort((a,b)=>a[3]-b[3]),[['2024-05-05','delivered',1,9],['2024-05-05','pending',1,11]]);assert.deepEqual(r.top.map(x=>[x.id,x.q]),[['m44',4]]);
  assert.deepEqual(ids(await go(made(at(5,'14:00:00'),at(5,'15:00:00')))),['RP-2','RP-3']);
  assert.deepEqual(ids(await go('by=pickup&from=2024-05-06&to=2024-05-07')),['RP-1','RP-2','RP-3']);assert.deepEqual(ids(await go('by=pickup&from=2024-05-07&to=2024-05-07&rest=maps')),[]);
  const m=(await call('/login',{ident:'0500000021',pw:pw('8')})).token,P='by=pickup&from=2024-05-06&to=2024-05-07&rest=khathra';assert.ok(m);assert.equal((await go(P,m)).s,403);
  const id=(await st(m)).me.id,lv=l=>call('/staff/level',{id,level:l},admin);await lv('owner');const own=await go(P,m);assert.deepEqual(ids(own),['RP-1']);assert.ok(own.sums.every(x=>x.s==='delivered')); // الأونر: المقفولة ومن مطعمه فقط
  await lv('work');assert.equal((await go(P,m)).s,403);await lv('lead');
  for(const p of ['','by=made&from=1&to=2','by=pickup&from=2024-05-07&to=2024-05-06','by=pickup&from=x&to=2024-05-06','by=pickup&from=2024-05-06&to=2024-05-07&rest=constructor'])assert.equal((await go(p)).s,400,p);
  assert.notEqual((await go('by=pickup&from=2024-05-06&to=2024-05-07',stu)).s,200);
  env.raw.exec("DELETE FROM orders WHERE id LIKE 'RP-%'");
});
test('accounts: every payment splits exactly into restaurants, ours, zero and refunds',async()=>{
  env.raw.exec('UPDATE sessions SET expires_at=9000000000000000');const E=globalThis.EC_MENU,T=Date.parse('2023-05-07T10:00:00+03:00'),h=x=>Math.round(x*100);
  const pay=(id,base,at,state='ordered')=>env.raw.prepare("INSERT INTO payments(id,user_id,link,url,body,base,charge,state,created_at,paid_at) VALUES(?,?,?,'u','{}',?,?,?,?,?)").run(id,sid,id,base,h(E.paySend(base/100)),state,at,state==='open'?null:at);
  const ins=(id,g,rest,total,s='delivered')=>env.raw.prepare("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,date,mode,pay,status,code,created_at,history) VALUES(?,?,?,?,'[]',?,?,?,'daily','wallet',?,?,?,'[]')").run(id,g,sid,rest,total,total,'2023-05-1'+id.slice(-1),s,id,T);
  pay('accpay0001',10000,T);ins('AC-1','accpay0001','maps',10000);
  pay('accpay0002',2700,T+1000);ins('AC-2','accpay0002','maps',900);ins('AC-3','accpay0002.ruqaq','ruqaq',1800,'cancelled');
  pay('accpay0003',900,T+2000,'wallet');pay('accpay0004',900,T,'open');pay('accpay0005',900,T+36e5);
  const go=(a,b,t=admin)=>call(`/accounts?from=${a}&to=${b}`,null,t),r=await go(T,T+2000);assert.equal(r.s,200,r.error);
  const one=await go(T,T);assert.deepEqual([one.n,one.paid,one.food,one.mine,one.zero,one.back],[1,110.98,100,5,5.98,0]);
  assert.deepEqual([r.n,r.food,r.back,r.mine],[3,109,27,6.8]);assert.deepEqual(r.rests,{maps:{n:2,t:109}});
  for(const x of [r,one])assert.equal(h(x.paid),h(x.food)+h(x.mine)+h(x.zero)+h(x.back));
  // الفواتير: عدد ومبلغ كل مطعم، ثم قائمة المطعم، وكل فاتورة تتقسم بالضبط
  const inv=(p='',t=admin,b=T+2000)=>call(`/invoices?from=${T}&to=${b}${p}`,null,t);
  assert.deepEqual((await inv()).rests,{maps:{n:2,gone:0,t:109},ruqaq:{n:0,gone:1,t:0}});
  const mp=(await inv('&rest=maps')).list,rq=(await inv('&rest=ruqaq')).list;assert.deepEqual(mp.map(x=>[x.id,x.total,x.other,x.mine]),[['AC-2',9,18,1.35],['AC-1',100,0,5]]);assert.deepEqual(rq.map(x=>[x.id,x.total,x.gone,x.days[0].s]),[['AC-3',0,18,'cancelled']]);
  for(const x of [...mp,...rq]){assert.equal(h(x.paid),h(x.gross)+h(x.other)+h(x.mine)+h(x.zero));assert.ok(x.name&&x.no)}
  assert.equal((await inv('&rest=constructor')).s,400);for(const t of [stu,(await call('/login',{ident:'0500000021',pw:pw('8')})).token])assert.notEqual((await inv('',t)).s,200);
  const m=(await call('/login',{ident:'0500000021',pw:pw('8')})).token;assert.ok(m);for(const t of [stu,m])assert.notEqual((await go(T,T+2000,t)).s,200);
  assert.equal((await go(T+1,T)).s,400);assert.equal((await go('x',T)).s,400);
  env.raw.exec("DELETE FROM orders WHERE id LIKE 'AC-%'");env.raw.exec("DELETE FROM payments WHERE id LIKE 'accpay%'");
});
test('chat: student and restaurant only, replies only, one alert until read, admin reads',async()=>{
  env.raw.exec('UPDATE sessions SET expires_at=9000000000000000');const E=async id=>(await call('/login',{ident:id,pw:pw('8')})).token,m=await E('0500000021'),r=await E('0500000022');
  const send=(k,b)=>call('/chat',{ref:gid(),...b},k),chat=async k=>(await st(k)).msgs.map(x=>[x.byRest,x.text]),bell=async k=>(await st(k)).notifs.filter(n=>n.kind==='chat').length;
  const t=other,uid=(await st(t)).me.id,b0=await bell(m);
  assert.equal((await send(m,{user:uid,text:'hi'})).s,404); // المطعم ما يبدأ المحادثة
  for(const b of [{rest:'nope',text:'x'},{rest:'maps',text:'  '},{rest:'maps',text:'x'.repeat(501)},{rest:'maps',text:'x',ref:'!'}])assert.equal((await send(t,b)).s,400);
  assert.equal((await send(t,{rest:'maps',text:'<b>one</b>',ref:'chatref0001'})).s,200);await send(t,{rest:'maps',text:'<b>one</b>',ref:'chatref0001'});await send(t,{rest:'maps',text:'two'});
  assert.deepEqual(await chat(m),[[false,'<b>one</b>'],[false,'two']]);assert.deepEqual(await chat(r),[]);assert.deepEqual(await chat(stu),[]);assert.equal((await chat(admin)).length,2);
  assert.equal(await bell(m),b0+1);assert.equal(await bell(admin),0);
  assert.equal((await send(admin,{user:uid,text:'x'})).s,403);assert.equal((await send(r,{user:uid,text:'x'})).s,404);
  assert.equal((await send(m,{user:uid,text:'three',rest:'ruqaq'})).s,200);assert.deepEqual((await chat(t)).at(-1),[true,'three']);assert.equal(await bell(t),1);
  await call('/chat/read',{user:uid},m);assert.deepEqual((await st(m)).msgs.map(x=>x.read),[true,true,false]);await call('/chat/read',{rest:'maps'},t);assert.ok((await st(t)).msgs.every(x=>x.read));
  await send(t,{rest:'maps',text:'four'});assert.equal(await bell(m),b0+2);
  const id=(await st(m)).me.id;await call('/staff/level',{id,level:'owner'},admin);assert.deepEqual(await chat(m),[]);assert.equal((await send(m,{user:uid,text:'x'})).s,403);
  await call('/staff/level',{id,level:'work'},admin);assert.equal((await chat(m)).length,4);assert.equal((await send(m,{user:uid,text:'ok'})).s,200);await call('/staff/level',{id,level:'lead'},admin);
  assert.equal((await call('/tickets',{ref:'chatcomp01',kind:'complaint',rest:'maps',text:'late'},t)).s,200);assert.equal((await call('/tickets',{ref:'chatcomp02',kind:'complaint',rest:'zz',text:'late'},t)).s,400);
  assert.equal((await st(admin)).tickets.find(x=>x.id==='chatcomp01').rest,'maps');
  let last;for(let i=0;i<20;i++)last=(await send(t,{rest:'maps',text:'n'+i})).s;assert.equal(last,429);
  env.raw.exec("DELETE FROM msgs;DELETE FROM tickets WHERE id LIKE 'chatcomp%'");
});
test('tickets: complaints and refund requests reach the admin only, and a refund moves money once',async()=>{
  env.raw.exec("UPDATE sessions SET expires_at=9000000000000000;DELETE FROM throttle");
  const t=(await call('/login',{ident:'0500000001',pw:pw('d')})).token||stu,m=(await call('/login',{ident:'0500000021',pw:pw('8')})).token,now=Date.now();
  const ins=(id,uid,total,s='delivered',date='2024-01-07')=>env.raw.prepare("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,date,mode,pay,status,code,created_at,history) VALUES(?,?,?,'maps','[]',?,?,?,'daily','wallet',?,?,?,'[]')").run(id,id,uid,total,total,date,s,id,now);
  const oid=env.raw.prepare("SELECT id FROM users WHERE role='student' AND id<>? LIMIT 1").get(sid).id;ins('TK-001',sid,1500);ins('TK-002',sid,700);ins('TK-003',oid,900);ins('TK-004',sid,900,'cancelled');ins('TK-005',sid,900,'pending','2099-01-04');
  const send=(ref,kind,order,text='ما استلمت طلبي',k=t)=>call('/tickets',{ref,kind,order,text},k),w=()=>env.raw.prepare('SELECT wallet w FROM users WHERE id=?').get(sid).w,w0=w();
  assert.equal((await send('ticket0001','refund','TK-001')).s,200);assert.equal((await send('ticket0001','refund','TK-001')).s,200);assert.equal((await send('ticket0002','refund','TK-001')).s,409);
  for(const [o,s] of [['TK-003',404],['TK-004',409],['TK-005',409],['',400]])assert.equal((await send('ticket0003','refund',o)).s,s,o);assert.equal((await send('ticket0003','complaint','','x')).s,400);
  assert.equal((await send('ticket0004','complaint','','الأكل بارد')).s,200);assert.equal((await send('ticket0005','refund','TK-002')).s,200);
  assert.equal((await st(admin)).tickets.filter(x=>x.status==='open').length,3);assert.equal((await st(m)).tickets.length,0);assert.equal((await st(t)).tickets.length,3);assert.equal((await st(other)).tickets.length,0);
  const close=(id,to,reply,k=admin)=>call('/tickets/close',{id,to,reply},k);for(const k of [t,m])assert.notEqual((await close('ticket0001','accepted','',k)).s,200);assert.equal(w(),w0);
  assert.equal((await close('ticket0004','accepted')).s,400);assert.equal((await close('ticket0004','done','')).s,400);assert.equal((await close('ticket0004','done','نعتذر منك')).s,200);
  assert.equal((await close('ticket0005','rejected','استلمت طلبك')).s,200);assert.equal(w(),w0);
  const two=await Promise.all([close('ticket0001','accepted'),close('ticket0001','accepted')]);assert.deepEqual(two.map(x=>x.s).sort(),[200,409]);assert.equal(w(),w0+1500);
  assert.equal(env.raw.prepare("SELECT status s FROM orders WHERE id='TK-001'").get().s,'cancelled');assert.equal(env.raw.prepare("SELECT status s FROM orders WHERE id='TK-002'").get().s,'delivered');
  assert.equal((await st(t)).tickets.find(x=>x.id==='ticket0004').reply,'نعتذر منك');
});
test('one order is one day: every day has its own payment, order and invoice',()=>withZero(async()=>{
  env.raw.exec("UPDATE sessions SET expires_at=9000000000000000;DELETE FROM throttle");
  const dates=days(3),n=(await st(stu)).orders.length,made=Z.made.length,g=[gid(),gid()];
  assert.equal((await buy(gid(),stu,{mode:'weekly',dates,total:54})).s,409);assert.equal((await buy(gid(),stu,{mode:'weekly',dates,total:18})).s,409);
  assert.equal((await call('/plan',{ref:'planref001',items:{m44:2},mode:'monthly',dates,total:54},stu)).s,409);assert.equal(Z.made.length,made);
  for(const i of [0,1]){const a=await buy(g[i],stu,{dates:[dates[i]]});assert.equal(a.s,200,a.error);assert.equal(a.charge,20.92);assert.equal((await st(stu)).orders.length,n+i);
    Z.paid[Z.made.at(-1).id]=1;again();assert.equal((await call('/pay/check',{group:g[i]},stu)).state,'ordered')}
  const s=await st(stu);assert.equal(s.orders.length,n+2);assert.equal(s.plan,undefined);
  for(const i of [0,1]){const o=s.orders.filter(x=>x.groupId===g[i]);assert.equal(o.length,1);assert.equal(o[0].date,dates[i]);assert.equal(s.pays[g[i]].fee,2.92)}
}));
