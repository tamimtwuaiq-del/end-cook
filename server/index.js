/* End Cook — خادم الحسابات والطلبات والمحفظة (Cloudflare Worker + D1).
 * Secrets: APP_SECRET (عشوائي طويل)، SETUP_CODE (لإنشاء أول مشرف فقط)
 *          MAIL_FROM و GMAIL_PASS (أو BREVO_KEY) (إرسال رمز الدخول بالإيميل. بدونهما يبقى الدخول بكلمة المرور)
 *          ZERO_KEY (اختياري: مفتاح منصة زيرو sk_live_. بدونه الدفع الإلكتروني مخفي ومقفل)
 * Vars:    SITE_ORIGIN
 *
 * مبادئ:
 *  - السعر يُحسب هنا من menu.js، وليس من جهاز الطالب.
 *  - الرصيد يتغيّر فقط داخل batch واحد مع سطر في ledger.
 *  - رقم الهوية مشفّر، ولا يخرج كاملاً إلا للمشرف بطلب صريح مسجّل في audit.
 */
import {smtp} from './smtp.js';
import '../menu.js';
const {MENU,PRICES,RESTOF,NAMES,OPTS,REST,SITES,LATE,paySend,payGate} = globalThis.EC_MENU;
const BY = Object.fromEntries(MENU.map(m=>[m.id,m]));
const MAX_DAYS = {daily:1,weekly:6,monthly:23}, SPAN = {daily:16,weekly:14,monthly:31};
const HOUR = 3600e3, DAY = 24*HOUR, KSA = 3*HOUR;
const BREAK = {h:8,m:30}; // الفسحة 8:30
// كم قبل الفسحة يقفل الطلب والدفع والإلغاء. لكل مطعم وقته في menu.js، والسلة المشتركة تمشي على الأبكر
const cutoff = rests=>Math.max(...rests.map(k=>{const [h,m]=REST[k].close.split(':').map(Number);return (BREAK.h-h)*36e5+(BREAK.m-m)*6e4}));
const cutAt=t=>Math.floor((t-378e5)/864e5)*864e5+378e5; // آخر 1:30 ظهراً بتوقيت السعودية (10:30 UTC): قفل حساب المطاعم
const r2 = n=>Math.round(n*100)/100;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = b=>btoa(String.fromCharCode(...new Uint8Array(b))), unb64 = s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex = b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const rand = n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const digits = n=>{const a=new Uint32Array(1);crypto.getRandomValues(a);return String(a[0]%10**n).padStart(n,'0')};
const pickCode = ()=>{const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';return [...crypto.getRandomValues(new Uint8Array(6))].map(x=>A[x%32]).join('')};
const isoKSA = t=>new Date(t+KSA).toISOString().slice(0,10);
const breakAt = d=>Date.parse(d+'T00:00:00Z')-KSA+BREAK.h*HOUR+BREAK.m*60000;
// متى يقفل اليوم لوقت معيّن: قبل الظهر على موعد المطعم الصباحي، ومن 12 ظهراً نفس اليوم على 7:59 مساءً
const minAt = (d,m)=>Date.parse(d+'T00:00:00Z')-KSA+m*60000, isLate = (d,t)=>t>=minAt(d,LATE.from);
const closeAt = (d,rests,t)=>isLate(d,t)?minAt(d,LATE.to):breakAt(d)-cutoff(rests);

class Err extends Error{constructor(status,msg){super(msg);this.status=status}}
const bad = (msg,status=400)=>{throw new Err(status,msg)};
const str = (v,min,max,msg)=>{const s=String(v??'').trim();if(s.length<min||s.length>max)bad(msg);return s};

/* ---------- crypto ---------- */
async function hmac(env,label,text){const k=await crypto.subtle.importKey('raw',enc.encode(env.APP_SECRET+'|'+label),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,enc.encode(text)))}
const sha = async t=>hex(await crypto.subtle.digest('SHA-256',enc.encode(t)));
async function aes(env){return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode(env.APP_SECRET+'|nid-enc')),'AES-GCM',false,['encrypt','decrypt'])}
async function seal(env,t){const iv=crypto.getRandomValues(new Uint8Array(12));return b64(iv)+'.'+b64(await crypto.subtle.encrypt({name:'AES-GCM',iv},await aes(env),enc.encode(t)))}
async function open(env,s){const [iv,d]=s.split('.');return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},await aes(env),unb64(d)))}
// المتصفح يرسل ناتج PBKDF2 وليس كلمة المرور؛ هنا نضيف ملحاً ومفتاحاً سرياً (حد المعالج المجاني 10ms لا يكفي PBKDF2).
const pwHash = (env,salt,p)=>hmac(env,'pw',salt+'|'+p);
const checkPw = p=>/^[0-9a-f]{64}$/.test(p||'')?p:bad('كلمة المرور غير صالحة.');
function same(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0}

/* ---------- email ---------- */
const gmail = env=>!!(env.GMAIL_PASS&&env.MAIL_FROM);
// EMAIL: خدمة Cloudflare من الدومين الرسمي، ولها الأولوية على Gmail
const cfMail = env=>!!(env.EMAIL&&env.CODE_FROM);
// Mailjet المجاني: 200 رسالة في اليوم، من login@endcook.com. السر بصيغة key:secret
const mailjet = env=>/^[^:\s]+:[^:\s]+$/.test((env.MAILJET_KEY||'').trim())&&!!env.CODE_FROM;
const mailOn = env=>cfMail(env)||mailjet(env)||gmail(env)||!!(env.BREVO_KEY&&env.MAIL_FROM);
async function sendCode(env,to,code){
  const subject=`${code} رمز End Cook`,text=`رمز الدخول: ${code}\nصالح لمدة 10 دقائق. لا تشاركه مع أحد.`,
    html=`<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;text-align:center;padding:24px;color:#37323E"><p style="font-size:16px">رمز الدخول إلى End Cook</p><p dir="ltr" style="font-size:34px;font-weight:bold;letter-spacing:8px;margin:16px 0">${code}</p><p style="font-size:14px;color:#76707E">صالح لمدة 10 دقائق. لا تشاركه مع أحد.</p></div>`;
  let why;
  try{
    if(cfMail(env))try{const x=await env.EMAIL.send({to,from:{email:env.CODE_FROM,name:'End Cook'},subject,text,html});console.log('mail accepted: cloudflare',x.messageId);return}
      catch(e){if(!mailjet(env)&&!gmail(env))throw e;console.error('cloudflare mail failed, trying next:',e.code||e.message)}
    if(mailjet(env))try{
      const r=await fetch('https://api.mailjet.com/v3.1/send',{method:'POST',headers:{Authorization:'Basic '+btoa(env.MAILJET_KEY.trim()),'Content-Type':'application/json'},body:JSON.stringify({Messages:[{From:{Email:env.CODE_FROM,Name:'End Cook'},To:[{Email:to}],Subject:subject,TextPart:text,HTMLPart:html,TrackOpens:'disabled',TrackClicks:'disabled'}]}),signal:AbortSignal.timeout(10000)}),d=await r.json().catch(()=>({}));
      if(r.ok&&d.Messages?.[0]?.Status==='success'){console.log('mail accepted: mailjet');return}
      throw new Error('mailjet '+r.status+' '+(d.Messages?.[0]?.Errors?.[0]?.ErrorCode||d.ErrorMessage||''));
    }catch(e){if(!gmail(env))throw e;console.error('mailjet failed, trying gmail:',e.message)}
    if(gmail(env)){const ok=await smtp({user:env.MAIL_FROM.trim(),pass:env.GMAIL_PASS.replace(/\s/g,''),connect:env.SMTP_CONNECT},{to,subject,text,html});console.log('mail accepted:',ok);return}
    const r=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':env.BREVO_KEY,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sender:{name:'End Cook',email:env.MAIL_FROM},to:[{email:to}],subject,textContent:text,htmlContent:html})});
    if(r.ok)return;why='brevo '+r.status;
  }catch(e){why=e.code||e.message}
  console.error('mail failed:',why);bad('تعذّر إرسال البريد. حاول مرة أخرى بعد قليل.',502);
}

