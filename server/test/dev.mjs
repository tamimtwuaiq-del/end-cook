// تشغيل محلي كامل: node server/test/dev.mjs ثم http://localhost:8791 (رمز الإعداد: local-setup)
import {createHmac} from 'node:crypto';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import worker from '../index.js';import {makeEnv} from './d1.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),env=makeEnv({BREVO_KEY:'local',MAIL_FROM:'local@example.test'}),T={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
// الرمز ينطبع هنا بدل ما ينرسل. MAIL=0 يجرّب بدون إيميل.
if(process.env.MAIL==='0')env.BREVO_KEY='';
const realFetch=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).startsWith('https://api.brevo.com/')?(console.log('CODE',JSON.parse(o.body).to[0].email,JSON.parse(o.body).subject.slice(0,6)),new Response('{}',{status:201})):realFetch(u,o);
// ZERO=1 يجرّب الدفع الإلكتروني: صفحة بديلة عن زيرو فيها زر دفع، ثم ترجع للمنصة وترسل Webhook
const L={},HOOK='local-hook-secret';
if(process.env.ZERO==='1'){env.ZERO_KEY='sk_test_local';env.ZERO_TEST='1';env.ZERO_HOOK=HOOK;const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{u=String(u);if(!u.startsWith('https://zero.com.sa/'))return f(u,o);if(o.body){const id='local'+Date.now(),b=JSON.parse(o.body);L[id]={amount:b.amount,back:b.redirect_url};return Response.json({data:{paylinkId:id,url:'https://00pays.com/paylink/'+id}})}const id=u.split('/').at(-2);return Response.json({data:{paylinkId:id,amount:L[id].amount,currency:'SAR',paymentStatus:L[id].paid?'paid':'unpaid'}})}}
// حساب طالب جاهز ومفعّل للتجربة على الجهاز فقط (MAIL=0)
export const TRIAL={ident:'0500000001',pw:'local-trial-1'};
if(process.env.MAIL==='0'){
  const c=globalThis.crypto.subtle,E=new TextEncoder,k=await c.importKey('raw',E.encode(TRIAL.pw),'PBKDF2',false,['deriveBits']);
  const pw=Buffer.from(await c.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:210000,salt:E.encode('end-cook|'+TRIAL.ident)},k,256)).toString('hex');
  const r=await worker.fetch(new Request('http://localhost:8791/register',{method:'POST',body:JSON.stringify({name:'طالب التجربة',ident:TRIAL.ident,nid:'1000000008',pw})}),env);
  if(!r.ok)throw new Error('trial account: '+await r.text());
  await env.DB.prepare("UPDATE users SET status='active' WHERE ident=?").bind(TRIAL.ident).run();
}
http.createServer(async(q,s)=>{
  const u=new URL(q.url,'http://localhost:8791');
  if(u.pathname.startsWith('/api')){const c=[];for await(const x of q)c.push(x);const r=await worker.fetch(new Request('http://localhost:8791'+(u.pathname.slice(4)||'/')+u.search,{method:q.method,headers:q.headers,body:c.length?Buffer.concat(c):undefined}),env);s.writeHead(r.status,Object.fromEntries(r.headers));return s.end((await r.text()).replace('https://00pays.com/paylink/','http://localhost:8791/paylink/'))}
  if(u.pathname.startsWith('/paylink/')){
    const id=u.pathname.slice(9),l=L[id];if(!l){s.writeHead(404);return s.end()}
    if(u.searchParams.has('ok')){l.paid=1;const raw=JSON.stringify({event:'order.paid',data:{paylinkId:id,amount:l.amount,currency:'SAR'}});
      const r=await worker.fetch(new Request('http://localhost:8791/zero/hook',{method:'POST',headers:{'X-Zero-Signature':'sha256='+createHmac('sha256',HOOK).update(raw).digest('hex')},body:raw}),env);console.log('WEBHOOK',r.status);
      s.writeHead(302,{Location:l.back+'?paylink_id='+id+'&status=paid&reference=LOCAL&transaction=1'});return s.end()}
    s.writeHead(200,{'Content-Type':T['.html']});return s.end(`<!doctype html><html dir=rtl><meta name=viewport content="width=device-width"><body style="font:18px system-ui;text-align:center;padding:60px 20px"><p>مكان صفحة زيرو (نسخة الجهاز، بدون بطاقة)</p><h1>${(l.amount+globalThis.EC_MENU.payGate(l.amount)).toFixed(2)} ر.س</h1><p><a href="?ok" style="display:inline-block;padding:16px 40px;background:#2f6fb0;color:#fff;border-radius:10px;text-decoration:none">اعتبرها مدفوعة</a></p>`)}
  if(u.pathname==='/config.js'){s.writeHead(200,{'Content-Type':T['.js']});return s.end("window.EC_API=location.origin+'/api';")}
  const f=path.join(root,u.pathname==='/'?'index.html':u.pathname);
  if(!f.startsWith(root+path.sep)||!T[path.extname(f)]||!fs.existsSync(f)){s.writeHead(404);return s.end()}
  s.writeHead(200,{'Content-Type':T[path.extname(f)],'Cache-Control':'no-store'});s.end(fs.readFileSync(f));
}).listen(8791,'127.0.0.1');
