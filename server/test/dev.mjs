// تشغيل محلي كامل: node server/test/dev.mjs ثم http://localhost:8791 (رمز الإعداد: local-setup)
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import worker from '../index.js';import {makeEnv} from './d1.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),env=makeEnv({BREVO_KEY:'local',MAIL_FROM:'local@example.test'}),T={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.png':'image/png'};
// الرمز ينطبع هنا بدل ما ينرسل. MAIL=0 يجرّب بدون إيميل.
if(process.env.MAIL==='0')env.BREVO_KEY='';
const realFetch=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).startsWith('https://api.brevo.com/')?(console.log('CODE',JSON.parse(o.body).to[0].email,JSON.parse(o.body).subject.slice(0,6)),new Response('{}',{status:201})):realFetch(u,o);
// ZERO=1 يجرّب الدفع الإلكتروني: يُعتبر مدفوع بعد ثاني سؤال
if(process.env.ZERO==='1'){env.ZERO_KEY='sk_test_local';env.ZERO_TEST='1';const L={},f=globalThis.fetch;globalThis.fetch=async(u,o)=>{u=String(u);if(!u.startsWith('https://zero.com.sa/'))return f(u,o);if(o.body){const id='local'+Date.now(),b=JSON.parse(o.body);L[id]={n:0,amount:b.amount};return Response.json({data:{paylinkId:id,url:'https://00pays.com/paylink/'+id}})}const id=u.split('/').at(-2);return Response.json({data:{paylinkId:id,amount:L[id].amount,currency:'SAR',paymentStatus:++L[id].n>1?'paid':'unpaid'}})}}
http.createServer(async(q,s)=>{
  const u=new URL(q.url,'http://localhost:8791');
  if(u.pathname.startsWith('/api')){const c=[];for await(const x of q)c.push(x);const r=await worker.fetch(new Request('http://localhost:8791'+(u.pathname.slice(4)||'/')+u.search,{method:q.method,headers:q.headers,body:c.length?Buffer.concat(c):undefined}),env);s.writeHead(r.status,Object.fromEntries(r.headers));return s.end(Buffer.from(await r.arrayBuffer()))}
  if(u.pathname==='/config.js'){s.writeHead(200,{'Content-Type':T['.js']});return s.end("window.EC_API=location.origin+'/api';")}
  const f=path.join(root,u.pathname==='/'?'index.html':u.pathname);
  if(!f.startsWith(root+path.sep)||!T[path.extname(f)]||!fs.existsSync(f)){s.writeHead(404);return s.end()}
  s.writeHead(200,{'Content-Type':T[path.extname(f)],'Cache-Control':'no-store'});s.end(fs.readFileSync(f));
}).listen(8791,'127.0.0.1');