/* ---------- validation ---------- */
function ident(raw){
  const v=String(raw||'').trim().toLowerCase();
  if(/^05\d{8}$/.test(v)||(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(v)&&v.length<=80))return v;
  bad('أدخل رقم جوال سعودي صحيح أو بريداً مدرسياً.');
}
const email = raw=>{const v=ident(raw);return /^[\w.+'-]+@[a-z0-9.-]+$/.test(v)?v:bad('اكتب بريداً إلكترونياً صحيحاً.')};
function nid(raw){
  const d=String(raw||'');let s=0;
  if(/^[12]\d{9}$/.test(d)){for(let i=0;i<10;i++){let x=+d[i];if(i%2===0){x*=2;if(x>9)x-=9}s+=x}if(s%10===0)return d}
  bad('رقم الهوية غير صحيح.');
}
const mask = n=>n[0]+'••••••'+n.slice(-3);

function priceOrder(b){
  const items=Object.entries(b.items&&typeof b.items==='object'?b.items:{});
  if(!items.length||items.length>30)bad('السلة فارغة أو كبيرة جداً.');
  const by={};let per=0;
  for(const [key,q] of items){
    const id=key.split('|')[0];
    if(!Object.hasOwn(PRICES,key))bad('تحتوي السلة على صنف غير متوفر. حدّث الصفحة.');
    if(!Number.isInteger(q)||q<1||q>20)bad('الكمية غير صحيحة.');
    const m=BY[id],ch=(OPTS[id]?.c||[]).find(c=>c[0]===(key.split('|')[1]||'\0'));
    const R=by[RESTOF[id]]=by[RESTOF[id]]||{rest:RESTOF[id],per:0,lines:[]};R.per+=PRICES[key]*q;
    R.lines.push({id,key,name:NAMES[key],emoji:m.emoji,qty:q,price:PRICES[key],kcal:m.kcal==null||(ch&&ch[3]==null)?null:m.kcal+(ch?ch[3]:0)});
  }
  const parts=Object.values(by).sort((a,b)=>a.rest<b.rest?-1:1);parts.forEach(R=>{R.per=r2(R.per);per+=R.per});per=r2(per);
  if(!Object.hasOwn(MAX_DAYS,b.mode))bad('نوع الجدولة غير صحيح.');
  const now=Date.now(),dates=[...new Set(Array.isArray(b.dates)?b.dates:[])].sort();
  if(!dates.length||dates.length>MAX_DAYS[b.mode])bad('اختر يوم الاستلام.');
  for(const d of dates){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||Number.isNaN(Date.parse(d))||new Date(d+'T00:00:00Z').getUTCDay()>4)bad('يوم الاستلام غير صحيح.');
    if(closeAt(d,parts.map(R=>R.rest),now)<=now)bad('أُغلق الطلب لهذا اليوم. اختر يوماً آخر.');
    if(breakAt(d)-now>SPAN[b.mode]*DAY)bad('يوم الاستلام بعيد جداً.');
  }
    return {parts,per,dates,total:r2(per*dates.length)};
}

const sar = h=>h/100;
// صفحة قديمة مفتوحة ما ترسل المكان، وكانت كلها لأكاديمية طويق
const siteOf = b=>b.site==null?'tuwaiq':Object.hasOwn(SITES,b.site)?b.site:bad('اختر مكان الاستلام.');
const group = b=>{const g=String(b.group||'');return /^[a-z0-9]{8,40}$/.test(g)?g:bad('طلب غير صالح.')};

/* ---------- orders ---------- */
// السعر النهائي من الخادم، ويرفض لو اختلف عن اللي شافه الطالب. paid: اندفع فعلاً، فيمشي بالسعر اللي دفعه
function quote(u,body,paid){
  if(u.status!=='active')bad('حسابك بانتظار التفعيل. راجع البوفية ومعك هويتك.',403);
  const P=priceOrder(body);if(paid)return {P,total:body.total};
  if(P.parts.some(R=>REST[R.rest].soon))bad('هذا المطعم غير متاح حالياً. حدّث الصفحة.',409);
  if(P.parts.some(R=>!SITES[siteOf(body)].rests.includes(R.rest)))bad('هذا المطعم غير متاح في مكان الاستلام الذي اخترته. حدّث الصفحة.',409);
  if(P.parts.some(R=>R.lines.some(l=>BY[l.id].hold)))bad('في السلة صنف غير متوفر حالياً. حدّث الصفحة.',409);
  if(body.total!==P.total)bad('تغيّرت الأسعار. حدّث الصفحة وحاول مرة أخرى.',409);
  return {P,total:P.total};
}
// سلة من أكثر من مطعم: لكل مطعم طلب لكل يوم، ومعرّفها gid ثم gid.rest. المدى يجمعهم كلهم
const GROUP="group_id>=? AND group_id<?",inGroup=g=>[g,g+'/'];
// تُستدعى بعد تأكيد الدفع فقط: المبلغ مقيّد للطالب، والطلب يخصمه في نفس العملية
async function placeOrder(db,u,body){
  const q=(s,...a)=>db.prepare(s).bind(...a),now=Date.now();
  if(u.status!=='active')bad('حسابك بانتظار التفعيل. راجع البوفية ومعك هويتك.',403);
  const gid=group(body),prev=await q('SELECT COUNT(*) n,SUM(total) t,MIN(user_id) u FROM orders WHERE '+GROUP,...inGroup(gid)).first();
  if(prev.n)return prev.u===u.id?{ok:true,n:prev.n,total:sar(prev.t)}:bad('طلب غير صالح.');
  const {P,total}=quote(u,body,true),place=siteOf(body);
  const T=Math.round(total*100),n=P.dates.length,hist=JSON.stringify([{s:'pending',at:now}]);
  // نصيب كل مطعم من الإجمالي بنسبة أصنافه، والأخير ياخذ الباقي عشان المجموع يطابق بالهللة
  let left=T;P.parts.forEach((R,i)=>{R.T=i===P.parts.length-1?left:Math.round(T*R.per/P.per);left-=R.T});
  for(let i=0;;i++){
    const st=[],rows=[];
    st.push(q('UPDATE users SET wallet=wallet-? WHERE id=?',T,u.id),q("INSERT INTO ledger(user_id,amount,kind,ref,by_id,by_name,at,balance) SELECT id,?,'order',?,id,name,?,wallet FROM users WHERE id=?",-T,gid,now,u.id));
    P.parts.forEach((R,k)=>{
      const each=Math.floor(R.T/n);
      P.dates.forEach((d,j)=>rows.push(['ORD-'+digits(6),k?gid+'.'+R.rest:gid,R.rest,JSON.stringify(R.lines),Math.round(R.per*100),j===n-1?R.T-each*(n-1):each,d,pickCode()]));
      st.push(q("INSERT INTO notifs(target,text,kind,at) VALUES(?,?,'new',?)",'staff:'+R.rest,`طلب جديد من ${u.name} (${u.no}) — ${REST[R.rest].name} · ${n===1?`ليوم ${+P.dates[0].slice(8)}/${+P.dates[0].slice(5,7)}`:n===2?'يومان':n+' أيام'} · ${SITES[place].name}`,now));
    });
    // كل الطلبات بأمر واحد: الخطة المجانية تسمح بـ50 أمر في المرة
    st.push(q("INSERT INTO orders(id,group_id,user_id,rest,items,subtotal,total,promo,date,mode,pay,note,code,created_at,history,site) SELECT value->>0,value->>1,?,value->>2,value->>3,value->>4,value->>5,'',value->>6,?,'wallet','',value->>7,?,?,? FROM json_each(?)",u.id,'daily',now,hist,place,JSON.stringify(rows)),
      q("UPDATE meta SET v=v+1 WHERE k='staff_ver'"),q('UPDATE users SET ver=ver+1 WHERE id=?',u.id));
    try{await db.batch(st);return {ok:true,n,total}}
    catch(e){
      if(/CHECK/.test(e.message))bad('المبلغ غير متوفر.',402);
      if(/UNIQUE/.test(e.message)){if((await q('SELECT COUNT(*) n FROM orders WHERE '+GROUP+' AND user_id=?',...inGroup(gid),u.id).first()).n)return {ok:true,n,total};if(i<4)continue}
      throw e;
    }
  }
}

/* ---------- online payment (Zero) ---------- */
// charge = اللي أرسلناه لزيرو. اللي يدفعه الطالب فعلاً = معه رسوم زيرو
const paidBy = c=>c+Math.round(payGate(c/100)*100);
// مفتاح التجربة ممنوع في الموقع الحقيقي: دفعة وهمية كانت بتشحن رصيد حقيقي
const zeroOn = env=>/^sk_live_/.test((env.ZERO_KEY||'').trim())||!!(env.ZERO_KEY&&env.ZERO_TEST==='1');
async function zero(env,path,body){
  let r,d;
  try{r=await fetch('https://zero.com.sa/api/v1'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.ZERO_KEY.trim(),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});d=await r.json()}
  catch(e){console.error('zero failed:',e.message)}
  // التفاصيل للعرض فقط: لو رفضتها زيرو ننشئ الرابط بدونها، فما يتوقف الدفع بسببها
  if(r&&(r.status===400||r.status===422)&&body?.display){console.error('zero refused display:',r.status);const {display,...rest}=body;return zero(env,path,rest)}
  if(!r||!r.ok||!d||!d.data){if(r)console.error('zero status:',r.status);bad('لم تستجب خدمة الدفع. حاول مرة أخرى بعد قليل.',502)}
  return d.data;
}
// اللي يظهر للطالب في صفحة زيرو: المطعم واليوم والأصناف. ما نرسل اسم الطالب ولا جواله
const DAYF=new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
function payDisplay(site,P,total,charge,place){
  const many=P.parts.length>1,R=REST[P.parts[0].rest],d=new Date(P.dates[0]+'T00:00:00Z'),f=Object.fromEntries(DAYF.formatToParts(d).map(x=>[x.type,x.value]));
  return {
    header:{title:many?'End Cook':R.name,subtitle:`${f.weekday} ${f.day} ${f.month} · ${SITES[place].name}`,...(many?{}:{image:`${site}/${R.logo}`}),badge_label:'الاستلام',badge_value:isLate(P.dates[0],Date.now())?'عند الجاهزية':'08:30'},
    items:P.parts.flatMap(p=>p.lines.map(l=>({name:l.name,quantity:l.qty,price:l.price,...(many?{note:REST[p.rest].name}:{}),...(BY[l.id].img?{image:`${site}/assets/food/${BY[l.id].img}.jpg`}:{})}))),
    summary:[{label:'الطلب',amount:total},{label:'رسوم الخدمة',amount:r2(charge-total)}],
    cancel_url:site+'/app.html'
  };
}
// يتأكد من زيرو نفسها، ثم: المبلغ يتقيّد للطالب (users.wallet)، والطلب يخصمه. اللي يبقى مقيّد = مبلغ لازم يرجع للطالب. كل خطوة تتكرر بأمان لو انقطعت
async function settle(env,p){
  const db=env.DB,q=(s,...a)=>db.prepare(s).bind(...a),now=Date.now();
  if(p.state==='ordered'||p.state==='wallet')return p.state;
  if(p.state==='open'){
    if(!zeroOn(env))return 'open';
    await q('UPDATE payments SET checked_at=? WHERE id=?',now,p.id).run();
    const d=await zero(env,`/paylinks/${p.link}/status`);
    if(d.paymentStatus!=='paid')return 'open';
    if(d.paylinkId!==p.link||d.currency!=='SAR'||![p.charge,paidBy(p.charge)].some(x=>Math.abs(Math.round(Number(d.amount)*100)-x)<=1)){console.error('zero mismatch:',p.id);return 'open'}
    const ref='zero:'+p.id;
    try{await db.batch([
      q("INSERT INTO ledger(user_id,amount,kind,ref,by_id,by_name,at) VALUES(?,?,'topup',?,'zero','دفع إلكتروني',?)",p.user_id,p.base,ref,now),
      q('UPDATE users SET wallet=wallet+?,ver=ver+1 WHERE id=?',p.base,p.user_id),
      q("UPDATE ledger SET balance=(SELECT wallet FROM users WHERE id=?) WHERE kind='topup' AND ref=?",p.user_id,ref),
      q("UPDATE payments SET state='paid',paid_at=? WHERE id=?",now,p.id),q("UPDATE meta SET v=v+1 WHERE k='staff_ver'")])}
    catch(e){if(!/UNIQUE/.test(e.message))throw e} // تأكيد ثاني لنفس الدفعة
  }
  const b=JSON.parse(p.body),u=await q('SELECT * FROM users WHERE id=?',p.user_id).first();let to='ordered';
  try{await placeOrder(db,u,b)}
  catch(e){if(!(e instanceof Err))throw e;if(!(await q('SELECT 1 x FROM orders WHERE '+GROUP,...inGroup(p.id)).first()))to='wallet'}
  const r=await q("UPDATE payments SET state=? WHERE id=? AND state='paid'",to,p.id).run();
  if(r.meta.changes&&to==='wallet')await db.batch([q("INSERT INTO notifs(target,text,kind,at) VALUES(?,?,'info',?)",u.id,`وصل الدفع بعد إغلاق الطلب أو إلغائه، وسيُعاد إليك ${sar(p.base).toFixed(2)} ر.س.`,now),q("INSERT INTO notifs(target,text,kind,at) VALUES('staff',?,'info',?)",`مبلغ للإرجاع: ${u.name} (${u.no}) — ${sar(p.base).toFixed(2)} ر.س`,now),q("UPDATE meta SET v=v+1 WHERE k='staff_ver'"),q('UPDATE users SET ver=ver+1 WHERE id=?',u.id)]);
  return to;
}

// إشعار زيرو (order.paid): نتحقق من التوقيع، ثم settle يسأل زيرو نفسها. الإشعار وحده ما يأكد شيء
async function zeroHook(req,env){
  const secret=(env.ZERO_HOOK||'').trim(),sig=(req.headers.get('X-Zero-Signature')||'').replace(/^sha256=/i,'').toLowerCase(),raw=await req.text();
  if(!secret||raw.length>65536)bad('غير متاح.',404);
  const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  if(!same(sig,hex(await crypto.subtle.sign('HMAC',k,enc.encode(raw)))))bad('توقيع غير صحيح.',401);
  let e;try{e=JSON.parse(raw)}catch{bad('طلب غير صالح.')}
  const p=e.event==='order.paid'&&await env.DB.prepare('SELECT * FROM payments WHERE link=?').bind(String(e.data?.paylinkId||'')).first();
  if(!p)return {ok:true}; // حدث ثاني أو رابط مو من المنصة
  if(await settle(env,p)==='open')bad('لم يتأكد بعد.',503); // زيرو تعيد الإرسال، والمراجعة الدورية احتياط
  return {ok:true};
}

/* ---------- shapes sent to the app ---------- */
// مستويات حساب المطعم: work يباشر طلبات اليوم بدون مبالغ، lead معه كسب اليوم والفواتير، owner تحليلات الطلبات المقفولة فقط
const LEVELS = ['work','lead','owner'], levelOf = p=>!p.rest?'':LEVELS.includes(p.level)?p.level:'lead';
const userOut = u=>{const p=JSON.parse(u.prefs||'{}');return {id:u.id,role:u.role,admin:!!u.admin,rest:p.rest||'',level:u.role==='staff'?levelOf(p):'',name:u.name,identifier:u.ident,kind:u.ident.includes('@')?'email':'phone',nid:u.nid_mask,studentNo:u.no,status:u.status,mustChange:!!u.must_change,hasPw:!!u.pw,wallet:sar(u.wallet),allergies:p.allergies||[],favs:p.favs||[],createdAt:u.created_at,lastLogin:u.last_login}};
const orderOut = o=>({id:o.id,groupId:o.group_id.split('.')[0],userId:o.user_id,userName:o.user_name,studentNo:o.user_no,rest:o.rest,site:o.site,items:JSON.parse(o.items),subtotal:sar(o.subtotal),total:sar(o.total),discount:sar(o.subtotal-o.total),promo:o.promo,date:o.date,brk:'b1',mode:o.mode,pay:o.pay,note:o.note,status:o.status,code:o.code,createdAt:o.created_at,history:JSON.parse(o.history),rating:o.stars?{stars:o.stars,text:o.review||'',at:o.rated_at}:undefined});
const noMoney = o=>({...o,subtotal:0,total:0,discount:0,items:o.items.map(i=>({...i,price:0}))});
const ledgerOut = l=>({id:l.id,userId:l.user_id,userName:l.user_name,studentNo:l.user_no,amount:sar(l.amount),kind:l.kind,ref:l.ref,by:l.by_name,at:l.at,balance:l.balance==null?null:sar(l.balance)});
const notifOut = n=>({id:String(n.id),text:n.text,kind:n.kind,at:n.at,read:!!n.read});
const TICKET_SQL = 'SELECT t.*,u.name user_name,u.no user_no,u.ident,o.rest,o.items,o.date,o.total,o.status ostatus FROM tickets t JOIN users u ON u.id=t.user_id LEFT JOIN orders o ON o.id=t.order_id ';
const ticketOut = t=>({id:t.id,kind:t.kind,text:t.text,status:t.status,reply:t.reply,at:t.created_at,closedAt:t.closed_at,userId:t.user_id,userName:t.user_name,studentNo:t.user_no,contact:t.ident,rest:t.about,order:t.order_id?{id:t.order_id,rest:t.rest,items:JSON.parse(t.items),date:t.date,total:sar(t.total),status:t.ostatus}:null});
const MSG_SQL = 'SELECT m.*,u.name user_name,u.no user_no FROM msgs m JOIN users u ON u.id=m.user_id ';
const msgOut = m=>({id:m.id,userId:m.user_id,userName:m.user_name,studentNo:m.user_no,rest:m.rest,byRest:!!m.by_rest,text:m.text,at:m.at,read:!!m.read});
const ORDER_SQL = 'SELECT o.*,u.name user_name,u.no user_no FROM orders o JOIN users u ON u.id=o.user_id ';
const LEDGER_SQL = 'SELECT l.*,u.name user_name,u.no user_no FROM ledger l JOIN users u ON u.id=l.user_id ';

let agg={at:0,pop:{},ratings:{}};
async function aggregates(db){
  if(Date.now()-agg.at<5*60000)return agg;
  const rows=(await db.prepare("SELECT rest,items,stars FROM orders WHERE date>=? AND status<>'cancelled'").bind(isoKSA(Date.now()-30*DAY)).all()).results;
  const pop={},ratings={};
  for(const r of rows){for(const i of JSON.parse(r.items))pop[i.id]=(pop[i.id]||0)+i.qty;if(r.stars){const x=ratings[r.rest]=ratings[r.rest]||{sum:0,n:0};x.sum+=r.stars;x.n++}}
  return agg={at:Date.now(),pop,ratings};
}

export default {
  // لو الطالب دفع وقفل الصفحة: نراجع الدفعات المفتوحة كل دقيقتين
  async scheduled(ev,env){
    if(!env.ZERO_KEY)return;
    const l=await env.DB.prepare("SELECT * FROM payments WHERE state IN('open','paid') AND created_at>? ORDER BY checked_at LIMIT 8").bind(Date.now()-3*DAY).all();
    for(const p of l.results)try{await settle(env,p)}catch(e){console.error('settle:',p.id,e.message)}
  },
  async fetch(req,env){
    const sites=env.SITE_ORIGIN.split(','),from=req.headers.get('Origin');
    const cors={'Access-Control-Allow-Origin':sites.includes(from)?from:sites[0],'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Access-Control-Max-Age':'86400','Vary':'Origin'};
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{...cors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    try{
      if(!env.APP_SECRET||env.APP_SECRET.length<24)throw new Error('APP_SECRET missing');
      if(req.method==='POST'&&new URL(req.url).pathname==='/zero/hook')return json(await zeroHook(req,env));
      return json(await route(req,env));
    }catch(e){
      if(e instanceof Err)return json({error:e.message},e.status);
      console.error(e.stack||e);return json({error:'حدث خطأ في الخادم. حاول مرة أخرى بعد قليل.'},500);
    }
  }
};

async function route(req,env){
  const db=env.DB,url=new URL(req.url),path=url.pathname.replace(/\/+$/,'')||'/',now=Date.now();
  const q=(s,...a)=>db.prepare(s).bind(...a);
  let body=req.method==='POST'?await req.json().catch(()=>bad('طلب غير صالح.')):{};
  const at=(m,p)=>req.method===m&&path===p;
  const staffVer=()=>q("UPDATE meta SET v=v+1 WHERE k='staff_ver'"),userVer=id=>q('UPDATE users SET ver=ver+1 WHERE id=?',id);
  const notify=(t,text,kind)=>q('INSERT INTO notifs(target,text,kind,at) VALUES(?,?,?,?)',t,text,kind,now);
  const log=(by,action,target)=>q('INSERT INTO audit(by_id,action,target,at) VALUES(?,?,?,?)',by,action,target,now);
  const ip=req.headers.get('CF-Connecting-IP')||'local';

  /* ---------- throttle ---------- */
  const hit=async(k,max,windowMs,msg)=>{
    const r=await q('INSERT INTO throttle VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN until<?3 THEN 1 ELSE n+1 END, until=CASE WHEN until<?3 THEN ?2 ELSE until END RETURNING n,until',k,now+windowMs,now).first();
    if(r.n>max)bad(msg.replace('%',Math.max(1,Math.ceil((r.until-now)/60000))),429);
  };
  const newSession=async u=>{
    const token=rand(32),ttl=u.role==='staff'?12*HOUR:30*DAY;
    await db.batch([q('DELETE FROM sessions WHERE expires_at<?',now),q('INSERT INTO sessions VALUES(?,?,?,?,?)',await sha(token),u.id,now,now+ttl,String(body.device||'').slice(0,60)),q('UPDATE users SET last_login=? WHERE id=?',now,u.id)]);
    return {token};
  };
  const makeUser=async({role,admin=0,name,id,nidv,pw,status,must=0})=>{
    const uid=rand(12),salt=rand(16),nh=nidv?await hmac(env,'nid',nidv):null;
    if(await q('SELECT 1 x FROM users WHERE ident=?',id).first())bad('هذا الجوال أو البريد مسجّل من قبل.',409);
    if(nh&&await q('SELECT 1 x FROM users WHERE nid_hash=?',nh).first())bad('رقم الهوية مسجّل من قبل. راجع البوفية.',409);
    const vals=[uid,role,admin,name,id,nh,nidv?await seal(env,nidv):null,nidv?mask(nidv):'',salt,pw?await pwHash(env,salt,pw):'',must,status,now];
    for(let i=0;i<6;i++){
      try{await q('INSERT INTO users(id,role,admin,name,ident,nid_hash,nid_enc,nid_mask,salt,pw,must_change,status,created_at,no) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',...vals,(role==='staff'?'STF-':'STU-')+digits(5)).run();return {id:uid,role}}
      catch(e){if(!/users\.no/.test(e.message)){if(/UNIQUE/.test(e.message))bad('البيانات مسجّلة من قبل.',409);throw e}}
    }
    throw new Error('no free number');
  };

  // حساب بالإيميل ما يحتاج كلمة مرور: يدخل برمز
  const firstPw=id=>!body.pw&&mailOn(env)&&id.includes('@')?{pw:'',must:0}:{pw:checkPw(body.pw),must:1};
  const useCode=async id=>{
    await hit('try:'+ip,600,HOUR,'محاولات كثيرة من الشبكة نفسها. حاول بعد % دقيقة.');
    const c=String(body.code||'').trim();if(!/^\d{6}$/.test(c))bad('الرمز 6 أرقام.');
    const row=await q('UPDATE codes SET tries=tries+1 WHERE ident=? AND expires_at>? AND tries<5 RETURNING hash,tries',id,now).first();
    if(!row)bad('انتهت صلاحية الرمز. اطلب رمزاً جديداً.',410);
    if(!same(row.hash,await hmac(env,'code',id+'|'+c)))bad(row.tries>=5?'انتهت صلاحية الرمز. اطلب رمزاً جديداً.':'الرمز غير صحيح.',row.tries>=5?410:403);
    if(!(await q('DELETE FROM codes WHERE ident=? AND hash=?',id,row.hash).run()).meta.changes)bad('انتهت صلاحية الرمز. اطلب رمزاً جديداً.',410);
  };

  const useTicket=async id=>{
    const [exp,sig]=String(body.ticket||'').split('.');
    if(!(Number(exp)>now)||!same(sig||'',await hmac(env,'ticket',id+'|'+exp)))bad('أكّد بريدك الإلكتروني مرة أخرى.',403);
  };

  /* ---------- public ---------- */
  if(at('GET','/')){const a=await aggregates(db);return {ok:true,service:'end-cook',email:mailOn(env),pop:a.pop,ratings:a.ratings}}
  if(at('POST','/code')){
    if(!mailOn(env))bad('الدخول بالبريد الإلكتروني غير مفعّل.',503);
    const id=email(body.ident);
    await hit('mail:'+ip,300,HOUR,'محاولات كثيرة من الشبكة نفسها. حاول بعد % دقيقة.');
    await hit('mail1:'+id,1,50000,'أُرسل إليك رمز قبل قليل. حاول بعد % دقيقة.');
    await hit('mail5:'+id,5,HOUR,'طلبت رموزاً كثيرة. حاول بعد % دقيقة.');
    await hit('mail-day',gmail(env)?480:290,DAY,'بلغنا الحد اليومي للرسائل. حاول لاحقاً.');
    const code=digits(6);
    await db.batch([q('DELETE FROM codes WHERE expires_at<?',now),q('INSERT INTO codes(ident,hash,tries,expires_at) VALUES(?1,?2,0,?3) ON CONFLICT(ident) DO UPDATE SET hash=?2,tries=0,expires_at=?3',id,await hmac(env,'code',id+'|'+code),now+10*60000)]);
    await sendCode(env,id,code);return {ok:true};
  }
  if(at('POST','/verify')){
    const id=email(body.ident);await useCode(id);
    const u=await q('SELECT * FROM users WHERE ident=?',id).first();
    if(!u){const exp=now+20*60000;return {fresh:true,ticket:exp+'.'+await hmac(env,'ticket',id+'|'+exp)}}
    if(u.status==='blocked')bad('الحساب موقوف. راجع البوفية.',403);
    // نسي كلمته أو عنده كلمة مؤقتة: أثبت ملكية الإيميل، فتنمسح القديمة وتنتهي جلساته الثانية
    if(body.forgot||u.must_change)await db.batch([q("UPDATE users SET pw='',must_change=0,ver=ver+1 WHERE id=?",u.id),q('DELETE FROM sessions WHERE user_id=?',u.id)]);
    return newSession(u);
  }
  if(at('POST','/register')){
    await hit('reg:'+ip,300,HOUR,'محاولات كثيرة من الشبكة نفسها. حاول بعد % دقيقة.');
    const id=ident(body.ident);
    if(mailOn(env))await useTicket(id);
    const u=await makeUser({role:'student',name:str(body.name,3,60,'اكتب اسمك الكامل.'),id,nidv:nid(body.nid),pw:mailOn(env)?'':checkPw(body.pw),status:'active'}); // يطلب مباشرة. المشرف يقدر يوقف أي حساب
    await db.batch([notify('staff','طالب جديد: '+String(body.name).trim().slice(0,60),'info'),staffVer()]);
    return newSession(u);
  }
  if(at('POST','/setup')){
    await hit('setup:'+ip,8,HOUR,'محاولات كثيرة. حاول بعد % دقيقة.');
    if(!env.SETUP_CODE||!same(await sha(String(body.code||'')),await sha(env.SETUP_CODE)))bad('رمز الإعداد غير صحيح.',403);
    if(await q("SELECT 1 x FROM users WHERE admin=1 LIMIT 1").first())bad('المشرف الأول موجود. اطلب منه إضافتك.',409);
    const id=ident(body.ident);if(!body.pw&&mailOn(env))await useTicket(id);
    return newSession(await makeUser({role:'staff',admin:1,name:str(body.name,3,60,'اكتب اسمك الكامل.'),id,pw:!body.pw&&mailOn(env)?'':checkPw(body.pw),status:'active'}));
  }
  if(at('POST','/login')){
    const id=ident(body.ident);checkPw(body.pw);
    await hit('ip:'+ip,300,HOUR,'محاولات كثيرة من الشبكة نفسها. حاول بعد % دقيقة.');
    await hit('login:'+id,6,15*60000,'محاولات كثيرة. حاول بعد % دقيقة أو راجع البوفية.');
    const u=await q('SELECT * FROM users WHERE ident=?',id).first();
    const h=await pwHash(env,u?u.salt:'none',body.pw);
    if(!u||!same(h,u.pw))bad('رقم الجوال أو كلمة المرور غير صحيحة.',401);
    if(u.status==='blocked')bad('الحساب موقوف. راجع البوفية.',403);
    await q('DELETE FROM throttle WHERE k=?','login:'+id).run();
    return newSession(u);
  }

  /* ---------- signed in ---------- */
  const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
  const th=/^[0-9a-f]{64}$/.test(token)?await sha(token):'';
  const me=th&&await q('SELECT u.*,s.started_at,s.expires_at,s.device FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires_at>?',th,now).first();
  if(!me||me.status==='blocked')bad('انتهت الجلسة. سجّل الدخول مجدداً.',401);
  const isStaff=me.role==='staff',prefs=JSON.parse(me.prefs||'{}'),mine=isStaff?prefs.rest||'':'',level=isStaff?levelOf(prefs):'';
  // حساب المطعم (mine) يشوف طلبات مطعمه وإشعاراته فقط. المشرف العام mine='' يشوف الكل
  const target=!isStaff?me.id:mine?'staff:'+mine:'staff',tgt=isStaff&&!mine?"(target='staff' OR target LIKE 'staff:%') AND kind<>'chat'":'target=?'+({work:" AND kind<>'info'",owner:" AND kind='info'"}[level]||''),tArg=isStaff&&!mine?[]:[target];

  if(at('GET','/state')){
    const sv=isStaff?(await q("SELECT v FROM meta WHERE k='staff_ver'").first()).v:0,ver=`${me.id}.${me.ver}.${sv}.${isoKSA(now)}.${isStaff?cutAt(now)/6e4:0}.${+zeroOn(env)}`;
    if(url.searchParams.get('v')===ver)return {ver,same:true};
    const [orders,notifs,ledger,sessions,users,stats,pays,tickets,msgs]=await Promise.all([
      level==='owner'?{results:[]}:isStaff?q(ORDER_SQL+"WHERE o.date BETWEEN ? AND ? AND (?='' OR o.rest=?) ORDER BY o.created_at LIMIT 3000",mine?isoKSA(now):isoKSA(now-7*DAY),level==='work'?isoKSA(now):'9999',mine,mine).all():q(ORDER_SQL+'WHERE o.user_id=? ORDER BY o.created_at DESC LIMIT 200',me.id).all(),
      q(`SELECT * FROM notifs WHERE ${tgt} ORDER BY id DESC LIMIT 40`,...tArg).all(),
      isStaff&&!mine?q(LEDGER_SQL+"WHERE l.kind='withdraw' ORDER BY l.id DESC LIMIT 200").all():{results:[]},
      q('SELECT * FROM sessions WHERE user_id=? AND expires_at>?',me.id,now).all(),
      isStaff&&!mine?q("SELECT * FROM users WHERE role='student' OR ?=1 ORDER BY name",me.admin).all():{results:[]},
      isStaff&&(!mine||level==='lead')?q("SELECT date,rest,status,pay,COUNT(*) n,SUM(total) t FROM orders WHERE date BETWEEN ? AND ? AND status<>'cancelled' AND (?='' OR rest=?) GROUP BY date,rest,status,pay",isoKSA(mine?now:now-29*DAY),isoKSA(now),mine,mine).all():{results:[]},
      isStaff?{results:[]}:q("SELECT id,base,charge,paid_at FROM payments WHERE user_id=? AND state IN('paid','ordered') ORDER BY created_at DESC LIMIT 200",me.id).all(),
      isStaff?me.admin?q(TICKET_SQL+"ORDER BY t.status='open' DESC,t.created_at DESC LIMIT 200").all():{results:[]}:q(TICKET_SQL+'WHERE t.user_id=? ORDER BY t.created_at DESC LIMIT 50',me.id).all(),
      !isStaff?q(MSG_SQL+'WHERE m.user_id=? AND m.at>? ORDER BY m.at DESC,m.rowid DESC LIMIT 300',me.id,now-30*DAY).all():level==='owner'||!mine&&!me.admin?{results:[]}:q(MSG_SQL+"WHERE m.at>? AND (?='' OR m.rest=?) ORDER BY m.at DESC,m.rowid DESC LIMIT 1000",now-30*DAY,mine,mine).all()]);
    const a=await aggregates(db);
    return {ver,tickets:tickets.results.map(ticketOut),msgs:msgs.results.reverse().map(msgOut),email:mailOn(env),online:zeroOn(env),pays:Object.fromEntries(pays.results.map(p=>[p.id,{fee:sar(paidBy(p.charge)-p.base),at:p.paid_at}])),me:userOut(me),users:users.results.map(userOut),orders:orders.results.map(o=>level==='work'?noMoney(orderOut(o)):orderOut(o)),notifs:notifs.results.map(notifOut),ledger:ledger.results.map(ledgerOut),
      sessions:sessions.results.map(s=>({id:s.hash.slice(0,16),current:s.hash===th,startedAt:s.started_at,expiresAt:s.expires_at,device:s.device})),pop:a.pop,ratings:a.ratings,stats:stats.results.map(x=>({...x,t:sar(x.t)}))};
  }
  if(at('POST','/logout')){await q('DELETE FROM sessions WHERE hash=?',th).run();return {ok:true}}
  if(at('POST','/session/end')){const p=str(body.id,16,16,'جلسة غير صحيحة.');if(!/^[0-9a-f]+$/.test(p))bad('جلسة غير صحيحة.');await db.batch([q('DELETE FROM sessions WHERE user_id=? AND substr(hash,1,16)=?',me.id,p),userVer(me.id)]);return {ok:true}}
  if(at('POST','/notifs/read')){await db.batch([q(`UPDATE notifs SET read=1 WHERE ${tgt} AND read=0`,...tArg),isStaff?staffVer():userVer(me.id)]);return {ok:true}}
  if(at('POST','/password')){
    await hit('pw:'+me.id,8,15*60000,'محاولات كثيرة. حاول بعد % دقيقة.');
    if(me.pw&&!same(await pwHash(env,me.salt,checkPw(body.old)),me.pw))bad('كلمة المرور الحالية غير صحيحة.',403);
    if(me.pw&&body.old===body.pw)bad('اختر كلمة مرور جديدة.');
    const salt=rand(16);
    await db.batch([q('UPDATE users SET salt=?,pw=?,must_change=0,ver=ver+1 WHERE id=?',salt,await pwHash(env,salt,checkPw(body.pw)),me.id),q('DELETE FROM sessions WHERE user_id=? AND hash<>?',me.id,th)]);
    return {ok:true};
  }
  if(at('POST','/email')){
    const id=email(body.ident);if(await q('SELECT 1 x FROM users WHERE ident=?',id).first())bad('هذا البريد مسجّل من قبل.',409);
    await useCode(id);
    // كلمة المرور مشتقة من المعرّف القديم، فما تصلح بعد تغييره
    try{await db.batch([q("UPDATE users SET ident=?,pw='',must_change=0,ver=ver+1 WHERE id=?",id,me.id),q('DELETE FROM sessions WHERE user_id=? AND hash<>?',me.id,th),log(me.id,'link-email',me.id),staffVer()])}
    catch(e){if(/UNIQUE/.test(e.message))bad('هذا البريد مسجّل من قبل.',409);throw e}
    return {ok:true};
  }
  if(at('POST','/profile')){
    const list=(v,ok)=>[...new Set(Array.isArray(v)?v:[])].filter(x=>ok.includes(x));
    await q('UPDATE users SET prefs=?,ver=ver+1 WHERE id=?',JSON.stringify({...(mine?{rest:mine,level}:{}),allergies:list(body.allergies,['gluten','dairy','egg','nuts','sesame','fish']),favs:list(body.favs,Object.keys(REST))}),me.id).run();
    return {ok:true};
  }
  if(me.must_change)bad('غيّر كلمة المرور المؤقتة أولاً.',403);

  // تقرير فترة يحددها المطعم أو المشرف. by=made: بوقت الطلب (من وإلى بالملي ثانية)، by=pickup: بيوم الاستلام
  if(isStaff&&at('GET','/report')){
    if(mine&&level!=='owner')bad('غير مصرّح.',403);
    const g=k=>url.searchParams.get(k)||'',day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v)),made=g('by')==='made',rest=mine||g('rest');
    let from=g('from'),to=g('to');
    if(made){from=/^\d{13}$/.test(from)?+from:0;to=/^\d{13}$/.test(to)?+to:0;if(!from||!to)bad('حدد الفترة.')}else if(!day(from)||!day(to))bad('حدد الفترة.');
    if(from>to)bad('يجب أن تكون البداية قبل النهاية.');
    if(rest&&!Object.hasOwn(REST,rest))bad('اختر المطعم.');
    const W=`WHERE o.${made?'created_at':'date'} BETWEEN ? AND ? AND ${level==='owner'?"o.status='delivered'":"o.status<>'cancelled'"} AND (?='' OR o.rest=?)`,a=[from,to,rest,rest];
    const [sums,top,list]=await Promise.all([
      q(`SELECT ${made?`date(o.created_at/1000+${KSA/1000},'unixepoch')`:'o.date'} d,o.status s,COUNT(*) n,SUM(o.total) t FROM orders o ${W} GROUP BY 1,2`,...a).all(),
      q(`SELECT json_extract(i.value,'$.id') id,SUM(json_extract(i.value,'$.qty')) q FROM orders o,json_each(o.items) i ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,...a).all(),
      q(ORDER_SQL+W+` ORDER BY ${made?'o.created_at DESC':'o.date,o.created_at'} LIMIT 500`,...a).all()]);
    return {sums:sums.results.map(x=>({...x,t:sar(x.t)})),top:top.results,list:list.results.map(orderOut)};
  }

  /* ---------- دردشة الطالب مع المطعم ---------- */
  // الطالب يبدأ، والمطعم يرد على من راسله فقط. المالك والإدارة ما يرسلون
  if(at('POST','/chat')||at('POST','/chat/read')){
    if(isStaff&&(!mine||level==='owner'))bad('غير مصرّح.',403);
    const rest=isStaff?mine:String(body.rest||''),uid=isStaff?String(body.user||''):me.id;
    if(!Object.hasOwn(REST,rest))bad('اختر المطعم.');
    if(!isStaff&&path==='/chat'&&REST[rest].soon)bad('هذا المطعم غير متاح حالياً.',409);
    if(isStaff&&!await q('SELECT 1 x FROM msgs WHERE user_id=? AND rest=? LIMIT 1',uid,rest).first())bad('المحادثة غير موجودة.',404);
    if(path==='/chat/read'){
      const r=await q('UPDATE msgs SET read=1 WHERE user_id=? AND rest=? AND by_rest=? AND read=0',uid,rest,+!isStaff).run();
      if(r.meta.changes)await db.batch([staffVer(),userVer(uid)]);return {ok:true};
    }
    const id=String(body.ref||''),text=str(body.text,1,500,'اكتب رسالتك.');if(!/^[a-z0-9]{8,40}$/.test(id))bad('طلب غير صالح.');
    if(await q('SELECT 1 x FROM msgs WHERE id=? AND by_id=?',id,me.id).first())return {ok:true};
    await hit('chat:'+me.id,isStaff?120:20,10*60000,'أرسلت رسائل كثيرة. حاول بعد % دقيقة.');
    // إشعار واحد للرسائل المتتالية، حتى تُقرأ
    await db.batch([
      q("INSERT INTO notifs(target,text,kind,at) SELECT ?1,?2,'chat',?3 WHERE NOT EXISTS(SELECT 1 FROM msgs WHERE user_id=?4 AND rest=?5 AND by_rest=?6 AND read=0)",isStaff?uid:'staff:'+rest,isStaff?`رسالة جديدة من ${REST[rest].name}`:`رسالة جديدة من ${me.name}`,now,uid,rest,+isStaff),
      q('INSERT INTO msgs(id,user_id,rest,by_rest,by_id,text,at) VALUES(?,?,?,?,?,?,?)',id,uid,rest,+isStaff,me.id,text,now),staffVer(),userVer(uid)]);
    return {ok:true};
  }

  /* ---------- student ---------- */
  if(!isStaff){
    if(at('POST','/plan'))bad('كل طلب ليوم واحد. حدّث الصفحة.',409); // صفحة قديمة مفتوحة
    if(at('POST','/orders'))bad('حدّث الصفحة، فالدفع أصبح إلكترونياً فقط.',409);
    if(at('POST','/pay')){
      // كل يوم طلب ودفعة وفاتورة لحاله
      if(body.booking||(Array.isArray(body.dates)&&body.dates.length>1))bad('كل طلب ليوم واحد. حدّث الصفحة.',409);
      if(!zeroOn(env))bad('الدفع الإلكتروني غير متاح الآن.',503);
      const gid=group(body),old=await q('SELECT * FROM payments WHERE id=?',gid).first();
      if(old)return old.user_id===me.id?{url:old.url,charge:sar(paidBy(old.charge)),state:old.state}:bad('طلب غير صالح.');
      await hit('pay:'+me.id,12,HOUR,'محاولات كثيرة. حاول بعد % دقيقة.');
      const {P,total}=quote(me,body);if(total<=0)bad('المبلغ غير صحيح.');
      const site=env.SITE_ORIGIN.split(',')[0],charge=paySend(total),l=await zero(env,'/paylinks/quick',{title:'طلب End Cook',amount:charge,currency:'SAR',redirect_url:site+'/app.html',metadata:{group:gid},display:payDisplay(site,P,total,charge,siteOf(body))});
      if(!/^[\w-]{6,64}$/.test(l.paylinkId||'')||!/^https:\/\/(00pays\.com|zero\.com\.sa)\//.test(l.url||''))throw new Error('zero: bad link');
      const keep=JSON.stringify({group:gid,items:body.items,mode:body.mode,dates:body.dates,site:siteOf(body),total});
      await q('INSERT OR IGNORE INTO payments(id,user_id,link,url,body,base,charge,created_at) VALUES(?,?,?,?,?,?,?,?)',gid,me.id,l.paylinkId,l.url,keep,Math.round(total*100),Math.round(charge*100),now).run();
      const p=await q('SELECT url,charge,state FROM payments WHERE id=? AND user_id=?',gid,me.id).first()||bad('طلب غير صالح.');
      return {url:p.url,charge:sar(paidBy(p.charge)),state:p.state};
    }
    if(at('POST','/pay/check')){
      const p=await q('SELECT * FROM payments WHERE id=? AND user_id=?',group(body),me.id).first()||bad('عملية الدفع غير موجودة.',404);
      // جهاز الطالب يسأل كثير، وزيرو نسألها كل 8 ثواني، ثم كل 30
      if(p.state==='open'&&now-p.checked_at<(now-p.created_at<180000?8000:30000))return {state:'open'};
      if(p.state==='open')await hit('zero',35,60000,'الضغط مرتفع. حاول بعد % دقيقة.'); // حد زيرو 60 في الدقيقة لروابط الدفع، والباقي لإنشاء الروابط والـ Webhook
      return {state:await settle(env,p)};
    }
    if(at('POST','/orders/cancel')){
      const id=str(body.id,5,20,'طلب غير صحيح.');
      // المطعم يجهّز من بعد الإقفال ويستحق مبلغه، فما ينلغي الطلب بعد وقت إقفال المطعم
      const o=await q('SELECT date,rest,created_at FROM orders WHERE id=? AND user_id=?',id,me.id).first();if(o&&closeAt(o.date,[o.rest],o.created_at)<=now)bad(isLate(o.date,o.created_at)?'انتهى وقت الإلغاء.':`انتهى وقت الإلغاء. آخر موعد الساعة ${REST[o.rest].close} من صباح يوم الاستلام.`,409);
      // الاسترداد مشروط بأن الإلغاء تم فعلاً، وسطر ledger الفريد يمنع تكراره.
      const r=await db.batch([
        q("UPDATE orders SET status='cancelled',history=json_insert(history,'$[#]',json_object('s','cancelled','at',?,'by','student')) WHERE id=? AND user_id=? AND status='pending'",now,id,me.id),
        q("INSERT INTO ledger(user_id,amount,kind,ref,by_id,by_name,at) SELECT o.user_id,o.total,'refund',o.id,?,?,? FROM orders o WHERE o.id=? AND o.user_id=? AND o.status='cancelled' AND o.pay='wallet' AND o.total>0 AND NOT EXISTS(SELECT 1 FROM ledger WHERE kind='refund' AND ref=o.id)",me.id,me.name,now,id,me.id),
        q("UPDATE users SET wallet=wallet+COALESCE((SELECT amount FROM ledger WHERE kind='refund' AND ref=? AND balance IS NULL),0) WHERE id=?",id,me.id),
        q("UPDATE ledger SET balance=(SELECT wallet FROM users WHERE id=?) WHERE kind='refund' AND ref=? AND balance IS NULL",me.id,id),
        staffVer(),userVer(me.id)]);
      if(!r[0].meta.changes)bad('لا يمكن إلغاء الطلب بعد بدء تحضيره.',409);
      await q("INSERT INTO notifs(target,text,kind,at) SELECT 'staff:'||rest,?,'cancelled',? FROM orders WHERE id=?",`ألغى ${me.name} الطلب ${id}`,now,id).run();
      if(r[1].meta.changes)await q("INSERT INTO notifs(target,text,kind,at) SELECT 'staff',?||printf('%.2f',total/100.0)||' ر.س','info',? FROM orders WHERE id=?",`مبلغ للإرجاع: ${me.name} (${me.no}) — `,now,id).run();
      return {ok:true,refund:r[1].meta.changes>0};
    }
    // شكوى أو طلب استرداد. توصل للمشرف فقط
    if(at('POST','/tickets')){
      const id=String(body.ref||''),kind=body.kind,text=str(body.text,3,500,'اكتب التفاصيل.'),oid=body.order?str(body.order,5,20,'طلب غير صحيح.'):null;
      if(!/^[a-z0-9]{8,40}$/.test(id)||!['complaint','refund'].includes(kind))bad('طلب غير صالح.');
      const about=String(body.rest||'');if(about&&!Object.hasOwn(REST,about))bad('اختر المطعم.');
      if(await q('SELECT 1 x FROM tickets WHERE id=? AND user_id=?',id,me.id).first())return {ok:true};
      const o=oid&&(await q('SELECT status,date,total,rest,created_at FROM orders WHERE id=? AND user_id=?',oid,me.id).first()||bad('الطلب غير موجود.',404));
      if(kind==='refund'){
        if(!o)bad('اختر الطلب.');if(o.status==='cancelled')bad('هذا الطلب ملغي من قبل.',409);if(!o.total)bad('لا يوجد مبلغ على هذا الطلب.',409);
        if(o.status==='pending'&&closeAt(o.date,[o.rest],o.created_at)>now)bad('يمكنك إلغاء هذا الطلب الآن من «طلباتي»، وسيُعاد إليك مبلغه.',409);
        if(await q("SELECT 1 x FROM tickets WHERE order_id=? AND kind='refund'",oid).first())bad('أرسلت طلب استرداد لهذا الطلب من قبل.',409);
      }
      await hit('ticket:'+me.id,6,HOUR,'أرسلت رسائل كثيرة. حاول بعد % دقيقة.');
      try{await db.batch([q('INSERT INTO tickets(id,user_id,kind,order_id,text,created_at,about) VALUES(?,?,?,?,?,?,?)',id,me.id,kind,oid,text,now,about),notify('staff',`${kind==='refund'?'طلب استرداد':'شكوى جديدة'} من ${me.name} (${me.no})`,'info'),staffVer(),userVer(me.id)])}
      catch(e){if(/UNIQUE/.test(e.message))bad('أرسلت طلب استرداد لهذا الطلب من قبل.',409);throw e}
      return {ok:true};
    }
    if(at('POST','/orders/rate')){
      if(!Number.isInteger(body.stars)||body.stars<1||body.stars>5)bad('اختر عدد النجوم.');
      const id=str(body.id,5,20,'طلب غير صحيح.');
      const r=await q("UPDATE orders SET stars=?,review=?,rated_at=? WHERE id=? AND user_id=? AND status='delivered' AND stars IS NULL",body.stars,String(body.text||'').trim().slice(0,300),now,id,me.id).run();
      if(!r.meta.changes)bad('لا يمكن تقييم هذا الطلب.',409);
      agg.at=0;await db.batch([q("INSERT INTO notifs(target,text,kind,at) SELECT 'staff:'||rest,?,'info',? FROM orders WHERE id=?",`تقييم جديد ${'★'.repeat(body.stars)} من ${me.name}`,now,id),staffVer(),userVer(me.id)]);
      return {ok:true};
    }
    bad('غير مصرّح.',403);
  }

  /* ---------- staff ---------- */
  if(level==='owner')bad('غير مصرّح.',403); // يشوف التحليلات فقط
  if(at('POST','/orders/status')){
    const FROM={preparing:'pending',ready:'preparing',delivered:'ready'},to=body.to;if(!Object.hasOwn(FROM,to))bad('حالة غير صحيحة.');
    const ids=[...new Set(Array.isArray(body.ids)?body.ids:[])].slice(0,40);let done=0;
    for(const id of ids){
      const r=await q("UPDATE orders SET status=?,history=json_insert(history,'$[#]',json_object('s',?,'at',?,'by',?)) WHERE id=? AND status=? AND (?='' OR rest=?) RETURNING user_id,code,rest",to,to,now,me.name,String(id),FROM[to],mine,mine).first();
      if(!r)continue;done++;
      await db.batch([notify(r.user_id,{preparing:`طلبك ${id} قيد التحضير، ويجهز خلال ${REST[r.rest].prep} دقائق 👨‍🍳`,ready:`تم إنهاء طلبك ${id} وهو جاهز للاستلام. اعرض رمز ${r.code} عند البوفية ✅`,delivered:`تم تسليم طلبك ${id}. بالعافية 🍽️`}[to],to),userVer(r.user_id)]);
    }
    if(done)await staffVer().run();
    return {ok:true,done};
  }
  // تسليم بالباركود أو الرمز: لازم يطابق الرمز، ومطعم الموظف، وتاريخ اليوم. ما يتسلّم مرتين
  if(at('POST','/orders/pick')){
    const o=await q("SELECT id,user_id,code,date,status FROM orders WHERE id=? AND code=? AND (?='' OR rest=?)",String(body.id||''),String(body.code||''),mine,mine).first()||bad('لا يوجد طلب بهذا الرمز.',404);
    if(o.date!==isoKSA(now))bad('هذا الطلب ليس لليوم.',409);
    const r=await q("UPDATE orders SET status='delivered',history=json_insert(history,'$[#]',json_object('s','delivered','at',?,'by',?)) WHERE id=? AND status IN('pending','preparing','ready')",now,me.name,o.id).run();
    if(!r.meta.changes)bad(o.status==='cancelled'?'هذا الطلب ملغي.':'سُلّم هذا الطلب من قبل.',409);
    await db.batch([notify(o.user_id,`تم تسليم طلبك ${o.id}. بالعافية 🍽️`,'delivered'),userVer(o.user_id),staffVer()]);return {ok:true};
  }
  if(mine)bad('غير مصرّح.',403); // الطلاب والمبالغ المرتجعة للمشرف العام فقط
  const student=async()=>await q("SELECT * FROM users WHERE id=? AND role='student'",String(body.id||'')).first()||bad('الطالب غير موجود.',404);
  // المشرف رجّع الفلوس للطالب (من زيرو أو تحويل)، فتنشال من المبالغ المستحقة له
  if(at('POST','/refund')){
    const u=await student(),h=Math.round(Number(body.amount)*100),ref=String(body.ref||'');
    if(!/^[a-z0-9]{8,40}$/.test(ref))bad('طلب غير صالح.');
    if(!Number.isInteger(h)||h<=0)bad('المبلغ غير صحيح.');
    try{
      await db.batch([
        q("INSERT INTO ledger(user_id,amount,kind,ref,by_id,by_name,at) VALUES(?,?,'withdraw',?,?,?,?)",u.id,-h,ref,me.id,me.name,now),
        q('UPDATE users SET wallet=wallet-?,ver=ver+1 WHERE id=?',h,u.id),
        q("UPDATE ledger SET balance=(SELECT wallet FROM users WHERE id=?) WHERE kind='withdraw' AND ref=?",u.id,ref),
        notify(u.id,`أُعيد إليك ${sar(h).toFixed(2)} ر.س`,'info'),staffVer()]);
    }catch(e){
      if(/CHECK/.test(e.message))bad('تغيّر المبلغ. حدّث الصفحة.',409);
      if(!/UNIQUE/.test(e.message))throw e; // نفس التأكيد وصل مرتين
    }
    return {ok:true};
  }
  if(at('POST','/students')){
    const u=await makeUser({role:'student',name:str(body.name,3,60,'اكتب اسم الطالب كاملاً.'),id:ident(body.ident),nidv:nid(body.nid),status:'active',...firstPw(ident(body.ident))});
    await db.batch([log(me.id,'add-student',u.id),staffVer()]);return {ok:true,id:u.id};
  }
  if(at('POST','/students/edit')){
    const u=await student(),st=[q('UPDATE users SET name=?,ver=ver+1 WHERE id=?',str(body.name,3,60,'اكتب اسم الطالب كاملاً.'),u.id)];
    if(body.nid){const n=nid(body.nid),h=await hmac(env,'nid',n);if(await q('SELECT 1 x FROM users WHERE nid_hash=? AND id<>?',h,u.id).first())bad('رقم الهوية مسجّل لطالب آخر.',409);st.push(q('UPDATE users SET nid_hash=?,nid_enc=?,nid_mask=? WHERE id=?',h,await seal(env,n),mask(n),u.id))}
    await db.batch([...st,log(me.id,'edit-student',u.id),staffVer()]);return {ok:true};
  }
  if(at('POST','/students/status')){
    const u=await student();if(!['active','blocked'].includes(body.status))bad('حالة غير صحيحة.');
    const st=[q('UPDATE users SET status=?,ver=ver+1 WHERE id=?',body.status,u.id),log(me.id,body.status,u.id),staffVer()];
    if(body.status==='blocked')st.push(q('DELETE FROM sessions WHERE user_id=?',u.id));else st.push(notify(u.id,'تم تفعيل حسابك. يمكنك الطلب الآن ✅','info'));
    await db.batch(st);return {ok:true};
  }
  if(at('POST','/students/nid')){const u=await student();if(!u.nid_enc)bad('لا يوجد رقم هوية.',404);await log(me.id,'view-nid',u.id).run();return {nid:await open(env,u.nid_enc)}}
  if(at('POST','/reset')){
    const u=await q('SELECT * FROM users WHERE id=?',String(body.id||'')).first()||bad('الحساب غير موجود.',404);
    if(u.role==='staff'&&(!me.admin||u.id===me.id))bad('غير مصرّح.',403);
    const salt=rand(16);
    await db.batch([q('UPDATE users SET salt=?,pw=?,must_change=1,ver=ver+1 WHERE id=?',salt,await pwHash(env,salt,checkPw(body.pw)),u.id),q('DELETE FROM sessions WHERE user_id=?',u.id),q('DELETE FROM throttle WHERE k=?','login:'+u.ident),log(me.id,'reset-password',u.id)]);
    return {ok:true};
  }
  /* ---------- admin ---------- */
  if(!me.admin)bad('غير مصرّح.',403);
  // رد المشرف. قبول الاسترداد يلغي الطلب: ينخصم من المطعم، ويطلع المبلغ في «المرتجعات»
  if(at('POST','/tickets/close')){
    const t=await q('SELECT * FROM tickets WHERE id=?',String(body.id||'')).first()||bad('الرسالة غير موجودة.',404),to=body.to;
    if(!(t.kind==='refund'?['accepted','rejected']:['done']).includes(to))bad('طلب غير صالح.');
    if(t.status!=='open')bad('تم الرد عليها من قبل.',409);
    const reply=to==='accepted'?String(body.reply||'').trim().slice(0,500):str(body.reply,2,500,'اكتب الرد.'),OPEN="EXISTS(SELECT 1 FROM tickets WHERE id=? AND status='open')";
    const say=to==='accepted'?'تم قبول طلب الاسترداد، وسيُعاد المبلغ إليك.':to==='rejected'?'لم يُقبل طلب الاسترداد. اطّلع على الرد في «المساعدة».':'وصل رد على شكواك. اطّلع عليه في «المساعدة».';
    const r=await db.batch([
      ...(to==='accepted'?[
        q(`UPDATE orders SET status='cancelled',history=json_insert(history,'$[#]',json_object('s','cancelled','at',?,'by','admin')) WHERE id=? AND status<>'cancelled' AND ${OPEN}`,now,t.order_id,t.id),
        q("INSERT INTO ledger(user_id,amount,kind,ref,by_id,by_name,at) SELECT o.user_id,o.total,'refund',o.id,?,?,? FROM orders o WHERE o.id=? AND o.status='cancelled' AND o.total>0 AND NOT EXISTS(SELECT 1 FROM ledger WHERE kind='refund' AND ref=o.id)",me.id,me.name,now,t.order_id),
        q("UPDATE users SET wallet=wallet+COALESCE((SELECT amount FROM ledger WHERE kind='refund' AND ref=? AND balance IS NULL),0) WHERE id=?",t.order_id,t.user_id),
        q("UPDATE ledger SET balance=(SELECT wallet FROM users WHERE id=?) WHERE kind='refund' AND ref=? AND balance IS NULL",t.user_id,t.order_id)]:[]),
      q("UPDATE tickets SET status=?,reply=?,closed_at=? WHERE id=? AND status='open'",to,reply,now,t.id),staffVer(),userVer(t.user_id)]);
    if(!r[r.length-3].meta.changes)bad('تم الرد عليها من قبل.',409);
    await db.batch([notify(t.user_id,say,'info'),log(me.id,'ticket-'+to,t.id)]);return {ok:true};
  }
  // مستحقات المطاعم: الفاتورة تنحسب بوقت الدفع، والملغي ينخصم بوقت إلغائه. الحساب يقفل كل يوم 1:30 الظهر،
  // فالمبلغ المقفول ثابت ما يتغيّر، واللي بعده يدخل في حساب بكرة
  const cut=cutAt(now),CAN="status='cancelled' AND json_extract(history,'$[#-1].at')";
  const net=(a,b)=>`(CASE WHEN created_at>=${a} AND created_at<${b} THEN total ELSE 0 END-CASE WHEN ${CAN}>=${a} AND ${CAN}<${b} THEN total ELSE 0 END)`;
  const lastCut=async(rest,before=9e15)=>(await q('SELECT COALESCE(MAX(cut),0) c FROM payouts WHERE rest=? AND void_at IS NULL AND cut<?',rest,before).first()).c;
  if(at('GET','/payouts/orders')){
    let rest=url.searchParams.get('rest')||'',from,to=cut;const id=url.searchParams.get('id');
    if(id){const p=await q('SELECT * FROM payouts WHERE id=? AND void_at IS NULL',id).first()||bad('التحويل غير موجود.',404);rest=p.rest;to=p.cut;from=await lastCut(rest,to)}
    else{if(!Object.hasOwn(REST,rest))bad('اختر المطعم.');from=await lastCut(rest);if(url.searchParams.has('next')){from=Math.max(from,cut);to=cut+DAY}}
    // فاتورة وحدة لكل دفعة حتى لو كانت لكذا يوم
    const r=await q(`SELECT g.*,u.name,COUNT(*) OVER() n FROM (SELECT MIN(id) id,user_id,created_at,MAX(CASE WHEN ${CAN}<${to} THEN json_extract(history,'$[#-1].at') END) gone,SUM(${net(from,to)}<>0) days,SUM(${net(from,to)}) t FROM orders WHERE rest=? GROUP BY group_id HAVING SUM(${net(from,to)})<>0) g JOIN users u ON u.id=g.user_id ORDER BY MAX(g.created_at,CASE WHEN g.created_at<${from} THEN g.gone ELSE 0 END) DESC LIMIT 300`,rest).all();
    return {rest,to,n:r.results.length?r.results[0].n:0,list:r.results.map(x=>({id:x.id,name:x.name,at:x.t<0?x.gone:x.created_at,days:x.days,total:sar(x.t)}))};
  }
  // حسبة فترة بوقت الدفع: دفع الطلاب = للمطاعم + رسومنا + رسوم زيرو + اللي يرجع للطلاب. محسوبة من كل دفعة لحالها
  if(at('GET','/accounts')){
    const ms=k=>{const v=url.searchParams.get(k)||'';return /^\d{13}$/.test(v)?+v:bad('حدد الفترة.')},from=ms('from'),to=ms('to');if(from>to)bad('يجب أن تكون البداية قبل النهاية.');
    const W="p.state<>'open' AND p.paid_at BETWEEN ? AND ?",J="JOIN orders o ON o.group_id>=p.id AND o.group_id<p.id||'/' AND o.status<>'cancelled'";
    const [fees,rests]=await Promise.all([
      q(`SELECT p.charge c,COUNT(*) n,SUM(p.base) b FROM payments p WHERE ${W} GROUP BY 1`,from,to).all(),
      q(`SELECT o.rest,COUNT(DISTINCT p.id) n,SUM(o.total) t FROM payments p ${J} WHERE ${W} GROUP BY 1`,from,to).all()]);
    const sum={n:0,paid:0,mine:0,zero:0,base:0};fees.results.forEach(x=>{sum.n+=x.n;sum.paid+=paidBy(x.c)*x.n;sum.mine+=x.c*x.n-x.b;sum.zero+=(paidBy(x.c)-x.c)*x.n;sum.base+=x.b});
    const food=rests.results.reduce((a,x)=>a+x.t,0);
    return {n:sum.n,paid:sar(sum.paid),mine:sar(sum.mine),zero:sar(sum.zero),food:sar(food),back:sar(sum.base-food),rests:Object.fromEntries(rests.results.map(x=>[x.rest,{n:x.n,t:sar(x.t)}]))};
  }
  // فواتير مطعم: فاتورة وحدة لكل دفعة حتى لو كانت لكذا يوم، ومعها أصنافها وأيامها وتقسيم المبلغ
  if(at('GET','/invoices')){
    const ms=k=>{const v=url.searchParams.get(k)||'';return /^\d{13}$/.test(v)?+v:bad('حدد الفترة.')},from=ms('from'),to=ms('to'),rest=url.searchParams.get('rest')||'';if(from>to)bad('يجب أن تكون البداية قبل النهاية.');
    const F="FROM payments p JOIN orders o ON o.group_id>=p.id AND o.group_id<p.id||'/' JOIN users u ON u.id=p.user_id WHERE p.state<>'open' AND p.paid_at BETWEEN ? AND ?";
    if(!rest){const r=await q(`SELECT rest,SUM(t IS NOT NULL) n,SUM(t IS NULL) gone,COALESCE(SUM(t),0) t FROM (SELECT o.rest,SUM(CASE WHEN o.status<>'cancelled' THEN o.total END) t ${F} GROUP BY p.id,o.rest) GROUP BY rest`,from,to).all();return {rests:Object.fromEntries(r.results.map(x=>[x.rest,{n:x.n,gone:x.gone,t:sar(x.t)}]))}}
    if(!Object.hasOwn(REST,rest))bad('اختر المطعم.');
    const r=await q(`SELECT p.base,p.charge,p.paid_at,u.name,u.no,MIN(o.id) id,o.items,SUM(o.total) gross,SUM(CASE WHEN o.status='cancelled' THEN o.total ELSE 0 END) gone,json_group_array(json_object('d',o.date,'s',o.status)) days ${F} AND o.rest=? GROUP BY p.id ORDER BY p.paid_at DESC LIMIT 500`,from,to,rest).all();
    return {list:r.results.map(x=>({id:x.id,name:x.name,no:x.no,at:x.paid_at,items:JSON.parse(x.items),days:JSON.parse(x.days).sort((a,b)=>a.d<b.d?-1:1),gross:sar(x.gross),gone:sar(x.gone),total:sar(x.gross-x.gone),other:sar(x.base-x.gross),mine:sar(x.charge-x.base),zero:sar(paidBy(x.charge)-x.charge),paid:sar(paidBy(x.charge))}))};
  }
  if(at('GET','/payouts')){
    const rests={};
    await Promise.all(Object.keys(REST).map(async k=>{
      const from=await lastCut(k),x=await q(`SELECT COALESCE(SUM(${net(from,cut)}),0) due,COALESCE(SUM(${net(Math.max(from,cut),9e15)}),0) next,MAX(CASE WHEN created_at>=${from} AND created_at<${cut} THEN created_at END) last FROM orders WHERE rest=?`,k).first();
      const paid=await q('SELECT COALESCE(SUM(amount),0) t FROM payouts WHERE rest=? AND void_at IS NULL',k).first();
      rests[k]={due:sar(x.due),next:sar(x.next),last:x.last||0,done:from===cut,paid:sar(paid.t)};
    }));
    const l=await q('SELECT id,rest,amount,by_name,at,cut FROM payouts WHERE void_at IS NULL ORDER BY at DESC LIMIT 100').all();
    return {cut,nextCut:cut+DAY,rests,list:l.results.map(x=>({id:x.id,rest:x.rest,amount:sar(x.amount),by:x.by_name,at:x.at,cut:x.cut,last:!l.results.some(y=>y.rest===x.rest&&y.cut>x.cut)}))};
  }
  if(at('POST','/payouts')){
    const rest=String(body.rest||''),h=Math.round(Number(body.amount)*100),ref=String(body.ref||''),to=body.cut;
    if(!Object.hasOwn(REST,rest))bad('اختر المطعم.');
    if(!/^[a-z0-9]{8,40}$/.test(ref))bad('طلب غير صالح.');
    if(!Number.isInteger(h)||h<=0)bad('المبلغ غير صحيح.');
    // الحساب اللي شافه المشرف، حتى لو ضغط الزر بعد ما قفل حساب جديد
    if(!Number.isInteger(to)||to>cut||cutAt(to)!==to)bad('لم يُغلق هذا الحساب بعد.');
    if(await q('SELECT 1 x FROM payouts WHERE id=? AND rest=? AND cut=? AND void_at IS NULL',ref,rest,to).first())return {ok:true};
    const from=await lastCut(rest);if(from>=to)bad('هذا الحساب محوّل من قبل.',409);
    if((await q(`SELECT COALESCE(SUM(${net(from,to)}),0) t FROM orders WHERE rest=?`,rest).first()).t!==h)bad('تغيّر المبلغ. حدّث الصفحة.',409);
    const r=await q('INSERT OR IGNORE INTO payouts(id,rest,amount,by_id,by_name,at,cut) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM payouts WHERE rest=? AND void_at IS NULL AND cut>?)',ref,rest,h,me.id,me.name,now,to,rest,from).run();
    if(!r.meta.changes)bad('هذا الحساب محوّل من قبل.',409);
    await db.batch([log(me.id,'payout',ref),staffVer()]);return {ok:true};
  }
  // آخر تحويل للمطعم فقط، عشان حسابات التحويلات اللي بعده ما تتغيّر
  if(at('POST','/payouts/undo')){
    const id=String(body.id||''),r=await q('UPDATE payouts SET void_at=?,void_by=? WHERE id=? AND void_at IS NULL AND NOT EXISTS(SELECT 1 FROM payouts p WHERE p.rest=payouts.rest AND p.void_at IS NULL AND p.cut>payouts.cut)',now,me.id,id).run();
    if(!r.meta.changes)bad('لا يمكن حذف إلا آخر تحويل للمطعم.',409);
    await db.batch([log(me.id,'payout-undo',id),staffVer()]);return {ok:true};
  }
  if(at('POST','/staff')){const rest=String(body.rest||'');const level=rest?body.level||'lead':'';if(rest&&!Object.hasOwn(REST,rest))bad('اختر المطعم.');if(rest&&!LEVELS.includes(level))bad('اختر الصلاحية.');const u=await makeUser({role:'staff',name:str(body.name,3,60,'اكتب الاسم الكامل.'),id:ident(body.ident),status:'active',...firstPw(ident(body.ident))});await db.batch([...(rest?[q('UPDATE users SET prefs=? WHERE id=?',JSON.stringify({rest,level}),u.id)]:[]),log(me.id,'add-staff',u.id),staffVer()]);return {ok:true}}
  if(at('POST','/staff/level')){
    if(!LEVELS.includes(body.level))bad('اختر الصلاحية.');
    const r=await q("UPDATE users SET prefs=json_set(prefs,'$.level',?),ver=ver+1 WHERE id=? AND role='staff' AND admin=0 AND json_extract(prefs,'$.rest')<>''",body.level,String(body.id||'')).run();if(!r.meta.changes)bad('الحساب غير موجود.',404);
    await db.batch([log(me.id,'staff-level-'+body.level,body.id),staffVer()]);return {ok:true};
  }
  if(at('POST','/staff/status')){
    if(body.id===me.id||!['active','blocked'].includes(body.status))bad('غير مصرّح.',403);
    const r=await q("UPDATE users SET status=? WHERE id=? AND role='staff'",body.status,String(body.id||'')).run();if(!r.meta.changes)bad('الحساب غير موجود.',404);
    await db.batch([q('DELETE FROM sessions WHERE user_id=?',body.id),log(me.id,'staff-'+body.status,body.id),staffVer()]);return {ok:true};
  }
  bad('غير موجود.',404);
}
