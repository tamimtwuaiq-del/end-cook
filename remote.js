/* End Cook — الربط بالخادم. يشتغل فقط إذا كان EC_API في config.js معبّأ.
 * التطبيق يقرأ دائماً من S؛ هنا نعبّيها من الخادم ونستبدل الإجراءات المحلية بطلبات للخادم. */
'use strict';
if(API){
const TOK='ec.tok';
const R={tok:localStorage.getItem(TOK)||'',ver:'',ledger:[],pop:{},ratings:{},stats:null,mode:localStorage.getItem('ec.known')||localStorage.getItem(TOK)?'login':'register',err:'',busy:false,f:{},off:false,mail:undefined,role:'student',tab:localStorage.getItem('ec.known')||localStorage.getItem(TOK)?'in':'new',mailTo:'',ticket:'',nextMail:0};

/* ---------- network ---------- */
async function api(path,body){
  let r;
  try{r=await fetch(API+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(R.tok?{Authorization:'Bearer '+R.tok}:{})},body:body?JSON.stringify(body):undefined})}
  catch(e){const x=new Error('لا يوجد اتصال. تحقق من الإنترنت وحاول مرة أخرى.');x.net=true;throw x}
  const d=await r.json().catch(()=>({}));
  if(!r.ok){if(r.status===401&&R.tok&&!['/login','/verify'].includes(path)){signedOut();}const x=new Error(d.error||'حدث خطأ. حاول مرة أخرى بعد قليل.');x.status=r.status;throw x}
  return d;
}
function signedOut(msg='انتهت الجلسة، يرجى تسجيل الدخول مجدداً'){UI.auth=!!msg;UI.after='';R.stats=null;
  R.tok='';R.ver='';R.ledger=[];R.tix=[];UI.tix=0;R.msgs=[];UI.chats=0;R.draft={};UI.chat='';R.pay=null;R.rep={};SID='';R.mode=R.mail?'mail':'login';R.err='';localStorage.removeItem(TOK);localStorage.removeItem('ec.site');UI.sites=false;S.users={};S.orders=[];S.sessions={};S.notifs={};Object.assign(UI,{view:'',nidShow:'',nidFull:'',stq:'',pick:null,cartErr:''});closeModal();render();if(msg)toast(msg,'error');
}
let pulling=null;
function pull(force){
  if(!R.tok)return Promise.resolve();
  if(pulling)return force?pulling.then(()=>pull(false)):pulling;
  return pulling=(async()=>{
    const tok=R.tok;
    try{
      const d=await api('/state'+(R.ver&&S.sessions[SID]?'?v='+encodeURIComponent(R.ver):''));
      if(tok!==R.tok)return;
      if(R.off){R.off=false;toast('عاد الاتصال','info')}
      if(d.same)return;
      const first=!S.sessions[SID],was=me();R.ver=d.ver;R.mail=!!d.email;UI.online=!!d.online;UI.pays=d.pays||{};if(was&&(was.status!==d.me.status||was.wallet!==d.me.wallet))UI.cartErr='';R.ledger=d.ledger;R.tix=d.tickets||[];R.msgs=d.msgs||[];UI.chats=d.me.rest?R.msgs.filter(x=>!x.byRest&&!x.read).length:0;UI.tix=d.me.admin?R.tix.filter(x=>x.status==='open').length:0;R.pop=d.pop;R.ratings=d.ratings;R.stats=d.stats||null;UI.auth=false;
      S.users=Object.fromEntries([...d.users,d.me].map(u=>[u.id,u]));
      S.orders=d.me.role==='staff'?d.orders:d.orders.reverse();
      S.notifs={[target(d.me)]:d.notifs};
      SID=(d.sessions.find(x=>x.current)||{}).id||'';S.sessions=Object.fromEntries(d.sessions.map(x=>[x.id,{...x,userId:d.me.id}]));
      S.carts=LS.get(K.carts,{});
      if(R.join){R.join=0;if(d.me.role==='student'){adoptCart(d.me.id);if(UI.after)UI.view=UI.after;else if(UI.view==='account')UI.view='home'}UI.after=''}
      if(first){seen=new Set(d.notifs.map(n=>n.id));if(!UI.view||(d.me.role==='staff')!==['dash','queue','prep','students','ledger','invoices','tickets','stats','bills','chats'].includes(UI.view)&&UI.view!=='account')UI.view=d.me.role==='staff'?'dash':'home';render()}
      else{checkNotifs();if(!$('#modal').innerHTML)rerender()}
      if(d.me.mustChange&&!$('#modal').innerHTML)pwModal(true);
    }catch(e){
      if(e.net){if(!R.off){R.off=true;toast('انقطع الاتصال. المعروض هو آخر نسخة محفوظة.','error',4500)}if(!S.sessions[SID])renderBoot(true)}
      else if(e.status!==401&&!S.sessions[SID])renderBoot(true);
    }finally{pulling=null}
  })();
}
// ينفّذ طلباً ثم يحدّث الشاشة. يمنع الضغط المزدوج.
let acting=false;
async function act(path,body,ok){
  if(acting)return null;acting=true;
  try{const d=await api(path,body);await pull(true);if(ok)toast(ok);return d}
  catch(e){toast(esc(e.message),'error',5000);pull(true);return null}
  finally{acting=false}
}
// الدردشة المفتوحة تتحدث كل 5 ثوانٍ
let pulled=Date.now();
(function tick(){setTimeout(async()=>{const every=UI.view==='chat'?5000:(me()||{}).role==='staff'?6000:20000;if(!document.hidden&&R.tok&&Date.now()-pulled>=every){pulled=Date.now();await pull()}tick()},1000)})();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pull()});

/* ---------- online payment ---------- */
// الطالب ينتقل لصفحة زيرو ويرجع هنا بعد الدفع. الرابط ما يأكد شيء، الخادم هو اللي يتأكد من زيرو
const PAYING='ec.paying';
R.paying=LS.get(PAYING,null);
function setPaying(p){R.paying=p;p?LS.set(PAYING,p):localStorage.removeItem(PAYING)}
const PAYMARKS=`<div class="pay-marks" dir="ltr"><span role="img" aria-label="مدى"><svg width="54" height="21" viewBox="0 0 60 22"><path fill="#259BD6" d="M0 3h19v6H0z"/><path fill="#84B740" d="M0 12h19v6H0z"/><text x="22" y="15.5" font-family="Arial" font-weight="700" font-size="13" fill="#231F20">mada</text></svg></span><span role="img" aria-label="Apple Pay"><svg width="56" height="22" viewBox="0 0 56 22"><path d="M12.6 3.4c.7-.9 1.2-2 1.1-3.200-1 .1-2.200.7-2.900 1.500-.6.7-1.200 1.900-1 3 1.100.1 2.200-.5 2.800-1.300zM13.700 5c-1.600-.1-2.900.9-3.700.9s-1.900-.9-3.200-.8c-1.600 0-3.100 1-4 2.400-1.700 3-.4 7.300 1.200 9.700.8 1.200 1.800 2.500 3.100 2.400 1.200 0 1.700-.8 3.200-.8s1.900.8 3.200.8c1.300 0 2.200-1.200 3-2.400.9-1.300 1.300-2.600 1.300-2.700 0 0-2.500-1-2.600-3.800 0-2.400 2-3.500 2-3.600-1.100-1.600-2.800-1.800-3.500-2.100z" fill="#000"/><text x="22" y="16.500" font-family="Arial" font-size="15" fill="#000">Pay</text></svg></span><span role="img" aria-label="Visa"><svg width="48" height="20" viewBox="0 0 48 20"><text x="24" y="16" text-anchor="middle" font-family="Arial" font-weight="900" font-style="italic" font-size="18" fill="#1434CB">VISA</text></svg></span><span role="img" aria-label="Mastercard"><svg width="40" height="24" viewBox="0 0 40 24"><circle cx="14" cy="12" r="11" fill="#EB001B"/><circle cx="26" cy="12" r="11" fill="#F79E1B"/><path d="M20 2.800a11 11 0 0 1 0 18.400 11 11 0 0 1 0-18.400z" fill="#FF5F00"/></svg></span></div>`;
const payPage=(html,back=true)=>{$('#modal').innerHTML=`<div class="payp" role="dialog" aria-modal="true" aria-label="الدفع"><div class="pay-top">${EC_LOGO('sm')}${back?`<button class="icon-btn" data-a="closeModal" aria-label="رجوع">${ic('x',19)}</button>`:''}</div>${html}</div>`};
// 1) المراجعة
function payReview(){
  const u=me(),c=getCart(u),P=priceCart(u,c),ks=cartRests(c),due=payTotal(P.total);
  payPage(`<div class="pay-in"><section class="pay-sum"><div class="pay-rest">${ks.map(k=>rlogo(k,ks.length>2?36:46)).join('')}<div><b><bdi>${restsName(ks)}</bdi></b><div class="small muted">${fmtDate(P.dates[0])} · ${pickT(isLate(P.dates[0]))}${SITE?'<br>'+siteName():''}</div></div></div>
   <div>${P.lines.map(l=>`<div class="pay-l"><span class="ce">${l.emoji}${fim(MENU_BY[l.id])}</span><span class="grow">${l.name}</span><b class="mono">×${l.qty}</b></div>`).join('')}</div>
   <div style="margin-top:auto"><div class="small muted" style="margin-bottom:8px">المبلغ</div><div class="pay-amt">${due.toFixed(2)}<small>ر.س</small></div></div></section>
  <section class="pay-do"><h1 style="font-size:22px">الدفع</h1>${PAYMARKS}
   <div class="pay-row t"><span>المبلغ <small class="tiny muted" style="font-weight:400">شامل الرسوم</small></span><b>${due.toFixed(2)}</b></div>
   <p class="tiny muted mt12">يمكنك الإلغاء ${isLate(P.dates[0])?'قبل أن يبدأ المطعم التحضير':`حتى الساعة ${closeText(ks)} من صباح يوم الاستلام`}، وتُخصم منك رسوم إدارية قدرها ${money(r2(due-P.total))}.</p>
   <div class="pay-foot fix"><div id="m-err" style="margin-bottom:10px"></div><button class="btn btn-pri btn-lg w100" id="m-ok" data-a="payGo">ادفع ${money(due)}</button></div></section></div>`);
}
// 2) الانتظار
function payWait(){payPage(`<div class="pay-mid"><div class="pay-ring w"></div><h1 style="font-size:24px">بانتظار الدفع</h1><p class="muted mt8">أكمل الدفع، وسيتم تأكيد طلبك هنا تلقائياً.</p><div class="pay-amt mt24" style="font-size:44px">${R.paying.charge.toFixed(2)}<small>ر.س</small></div>
  <button class="btn btn-pri btn-lg w100 mt24" data-a="payCheck">تم الدفع، تحقق الآن</button><a class="btn btn-ghost w100 mt8" style="text-decoration:none;color:var(--text)" href="${esc(R.paying.url)}">افتح صفحة الدفع</a><i id="paying" hidden></i></div>`)}
// 3) النجاح
function payDone(group,ok){
  const l=S.orders.filter(o=>o.groupId===group).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0),many=new Set(l.map(orderRest)).size>1;
  payPage(`<div class="pay-mid"><div class="pay-ring ok">${ic('check',46,3)}</div><h1 style="font-size:26px">${ok?'تم الدفع':'سيُعاد المبلغ إليك'}</h1><p class="muted mt8">${ok?'اعرض الباركود أو اذكر الرمز عند الاستلام':'وصل الدفع بعد إغلاق الطلب، فلم يُرسل إلى المطعم.'}</p>
  <div class="mt24">${ok?l.slice(0,5).map(o=>`<div class="pay-code"><span data-a="qr" data-id="${o.id}">${qrSvg(qrPayload(o),104)}</span><span class="grow small" style="text-align:start">${many?`<b style="font:inherit;font-weight:700;letter-spacing:0;color:var(--text)"><bdi>${REST[orderRest(o)].name}</bdi></b><br>`:''}${fmtDate(o.date)}<b style="display:block;margin-top:6px">${o.code}</b></span></div>`).join('')+(l.length>5?`<p class="small muted mt12">و${plural(l.length-5,'طلب واحد','طلبان',l.length>15?'طلب':'طلبات')} في طلباتي</p>`:''):''}</div>
  <button class="btn btn-pri btn-lg w100 mt24" data-a="closeModal">${ok?'طلباتي':'تمام'}</button>${ok?`<button class="btn btn-ghost w100 mt8" data-a="invoice" data-id="${group}">الفاتورة</button>`:''}</div>`,false);
}
// فاتورة الطالب: من طلباته المحفوظة في الخادم. زر الحفظ يفتح طباعة المتصفح (PDF)
function invoice(group){
  const l=S.orders.filter(o=>o.groupId===group);if(!l.length)return;
  const u=me(),p=UI.pays[group],sum=f=>r2(l.reduce((a,o)=>a+f(o),0)),fee=p?p.fee:0,total=sum(o=>o.total),off=sum(o=>o.subtotal-o.total),back=l.filter(o=>o.status==='cancelled'),d=new Date(p&&p.at||l[0].createdAt);
  const row=(a,b,c='')=>`<div class="${c}"><span>${a}</span><span class="mono">${b}</span></div>`,by={};l.forEach(o=>(by[orderRest(o)]=by[orderRest(o)]||[]).push(o));
  payPage(`<div class="inv"><div class="inv-c"><div class="inv-h"><div><h1 style="font-size:22px">فاتورة</h1><div class="small muted mt8">${esc(u.name)} · <span class="mono">${u.studentNo}</span></div></div>
    <div class="small muted" style="text-align:end"><b class="mono" style="color:var(--text)">EC-${esc(group.slice(-8).toUpperCase())}</b><br>${fmtDate(iso(d))}<br><span class="mono">${d.getFullYear()} · ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}</span></div></div>
   ${Object.entries(by).map(([k,os])=>`<div class="inv-r"><b><bdi>${REST[k].name}</bdi></b>${os[0].items.map(i=>row(`${esc(i.name)} <span class="muted">×${i.qty}${os.length>1?' × '+plural(os.length,'يوم','يومين',os.length>10?'يوم':'أيام'):''}</span>`,(i.price*i.qty*os.length).toFixed(2))).join('')}<p class="tiny muted mt8">الاستلام: ${os.map(o=>o.date).sort().map(fmtShort).join('، ')}</p></div>`).join('')}
   <div class="inv-r">${off>0?row('الخصم','− '+off.toFixed(2),'disc'):''}${fee?row('الرسوم',fee.toFixed(2)):''}${row('<b>الإجمالي</b>',`<b>${r2(total+fee).toFixed(2)} SAR</b>`)}${row('طريقة الدفع','إلكتروني')}${back.length?row('ملغي، يُعاد إليك',r2(back.reduce((a,o)=>a+o.total,0)).toFixed(2)):''}</div>
   <button class="btn btn-pri btn-lg w100 mt16" data-a="invSave">حفظ أو طباعة</button></div></div>`);
}
// راجع من صفحة زيرو: app.html?paylink_id=..&status=..
const backQ=new URLSearchParams(location.search);
if(backQ.has('paylink_id')){R.back=backQ.get('status')||'paid';history.replaceState(null,'',location.pathname)}
function payBack(){
  const s=R.back;if(!s||!R.paying||(me()||{}).id!==R.paying.user)return;R.back='';
  if(s!=='paid')return toast('لم يكتمل الدفع. يمكنك المحاولة مرة أخرى.','info',6000);
  payWait();payCheck();setTimeout(payCheck,3000);
}
let checking=false;
async function payCheck(loud){
  const p=R.paying;if(!p||!R.tok||checking||me().id!==p.user)return;
  if(Date.now()-p.at>30*60000&&!$('#paying')){setPaying(null);return}
  checking=true;
  try{
    const d=await api('/pay/check',{group:p.group});
    if(R.paying!==p)return;
    if(d.state!=='ordered'&&d.state!=='wallet'){if(loud)toast('لم يصل الدفع بعد. انتظر ثواني ثم حاول مرة أخرى.','info');return}
    const open=!!$('#paying');setPaying(null);R.pend=null;if(open)closeModal();
    if(d.state==='ordered'){mutate(()=>{getCart(me()).items={}});UI.view='orders';sessionStorage.setItem(K.view,'orders')}
    await pull(true);rerender();window.scrollTo({top:0});
    if(open)payDone(p.group,d.state==='ordered');else toast(d.state==='ordered'?'تم الدفع وتأكيد طلبك':'وصل الدفع بعد إغلاق الطلب، وسيُعاد المبلغ إليك',d.state==='ordered'?'success':'info',6000);
  }catch(e){if(e.status===404)setPaying(null);else if(loud)toast(esc(e.message),'error')}
  finally{checking=false}
}
setInterval(()=>{if(!document.hidden)payCheck()},9000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)payCheck()});

async function stretch(ident,pw){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveBits']);
  const b=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:210000,salt:new TextEncoder().encode('end-cook|'+ident)},k,256);
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
const tempPw=()=>{const A='abcdefghjkmnpqrstuvwxyz23456789';return Array.from({length:8},()=>A[rnd(A.length)]).join('')};
const ref=()=>(uid()+uid()).toLowerCase().replace(/[^a-z0-9]/g,'');
const PW_ERR='يجب أن تتكون كلمة المرور من 8 خانات أو أكثر.';

/* ---------- sign in ---------- */
function renderBoot(fail){
  $('#app').innerHTML=`<div class="auth"><div style="min-height:80vh;display:grid;place-items:center;text-align:center"><div>${logo('xl')}<p class="mt16 muted">${fail?'تعذّر الاتصال بالخادم.':'<span class="spin"></span> لحظة…'}</p>${fail?'<button class="btn btn-pri mt16" data-a="rRetry">حاول مرة أخرى</button>':''}</div></div></div>`;
}
const fld=(id,label,attrs='',cls='')=>`<div class="field mt12"><label for="${id}">${label}</label><input class="inp ${cls}" id="${id}" value="${esc(R.f[id]||'')}" ${attrs}></div>`;
const LTR='dir="ltr" style="text-align:right"';
const errLine=()=>R.err?`<div class="err mt12">${ic('alert',16)}${esc(R.err)}</div>`:'';
const goBtn=(label,a='rAuth')=>`${errLine()}<button class="btn btn-pri btn-lg w100 mt16" data-a="${a}" ${R.busy?'disabled':''}>${R.busy?'<span class="spin"></span> لحظة…':label}</button>`;
const lnk=(v,label)=>`<button class="link small" data-a="rMode" data-v="${v}">${label}</button>`;
const PWF=t=>fld('r-pw','كلمة المرور',`${LTR} type="password" autocomplete="${t}"`);
const IDF=()=>fld('r-ident','رقم الجوال أو البريد الإلكتروني',`${LTR} autocomplete="username" autocapitalize="off"`,'mono');
const codeField=id=>`<input class="inp mono" id="${id}" dir="ltr" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="رمز التحقق" placeholder="••••••" style="text-align:center;font-size:28px;letter-spacing:.3em;padding:14px 0" value="${esc(R.f[id]||'')}">`;
const NIDF=()=>fld('r-nid','رقم الهوية أو الإقامة',`${LTR} inputmode="numeric" maxlength="10" autocomplete="off" placeholder="1XXXXXXXXX"`,'mono');
const segs=(a,on,l)=>`<div class="seg full mt12">${l.map(([k,n])=>`<button class="${on===k?'on':''}" data-a="${a}" data-v="${k}" aria-pressed="${on===k}">${n}</button>`).join('')}</div>`;
const FORMS={
  // tab: new = إنشاء حساب، in = تسجيل الدخول، setup = المشرف الأول. كلها تنتهي برمز
  mail:()=>`${R.tab==='setup'?'<h2>إعداد المشرف الأول</h2>':segs('rTab',R.tab,[['new','إنشاء حساب'],['in','تسجيل الدخول']])}
   ${R.tab==='in'?segs('rRole',R.role,[['student','طالب'],['staff','مطعم']]):fld('r-name','الاسم الكامل','autocomplete="name"')}
   ${fld('r-mail','البريد الإلكتروني',`${LTR} type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="name@example.com"`,'mono')}
   ${R.tab==='new'?NIDF():R.tab==='setup'?fld('r-code','رمز الإعداد',`${LTR} type="password" autocomplete="off"`,'mono'):''}
   ${goBtn('أرسل الرمز')}`,
  code:()=>`<h2>اكتب الرمز</h2><p class="lead">أرسلناه إلى <bdi class="mono" dir="ltr">${esc(R.mailTo)}</bdi></p>
   <div class="mt16">${codeField('r-otp')}</div>${goBtn('تأكيد')}
   <div class="row between mt16"><button class="link small" id="r-again" data-a="rAgain">إعادة الإرسال</button>${lnk('mail','تغيير البريد')}</div>`,
  fresh:()=>`<h2>أكمل حسابك</h2>${fld('r-name','الاسم الكامل','autocomplete="name"')}${NIDF()}${goBtn('إنشاء الحساب')}<div class="mt16">${lnk('mail','رجوع')}</div>`,
  // كلمة المرور: فقط إذا الإيميل غير مفعّل، أو للحسابات القديمة عبر ‎#old
  login:()=>`<h2>تسجيل الدخول</h2>${IDF()}${PWF('current-password')}${goBtn('دخول')}
   <div class="row between mt16">${R.mail?lnk('mail','الدخول بالبريد الإلكتروني'):`${lnk('register','حساب طالب جديد')}<span class="tiny muted">نسيت كلمة المرور؟ راجع البوفية.</span>`}</div>`,
  register:()=>`<h2>حساب طالب جديد</h2>${fld('r-name','الاسم الكامل','autocomplete="name"')}${IDF()}
   ${fld('r-nid','رقم الهوية أو الإقامة',`${LTR} inputmode="numeric" maxlength="10" autocomplete="off" placeholder="1XXXXXXXXX"`,'mono')}${PWF('new-password')}${goBtn('إنشاء الحساب')}
   <div class="mt16">${lnk('login','لدي حساب')}</div>`,
  setup:()=>`<h2>إعداد المشرف الأول</h2>${fld('r-name','الاسم الكامل','autocomplete="name"')}${IDF()}
   ${fld('r-code','رمز الإعداد',`${LTR} type="password" autocomplete="off"`,'mono')}${PWF('new-password')}${goBtn('إنشاء الحساب')}
   <div class="mt16">${lnk('login','لدي حساب')}</div>`};
authForm=()=>FORMS[R.mode]();
// أول مرة نسأل الخادم: هل إرسال الإيميل مفعّل؟
let asking=false;
async function ready(){
  if(asking)return;asking=true;renderBoot();
  try{R.mail=!!(await api('/')).email;if(R.mail&&location.hash!=='#old'){if(R.mode==='setup')R.tab='setup';R.mode='mail'}asking=false;renderAuth()}
  catch(e){asking=false;renderBoot(true)}
}
const oldRenderAuth=renderAuth;
renderAuth=function(){
  if(R.mail===undefined)return void ready();
  if(!R.mail&&['mail','code','fresh'].includes(R.mode))R.mode='login';
  const again=!!$('.auth-card');oldRenderAuth();tickAgain();if(again)$('.auth').classList.add('still');
  if(R.mode==='code'&&!R.busy)$('#r-otp').focus();
};
function tickAgain(){const b=$('#r-again')||$('#em-again');if(!b)return;const n=Math.ceil(((R.nextMail||0)-Date.now())/1000);b.disabled=n>0;b.textContent=n>0?`إعادة الإرسال بعد ${n}`:'إعادة الإرسال'}
setInterval(tickAgain,1000);
const askCode=async id=>{await api('/code',{ident:id});R.nextMail=Date.now()+60000};
const signedIn=async d=>{R.tok=d.token;localStorage.setItem(TOK,R.tok);localStorage.setItem('ec.known','1');R.f={};R.busy=false;R.ticket='';R.tab='in';R.mode=R.mail?'mail':'login';R.ver='';if(location.hash)history.replaceState(null,'',location.pathname);R.join=1;await pull(true)};
renderBanner=function(){$('#banner').classList.remove('show')};
if(location.hash==='#setup')R.mode='setup';
A.step='form';OTP=null;
document.addEventListener('input',e=>{if(/^(r|em)-/.test(e.target.id)){const t=e.target;if(t.id==='r-otp'||t.id==='em-otp')t.value=toEn(t.value).replace(/\D/g,'');R.f[t.id]=t.value;
  if(t.value.length===6){if(t.id==='r-otp')ACT.rAuth();else if(t.id==='em-otp')ACT.emSave()}}});
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;const id=e.target.id||'';
  if(/^r-/.test(id)){e.preventDefault();ACT.rAuth()}else if(id==='em-mail'){e.preventDefault();ACT.emSend()}else if(id==='em-otp'){e.preventDefault();ACT.emSave()}else if(/^p-/.test(id)){e.preventDefault();ACT.pwSave()}
});
const authErr=m=>{R.err=m;R.busy=false;renderAuth()};

/* ---------- views ---------- */
popularity=function(){return R.pop};
{const local=dayStats;dayStats=()=>R.stats||local()}
// تقرير الفترة: نتيجة لكل صفحة، وتتجدد إذا تغيّرت الطلبات أو الفترة
getReport=(k,q)=>{
  R.rep=R.rep||{};if(!k){R.rep={};return null}
  const c=R.rep[k],same=c&&c.q===q&&c.tok===R.tok;
  if(!same||(c.ver!==R.ver&&!c.busy)){
    const n={q,tok:R.tok,ver:R.ver,busy:true,data:same?c.data:null};R.rep[k]=n;
    api(q[0]==='/'?q:'/report?'+q).then(d=>d,e=>({err:e.message})).then(d=>{if(R.rep[k]!==n||n.tok!==R.tok)return;n.busy=false;n.data=d;if(UI.view===k&&!$('#modal').innerHTML)rerender()});
  }
  return R.rep[k].data;
};
const getReportLast=k=>(R.rep&&R.rep[k]||{}).data;
restRating=function(k){const x=R.ratings[k];return x?{avg:x.sum/x.n,n:x.n}:null};
const LV={work:['موظف','يباشر طلبات اليوم فقط، دون مبالغ'],lead:['مشرف','طلبات اليوم وكسب اليوم والفواتير'],owner:['المالك','التحليلات والفواتير، دون استقبال الطلبات']};
const lvPick=(on='')=>`<div class="lv-pick" role="radiogroup" aria-label="الصلاحية">${Object.entries(LV).map(([k,[n,d]])=>`<label><input type="radio" name="lv" value="${k}" ${on===k?'checked':''}><span><b>${n}</b><small>${d}</small></span></label>`).join('')}</div>`,lvGet=()=>($('input[name=lv]:checked')||{}).value||'';
accountExtra=function(u){
  const staff=u.admin?Object.values(S.users).filter(x=>x.role==='staff'):[];
  return `${R.mail&&u.kind!=='phone'?'':`<div class="card"><div class="card-head"><h3>${ic('shield',18)} الدخول</h3></div>${R.mail?'<button class="btn btn-ghost w100" data-a="emForm">الدخول بالبريد الإلكتروني</button>':'<button class="btn btn-ghost w100" data-a="pwForm">تغيير كلمة المرور</button>'}</div>`}
  ${u.admin?`<div class="card"><div class="card-head"><h3>${ic('chef',18)} حسابات المطاعم</h3><button class="btn btn-pri btn-sm" data-a="staffForm">إضافة</button></div>
   ${staff.map(x=>`<div class="sess staff-r"><div class="grow"><b class="small">${esc(x.name)}</b>${x.admin?' <span class="chip good">مدير</span>':x.rest?` <span class="chip"><bdi>${REST[x.rest].name}</bdi></span> <span class="chip">${LV[x.level][0]}</span>`:' <span class="chip">مشرف عام</span>'}${x.admin?'':x.status==='blocked'?' <span class="chip danger">موقوف</span>':''}<div class="tiny muted mono">${esc(x.identifier)}</div></div>
     ${x.id===u.id||x.admin?'':`${x.rest?`<button class="btn btn-ghost btn-sm" data-a="staffLevel" data-id="${x.id}">الصلاحية</button>`:''}<button class="btn btn-ghost btn-sm" data-a="pwReset" data-id="${x.id}">كلمة مرور مؤقتة</button><button class="btn btn-ghost btn-sm" data-a="staffStatus" data-id="${x.id}" data-v="${x.status==='blocked'?'active':'blocked'}">${x.status==='blocked'?'تفعيل':'إيقاف'}</button>`}</div>`).join('')}</div>`:''}`;
};
const oldAccount=VIEWS.account;
VIEWS.account=u=>oldAccount(u).replace(/<div class="field mt16"><label for="acc-(name|nid)">[\s\S]*?<\/button><\/div><\/div>/g,'').replace('ويلزم التحقق برمز جديد','ويلزم تسجيل الدخول من جديد').replace(/بعد \d+ ساعة/,u.role==='staff'?'بعد 12 ساعة':'بعد 30 يوم');
const oldHome=VIEWS.home;
VIEWS.home=u=>oldHome(u).replace('<div class="home">',`<div class="home">${u.status==='active'?'':`<div class="card" style="border-color:var(--pri);margin-bottom:16px"><b>حسابك ينتظر التفعيل</b><p class="small muted mt8">راجع البوفية ومعك هويتك ورقمك <b class="mono">${u.studentNo}</b>.</p></div>`}`);

const oldTabs=tabsFor;
tabsFor=u=>{const t=oldTabs(u);if(u.role==='staff')!u.rest&&t.splice(3,0,['ledger','','redo']);if(u.admin){t.splice(1,0,['invoices','','bill']);t.splice(-1,0,['tickets','','chat'])}if(u.role==='student')t.splice(-1,0,['help','','chat']);return t};
NAV_AR.ledger='المستحقات';
pickFresh=()=>pull(true);
// فلوس لازم ترجع للطلاب: طلب ملغي أو دفع وصل بعد الإقفال
const moneySeg=()=>me().admin?`<div class="seg full" style="margin-bottom:16px">${[['','المطاعم'],['back','المرتجعات']].map(([k,n])=>`<button class="${(UI.money||'')===k?'on':''}" data-a="moneyTab" data-v="${k}" aria-pressed="${(UI.money||'')===k}">${n}</button>`).join('')}</div>`:'';
// تنطلب من الخادم عند فتح الصفحة، وتتجدد إذا تغيّرت الطلبات
async function loadPay(){
  if(R.payBusy)return;R.payBusy=true;const ver=R.ver,tok=R.tok;let p;
  try{p={...await api('/payouts'),ver}}catch(e){p={...(R.pay||{}),ver,err:e.message}}
  R.payBusy=false;if(tok!==R.tok)return;R.pay=p;if(['ledger','dash'].includes(UI.view)&&!$('#modal').innerHTML)rerender();
}
// مؤقت قفل حساب المطاعم: كل يوم 1:30 الظهر بتوقيت السعودية (10:30 UTC)
function lockCd(){const at=Math.floor((Date.now()-378e5)/864e5)*864e5+378e5+864e5,today=new Date(at).toDateString()===new Date().toDateString();return `<div class="lock-cd"><span>إغلاق حساب ${today?'اليوم':'الغد'} · 1:30 الظهر</span><b class="mono" data-cd="${at}" data-end="تم الإغلاق">${fmtCD(at-Date.now())}</b></div>`}
function vPayouts(){
  if(!R.pay||R.pay.ver!==R.ver)loadPay();
  const p=R.pay,top=t=>`<div class="page-head"><div><h1>مستحقات المطاعم</h1></div>${t>0?`<b class="mono" style="font-size:22px;color:var(--pri)">${money(t)}</b>`:''}</div>${moneySeg()}`;
  if(!p||!p.rests)return top(0)+`<div class="card"><div class="empty" style="padding:44px 16px">${p?`${esc(p.err)}<button class="btn btn-ghost mt16" data-a="payLoad">حاول مرة أخرى</button>`:'<span class="spin"></span>'}</div></div>`;
  const row=(l,v)=>`<div class="sumrow"><span>${l}</span><b class="mono">${money(v)}</b></div>`;
  return `${top(r2(Object.values(p.rests).reduce((a,x)=>a+Math.max(0,x.due),0)))}
  <p class="small muted" style="margin-bottom:12px">مغلق حتى <b>${fmtDT(p.cut)}</b>. ما يُدفع بعد ذلك يُضاف في <b>${fmtDT(p.nextCut)}</b>.</p><section class="panel lock-p">${lockCd()}</section>
  <div class="po-grid">${Object.entries(p.rests).map(([k,x])=>`<section class="card"><div class="row" style="gap:12px">${rlogo(k,44)}<b class="grow"><bdi>${REST[k].name}</bdi></b>${x.due>0?'<span class="chip danger">يجب تحويلها</span>':x.done?'<span class="chip good">تم التحويل</span>':''}</div>
   <div class="mt12"><div class="sumrow total" style="border-top:0"><span>${x.due<0?'يُخصم من الحساب القادم':'المطلوب الآن'}</span><b class="mono">${money(Math.abs(x.due))}</b></div>${x.due>0&&x.last?`<p class="tiny muted">آخر فاتورة: ${fmtDT(x.last)}</p>`:''}</div>
   ${x.due>0?`<div class="row mt12" style="gap:8px;margin-bottom:12px"><button class="btn btn-pri grow" data-a="payout" data-v="${k}">تم التحويل</button><button class="btn btn-ghost" data-a="payInv" data-v="${k}">الفواتير</button></div>`:''}
   ${row('يُضاف في '+fmtDT(p.nextCut),x.next)}${row('المحوّل سابقاً',x.paid)}${x.next?`<button class="link small mt8" data-a="payInv" data-v="${k}|next">فواتير المبلغ القادم</button>`:''}</section>`).join('')}</div>
  ${p.list.length?`<div class="card mt16"><div class="card-head"><h3>التحويلات</h3></div>${p.list.map(x=>`<div class="sess"><div class="grow"><b class="small"><bdi>${REST[x.rest]?REST[x.rest].name:''}</bdi></b><div class="tiny muted">حساب ${fmtDT(x.cut)}</div><div class="tiny muted">تم التحويل في ${fmtDT(x.at)}</div><button class="link small" data-a="payInv" data-id="${x.id}">الفواتير</button></div><b class="mono">${money(x.amount)}</b>${x.last?`<button class="btn btn-ghost btn-sm" data-a="payoutUndo" data-id="${x.id}">حذف</button>`:''}</div>`).join('')}</div>`:''}`;
}
// صفحة المشرف: حسابات المنصة. المطاعم تبقى على لوحتها
const restDash=VIEWS.dash;
// الفترة مشتركة بين المالية والفواتير
function finRange(title,sub=''){
  const per=UI.dPer||30,q=per==='r'?rngOf('dash').on:null,ms=(d,t)=>Date.parse(d+'T'+t+'+03:00'),back=n=>{const d=new Date();d.setDate(d.getDate()-n);return iso(d)};
  const from=q?ms(q.d1,q.t1+':00'):ms(back(per-1),'00:00:00'),to=q?ms(q.d2,q.t2+':59.999'):ms(todayISO(),'23:59:59.999');
  return {q:`from=${from}&to=${to}`,top:`<div class="page-head"><div>${title}<p class="muted small">${q?`${fmtDate(q.d1)} ${fmtTime(from)} ← ${fmtDate(q.d2)} ${fmtTime(to)}`:sub}</p></div>
    <div class="seg">${[[1,'اليوم'],[7,'7 أيام'],[30,'30 يوم'],['r','تحديد']].map(([v,l])=>`<button class="${per===v?'on':''}" data-a="dPer" data-v="${v}">${l}</button>`).join('')}</div></div>${per==='r'?rngForm('dash'):''}`};
}
const invN=n=>plural(n,'فاتورة واحدة','فاتورتان',n>10?'فاتورة':'فواتير');
VIEWS.dash=u=>{
  if(!u.admin)return restDash(u);
  if(!R.pay||R.pay.ver!==R.ver)loadPay();
  const {q,top}=finRange('<h1>المالية</h1>',fmtDate(todayISO())),x=getReport('dash','/accounts?'+q);if(!x||!x.rests)return top+rngWait(x);
  const P=Object.values((R.pay||{}).rests||{}),tot=f=>r2(P.reduce((a,y)=>a+f(y),0)),ready=P.length>0,due=tot(y=>Math.max(0,y.due)),next=tot(y=>y.next+Math.min(0,y.due));
  const kpi=(l,v,s)=>`<div class="kpi"><span>${l}</span><b class="mono">${v}</b><small>${s}</small></div>`,row=(l,v,s='',c='')=>`<div class="sumrow ${c}"><span>${l}${s?` <small class="muted">${s}</small>`:''}</span><b>${v}</b></div>`,less=v=>'− '+money(v);
  return `${top}
  <section class="panel dash-top"><div><span>دخلك من رسوم الخدمة</span><b class="mono big">${x.mine.toFixed(2)}</b><small>ر.س</small></div>${lockCd()}</section>
  <div class="kpis k5">${kpi('عمليات الدفع',x.n,'')}${kpi('دفع الطلاب',x.paid.toFixed(2),'ر.س')}${kpi('المستحق للمطاعم الآن',ready?due.toFixed(2):'—',next>0?`و${next.toFixed(2)} تُضاف في ${fmtDT(R.pay.nextCut)}`:'ر.س')}${kpi('المستحق لزيرو',x.zero.toFixed(2),'دفعها الطالب مع طلبه')}${kpi('المدفوع للمطاعم',ready?tot(y=>y.paid).toFixed(2):'—','منذ البداية')}</div>
  <div class="grid-main"><div class="col-main"><section class="card"><div class="card-head"><h3>المطاعم</h3><button class="link small" data-a="nav" data-v="ledger">المستحقات</button></div>${Object.keys(REST).map(k=>{const y=x.rests[k];return `<button class="sess inv-row" data-a="invRest" data-v="${k}">${rlogo(k,40)}<span class="grow"><b class="small"><bdi>${REST[k].name}</bdi></b><span class="tiny muted">${y?invN(y.n):'لا توجد فواتير'}</span></span><b class="mono">${money(y?y.t:0)}</b>${ic('chevL',16)}</button>`}).join('')}</section></div>
   <aside class="col-side"><section class="card"><div class="card-head"><h3>توزيع المبالغ</h3></div>${row('دفع الطلاب',money(x.paid))}${row('للمطاعم',less(x.food),'سعر الطعام كاملاً')}${row('لزيرو',less(x.zero))}${x.back?row('يُعاد للطلاب',less(x.back),'طلبات ملغية'):''}${row('لك',money(x.mine),'','total')}</section></aside></div>`;
};
/* ---------- الدردشة ---------- */
// الطالب: محادثة لكل مطعم. المطعم: محادثة لكل طالب. الإدارة تقرأ فقط
const chatKey=x=>x.userId+'|'+x.rest,chatMine=x=>x.byRest===!!me().rest;
const unreadOf=k=>me().admin?0:(R.msgs||[]).filter(x=>chatKey(x)===k&&!chatMine(x)&&!x.read).length;
function chatBox(k,title){
  const l=(R.msgs||[]).filter(x=>chatKey(x)===k),n=unreadOf(k),ro=me().admin;let day='';
  if(n&&R.reading!==k+n&&!document.hidden){R.reading=k+n;const [user,rest]=k.split('|');api('/chat/read',{user,rest}).then(()=>pull(),()=>{}).then(()=>{R.reading=''})}
  return `<div class="page-head"><div class="row" style="gap:12px"><button class="icon-btn" data-a="chatBack" aria-label="رجوع">${ic('chevR',18)}</button>${title}</div></div>
  <section class="card chat"><div class="chat-l">${l.map(x=>{const d=iso(new Date(x.at)),h=d!==day?`<span class="chat-d">${fmtDate(d)}</span>`:'';day=d;return `${h}<div class="msg ${(ro?x.byRest:chatMine(x))?'me':''}">${esc(x.text)}<small>${fmtTime(x.at)}</small></div>`}).join('')||'<div class="empty">اكتب رسالتك، وسيصلك الرد هنا.</div>'}</div>
  ${ro?'':`<div class="chat-in"><textarea class="inp" id="chat-t" rows="1" maxlength="500" placeholder="اكتب رسالتك" aria-label="رسالتك">${esc((R.draft||{})[k]||'')}</textarea><button class="btn btn-pri" data-a="chatSend" data-v="${k}">إرسال</button></div>`}</section>`;
}
function chatList(l){
  const m=new Map();l.forEach(x=>m.set(chatKey(x),x));
  return [...m].sort((a,b)=>b[1].at-a[1].at).map(([k,x])=>{const n=unreadOf(k),st=me().role==='student';return `<button class="sess inv-row" data-a="chatOpen" data-v="${st?x.rest:k}">${me().rest?'':rlogo(x.rest,40)}<span class="grow"><b class="small">${st?`<bdi>${REST[x.rest].name}</bdi>`:esc(x.userName)}</b><span class="tiny muted">${esc(x.text.slice(0,70))}</span><span class="tiny muted">${fmtDT(x.at)}</span></span>${n?`<span class="chip danger">${n}</span>`:''}${ic('chevL',16)}</button>`}).join('');
}
restTalk=(u,k)=>{const n=u.guest?0:unreadOf(u.id+'|'+k);return `<div class="sec-h"><h2>تواصل معنا</h2></div><div class="talk"><button class="card" data-a="chatOpen" data-v="${k}">${ic('chat',24)}<b>الدردشة مع <bdi>${REST[k].name}</bdi>${n?` <span class="chip danger">${n}</span>`:''}</b><span class="small muted">اسأل المطعم عن طلبك</span></button><button class="card" data-a="complain" data-v="${k}">${ic('alert',24)}<b>رفع شكوى</b><span class="small muted">تصل إلى إدارة End Cook</span></button></div>`};
VIEWS.chat=u=>{const k=REST[UI.rest]?UI.rest:Object.keys(REST)[0];return chatBox(u.id+'|'+k,`${rlogo(k,44)}<h1><bdi>${REST[k].name}</bdi></h1>`)};
const chatHead=x=>`<div><h1>${esc(x.userName)}</h1><p class="small muted"><bdi class="mono">${x.studentNo}</bdi>${me().rest?'':` · <bdi>${REST[x.rest].name}</bdi>`}</p></div>`;
VIEWS.chats=()=>{
  const x=UI.chat&&(R.msgs||[]).find(y=>chatKey(y)===UI.chat);if(x)return chatBox(UI.chat,chatHead(x));
  return `<div class="page-head"><div><h1>المحادثات</h1></div></div><section class="card">${chatList(R.msgs||[])||'<div class="empty" style="padding:44px 16px">لا توجد محادثات.</div>'}</section>`;
};
document.addEventListener('change',e=>{if(e.target.id==='tk-order')$('#tk-bw').hidden=!e.target.value});
document.addEventListener('input',e=>{if(e.target.id==='chat-t'){const k=$('[data-a=chatSend]').dataset.v;(R.draft=R.draft||{})[k]=e.target.value}});
document.addEventListener('keydown',e=>{if(e.target.id==='chat-t'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&matchMedia('(pointer:fine)').matches){e.preventDefault();$('[data-a=chatSend]').click()}});
NAV_AR.invoices='الفواتير';NAV_AR.help='المساعدة';NAV_AR.tickets='الشكاوى';
/* ---------- الشكاوى والاسترداد ---------- */
const TK={complaint:['شكوى','warn'],refund:['استرداد المبلغ','danger']},TS={open:['قيد المراجعة','warn'],done:['تم الرد','good'],accepted:['مقبول','good'],rejected:['مرفوض','danger']};
const tkName=x=>x.kind==='complaint'&&x.order?'مشكلة في طلب':TK[x.kind][0];
const tixOrder=o=>o?`<div class="small muted mt8"><bdi>${REST[o.rest]?REST[o.rest].name:''}</bdi> · ${o.items.map(i=>`${esc(i.name)} ×${i.qty}`).join('، ')} · ${fmtDate(o.date)} · <b class="mono">${money(o.total)}</b> · <bdi class="mono" dir="ltr">${o.id}</bdi></div>`:'';
VIEWS.help=()=>`<div class="page-head"><div><h1>المساعدة</h1></div></div>
  <section class="card" style="margin-bottom:16px"><div class="card-head"><h3>تواصل مع المطعم</h3></div>${OPEN.map(k=>{const key=me().id+'|'+k,x=(R.msgs||[]).filter(y=>chatKey(y)===key).pop(),n=unreadOf(key);return `<button class="sess inv-row" data-a="chatOpen" data-v="${k}">${rlogo(k,44)}<span class="grow"><b class="small"><bdi>${REST[k].name}</bdi></b><span class="tiny muted">${x?esc(x.text.slice(0,70)):'ابدأ المحادثة'}</span></span>${n?`<span class="chip danger">${n}</span>`:''}${ic('chevL',16)}</button>`}).join('')}</section>
  <button class="card help-c" data-a="helpNew" data-v="complaint">${ic('alert',24)}<span class="grow"><b>رفع شكوى</b><small class="muted">تصل إلى إدارة End Cook</small></span>${ic('chevL',16)}</button>
  ${(R.tix||[]).length?`<section class="card"><div class="card-head"><h3>رسائلك</h3></div>${R.tix.map(x=>`<div class="tix"><div class="row between"><b class="small">${tkName(x)}</b><span class="chip ${TS[x.status][1]}">${TS[x.status][0]}</span></div>${tixOrder(x.order)}<p class="tix-t small">${esc(x.text)}</p><p class="tiny muted mt8">${fmtDT(x.at)}</p>${x.status==='accepted'?`<div class="tix-r small">سيُعاد إليك ${money(x.order.total)}.${x.reply?'\n'+esc(x.reply):''}</div>`:x.reply?`<div class="tix-r small"><b>الرد:</b> ${esc(x.reply)}</div>`:''}</div>`).join('')}</section>`:''}`;
VIEWS.tickets=()=>{
  const cx=UI.tixOld==='chat'&&UI.chat&&(R.msgs||[]).find(y=>chatKey(y)===UI.chat);if(cx)return chatBox(UI.chat,chatHead(cx));
  const talk=UI.tixOld==='chat',old=UI.tixOld?1:0,l=(R.tix||[]).filter(x=>(x.status!=='open')==old);
  return `<div class="page-head"><div><h1>الشكاوى</h1></div><div class="seg">${[['','الجديدة'],['1','المنتهية'],['chat','المحادثات']].map(([v,n])=>`<button class="${(UI.tixOld||'')===v?'on':''}" data-a="tixTab" data-v="${v}">${n}${!v&&UI.tix?` (${UI.tix})`:''}</button>`).join('')}</div></div>
  ${talk?`<section class="card">${chatList(R.msgs||[])||'<div class="empty" style="padding:44px 16px">لا توجد محادثات.</div>'}</section>`:`<section class="card">${l.map(x=>`<div class="tix"><div class="row between"><div class="row" style="gap:8px;flex-wrap:wrap"><span class="chip ${TK[x.kind][1]}">${tkName(x)}</span><b>${esc(x.userName)}</b></div>${x.status==='open'?`<span class="tiny muted">${fmtDT(x.at)}</span>`:`<span class="chip ${TS[x.status][1]}">${TS[x.status][0]}</span>`}</div>
   <p class="tiny muted mt8"><bdi class="mono" dir="ltr">${x.studentNo}</bdi> · <bdi class="mono" dir="ltr">${esc(x.contact)}</bdi>${x.rest?` · عن <bdi>${REST[x.rest].name}</bdi>`:''}</p>${tixOrder(x.order)}${x.order?`<p class="tiny muted mt8">حالة الطلب: ${STATUS[x.order.status].ar}</p>`:''}<p class="tix-t">${esc(x.text)}</p>
   ${x.status!=='open'?x.reply?`<div class="tix-r small"><b>الرد:</b> ${esc(x.reply)}</div>`:'':`<div class="row mt12" style="gap:8px">${x.kind==='refund'?`<button class="btn btn-pri btn-sm" data-a="tixYes" data-id="${x.id}">قبول الاسترداد</button><button class="btn btn-ghost btn-sm" data-a="tixReply" data-id="${x.id}">رفض</button>`:`<button class="btn btn-pri btn-sm" data-a="tixReply" data-id="${x.id}">رد</button>`}</div>`}</div>`).join('')||`<div class="empty" style="padding:44px 16px">${old?'لا توجد رسائل منتهية.':'لا توجد شكاوى جديدة.'}</div>`}</section>`}`;
};
const invGone=x=>x.days.every(d=>d.s==='cancelled');
VIEWS.invoices=()=>{
  const k=REST[UI.inv]?UI.inv:'';
  if(!k){
    const {q,top}=finRange('<h1>الفواتير</h1>',fmtDate(todayISO())),x=getReport('invoices','/invoices?'+q);if(!x||!x.rests)return top+rngWait(x);
    return `${top}<div class="po-grid">${Object.keys(REST).map(k=>{const y=x.rests[k]||{n:0,t:0,gone:0};return `<button class="card inv-card" data-a="invRest" data-v="${k}"><span class="row" style="gap:12px">${rlogo(k,44)}<b class="grow"><bdi>${REST[k].name}</bdi></b>${ic('chevL',18)}</span><span class="inv-n"><b class="mono">${y.n}</b> ${y.n===1?'فاتورة':y.n===2?'فاتورتان':y.n>2&&y.n<11?'فواتير':'فاتورة'}</span><span class="row between small"><span class="muted">${y.gone?`و${y.gone} ملغية`:'المبلغ'}</span><b class="mono">${money(y.t)}</b></span></button>`}).join('')}</div>`;
  }
  const {q,top}=finRange(`<div class="row" style="gap:12px"><button class="icon-btn" data-a="invRest" data-v="" aria-label="رجوع">${ic('chevR',18)}</button>${rlogo(k,44)}<h1><bdi>${REST[k].name}</bdi></h1></div>`),x=getReport('invoices',`/invoices?${q}&rest=${k}`);if(!x||!x.list)return top+rngWait(x);
  const ok=x.list.filter(p=>!invGone(p));
  return `${top}<section class="card"><div class="card-head"><h3>${ok.length?invN(ok.length):'الفواتير'}</h3><b class="mono">${money(r2(x.list.reduce((a,p)=>a+p.total,0)))}</b></div>
   ${x.list.map(p=>`<button class="sess inv-row" data-a="invOpen" data-id="${p.id}"><span class="grow"><b class="small">${esc(p.name)}</b><span class="tiny muted">${p.items.map(i=>`${esc(i.name)} ×${i.qty}`).join('، ')}</span><span class="tiny muted">${fmtDT(p.at)}${p.days.length>1?' · '+plural(p.days.length,'يوم','يومان',p.days.length>10?'يوم':'أيام'):''}</span></span>${invGone(p)?'<span class="chip danger">ملغية</span>':`<b class="mono">${money(p.total)}</b>`}${ic('chevL',16)}</button>`).join('')||'<div class="empty" style="padding:44px 16px">لا توجد فواتير في هذه الفترة.</div>'}${x.list.length===500?'<p class="tiny muted mt8">أحدث 500 فاتورة. اختر فترة أقصر لعرض البقية.</p>':''}</section>`;
};
VIEWS.ledger=function(){
  if(me().admin&&!UI.money)return vPayouts();
  const due=Object.values(S.users).filter(x=>x.role==='student'&&x.wallet>0).sort((a,b)=>b.wallet-a.wallet),l=R.ledger;
  return `<div class="page-head"><div><h1>المرتجعات</h1></div>${due.length?`<b class="mono" style="font-size:22px;color:var(--pri)">${money(due.reduce((a,x)=>a+x.wallet,0))}</b>`:''}</div>${moneySeg()}
  <div class="card">${due.map(x=>`<div class="sess"><div class="grow"><b>${esc(x.name)}</b><div class="tiny muted mono">${x.studentNo}</div></div><b class="mono">${money(x.wallet)}</b><button class="btn btn-pri btn-sm" data-a="refund" data-id="${x.id}">تمت الإعادة</button></div>`).join('')||'<div class="empty" style="padding:44px 16px"><b style="color:var(--text)">لا توجد مبالغ مستحقة للطلاب</b></div>'}</div>
  ${l.length?`<div class="card mt16"><div class="card-head"><h3>أُعيد</h3></div>${l.map(x=>`<div class="sess"><div class="grow"><b class="small">${esc(x.userName)}</b><div class="tiny muted">${fmtDT(x.at)} · ${esc(x.by)}</div></div><b class="mono">${money(-x.amount)}</b></div>`).join('')}</div>`:''}`;
};
VIEWS.students=function(){
  const all=Object.values(S.users).filter(x=>x.role==='student').sort((a,b)=>(b.status==='pending')-(a.status==='pending')||a.name.localeCompare(b.name,'ar'));
  const q=toEn(UI.stq||'').trim().toLowerCase();const list=(q?all.filter(x=>[x.name,x.studentNo,x.identifier,x.nid].some(v=>String(v||'').toLowerCase().includes(q))):all);
  const wait=all.filter(x=>x.status==='pending').length,ST={pending:'<span class="chip warn">ينتظر التفعيل</span>',active:'<span class="chip good">مفعّل</span>',blocked:'<span class="chip danger">موقوف</span>'};
  return `<div class="page-head"><div><h1>الطلاب</h1><p class="muted">${wait?`${plural(wait,'طالب واحد ينتظر','طالبان ينتظران',wait>10?'طالب ينتظرون':'طلاب ينتظرون')} التفعيل`:''}</p></div>
   <button class="btn btn-pri" data-a="stuForm">${ic('plus',16,2.4)} إضافة طالب</button></div>
  <div class="card"><div class="row between" style="flex-wrap:wrap;gap:12px"><input class="inp" id="stq" style="max-width:360px" placeholder="ابحث بالاسم أو الرقم المدرسي أو الجوال" value="${esc(UI.stq||'')}"><span class="chip">${all.length} طالب</span></div>
  ${list.length?`<div class="tbl-wrap mt16"><table class="tbl" style="min-width:820px"><thead><tr><th>اسم الطالب</th><th></th><th>رقم الهوية</th><th>الحالة</th><th>الجوال أو البريد</th></tr></thead><tbody>
  ${list.slice(0,200).map(x=>`<tr><td><b>${esc(x.name)}</b><div class="tiny muted mono">${x.studentNo}</div></td>
   <td style="white-space:nowrap">${x.status==='active'?'':`<button class="btn btn-green btn-sm" data-a="stuStatus" data-id="${x.id}" data-v="active">تفعيل</button>`} <button class="btn btn-ghost btn-sm" data-a="stuForm" data-id="${x.id}">تعديل</button></td>
   <td><bdi class="mono" dir="ltr">${UI.nidShow===x.id?UI.nidFull:x.nid}</bdi> <button class="link tiny" data-a="nidShow" data-id="${x.id}">${UI.nidShow===x.id?'إخفاء':'إظهار'}</button></td>
   <td>${ST[x.status]}</td><td class="mono"><bdi dir="ltr">${esc(x.identifier)}</bdi></td></tr>`).join('')}</tbody></table></div>${list.length>200?'<p class="tiny muted mt12">أول 200 طالب. استخدم البحث لعرض البقية.</p>':''}`
  :`<div class="empty" style="padding:44px 16px"><div class="ei">🎒</div><b style="color:var(--text)">${all.length?'لا توجد نتائج لهذا البحث':'لا يوجد طلاب مسجّلون'}</b></div>`}</div>`;
};

/* ---------- dialogs ---------- */
const head=t=>`<div class="row between"><h3 style="font-size:18px">${t}</h3><button data-a="closeModal" aria-label="إغلاق">${ic('x',18)}</button></div>`;
const IDL=()=>R.mail?'البريد الإلكتروني':'رقم الجوال أو البريد الإلكتروني';
const newIdent=q=>{const id=normIdent($(q).value);if(id&&(!R.mail||id.kind==='email'))return id;mErr(R.mail?'اكتب بريداً إلكترونياً صحيحاً.':'اكتب رقم جوال (05XXXXXXXX) أو بريداً إلكترونياً صحيحاً.');return null};
const errBox=()=>`<div id="m-err"></div>`;
const mErr=m=>{const e=$('#m-err');if(e)e.innerHTML=`<div class="err mt12">${ic('alert',16)}${esc(m)}</div>`;else toast(esc(m),'error',5000)};
async function submit(path,body,ok){
  if(acting)return null;acting=true;const b=$('#m-ok');if(b)b.disabled=true;
  try{const d=await api(path,body);closeModal();await pull(true);if(ok)toast(ok);return d}
  catch(e){mErr(e.message);if(b)b.disabled=false;return null}
  finally{acting=false}
}
function emSheet(){modal(`${head('الدخول بالبريد الإلكتروني')}${R.em?`<p class="small muted mt8">أرسلنا الرمز إلى <bdi class="mono" dir="ltr">${esc(R.em)}</bdi></p><div class="mt16">${codeField('em-otp')}</div>${errBox()}<button class="btn btn-pri w100 mt16" id="m-ok" data-a="emSave">تأكيد</button><button class="link small mt12" id="em-again" data-a="emSend">إعادة الإرسال</button>`
  :`<div class="field mt16"><label for="em-mail">البريد الإلكتروني</label><input class="inp mono" id="em-mail" type="email" inputmode="email" autocomplete="email" ${LTR}></div>${errBox()}<button class="btn btn-pri w100 mt16" id="m-ok" data-a="emSend">أرسل الرمز</button>`}`);tickAgain();$(R.em?'#em-otp':'#em-mail').focus()}
function pwModal(force){const has=force||me().hasPw;
  modal(`${force?'<h3 style="font-size:18px">اختر كلمة مرور جديدة</h3><p class="small muted mt8">دخلت بكلمة مرور مؤقتة. يجب تغييرها قبل المتابعة.</p>':head(has?'تغيير كلمة المرور':'إضافة كلمة مرور')}
   ${has?`<div class="field mt16"><label for="p-old">${force?'كلمة المرور المؤقتة':'كلمة المرور الحالية'}</label><input class="inp" id="p-old" type="password" ${LTR} autocomplete="current-password"></div>`:''}
   <div class="field mt12"><label for="p-new">كلمة المرور الجديدة (8 خانات أو أكثر)</label><input class="inp" id="p-new" type="password" ${LTR} autocomplete="new-password"></div>${errBox()}
   <button class="btn btn-pri w100 mt16" id="m-ok" data-a="pwSave">حفظ</button>${force?'<button class="btn btn-ghost w100 mt8" data-a="rOut">تسجيل الخروج</button>':''}`);
}
function showTemp(name,ident,pw){modal(`${head('كلمة المرور المؤقتة')}<p class="small muted mt8">كلمة مرور مؤقتة لـ ${esc(name)}. لن تظهر مرة أخرى، وسيُطلب تغييرها عند أول دخول.</p>
  <div class="card mt16" style="text-align:center"><div class="small muted mono"><bdi dir="ltr">${esc(ident)}</bdi></div><b class="mono" dir="ltr" style="font-size:28px;letter-spacing:.08em">${pw}</b></div>${R.mail?'<p class="small muted mt12">الدخول من: <bdi class="mono" dir="ltr">endcook.com/app.html#old</bdi></p>':''}<button class="btn btn-pri w100 mt16" data-a="closeModal">تم</button>`)}
stuSheet=function(){const f=UI.stu,u=S.users[f.id];return `${head(u?'تعديل بيانات الطالب':'إضافة طالب')}
  <div class="field mt16"><label for="st-name">اسم الطالب</label><input class="inp" id="st-name" value="${esc(f.name)}"></div>
  <div class="field mt12"><label for="st-nid">رقم الهوية أو الإقامة${u?' (اتركه فارغاً إذا لم يتغيّر)':''}</label><input class="inp mono" id="st-nid" ${LTR} inputmode="numeric" maxlength="10" placeholder="${u?u.nid:'1XXXXXXXXX'}"></div>
  ${u?'':`<div class="field mt12"><label for="st-ident">${IDL()}</label><input class="inp mono" id="st-ident" ${LTR}></div>`}${errBox()}
  <button class="btn btn-pri w100 mt16" id="m-ok" data-a="stuSave">حفظ</button>
  ${u?`<div class="row mt8">${R.mail?'':`<button class="btn btn-ghost btn-sm grow" data-a="pwReset" data-id="${u.id}">كلمة مرور جديدة</button>`}<button class="btn btn-danger btn-sm grow" data-a="stuStatus" data-id="${u.id}" data-v="${u.status==='blocked'?'active':'blocked'}">${u.status==='blocked'?'رفع الإيقاف':'إيقاف الحساب'}</button></div>`:''}`};

/* ---------- actions ---------- */
const oldNav=ACT.nav;ACT.nav=(t,id,v)=>{UI.nidShow='';UI.nidFull='';oldNav(t,id,v)};
const profile=fn=>{const u=me();fn(u);rerender();return act('/profile',{allergies:u.allergies,favs:u.favs})};
Object.assign(ACT,{
  rRetry:()=>{if(!R.tok)return ready();renderBoot();pull()},
  rRole:(t,id,v)=>{R.role=v;R.err='';renderAuth()},
  rMode:(t,id,v)=>{if(R.busy)return;R.mode=v;R.err='';R.f['r-otp']='';renderAuth()},
  rTab:(t,id,v)=>{if(R.busy)return;R.tab=v;R.err='';renderAuth()},
  rAgain:async()=>{if(R.busy)return;R.busy=true;R.err='';R.f['r-otp']='';renderAuth();try{await askCode(R.mailTo);R.busy=false;renderAuth();toast('أرسلنا رمزاً جديداً')}catch(e){authErr(e.message)}},
  rAuth:async()=>{
    if(R.busy)return;const f=R.f,mode=R.mode,name=(f['r-name']||'').trim(),pw=f['r-pw']||'',dev=device();let path,body;
    const tab=R.mode==='mail'?R.tab:'';
    if((['fresh','register','setup'].includes(mode)||tab==='new'||tab==='setup')&&name.length<3)return authErr('اكتب اسمك الكامل.');
    const n=['fresh','register'].includes(mode)||tab==='new'?normNid(f['r-nid']):'';if(n===null)return authErr(NID_ERR);
    if(tab==='setup'&&!f['r-code'])return authErr('اكتب رمز الإعداد.');
    if(mode==='mail'){const id=normIdent(f['r-mail']);if(!id||id.kind!=='email')return authErr('اكتب بريداً إلكترونياً صحيحاً.');R.mailTo=id.display}
    else if(mode==='code'){if(!/^\d{6}$/.test(f['r-otp']||''))return authErr('الرمز 6 أرقام.');path='/verify';body={ident:R.mailTo,code:f['r-otp'],device:dev}}
    else if(mode==='fresh'){path='/register';body={ident:R.mailTo,ticket:R.ticket,name,nid:n,device:dev}}
    else{
      const id=normIdent(f['r-ident']);if(!id)return authErr('اكتب رقم جوال (05XXXXXXXX) أو بريداً إلكترونياً صحيحاً.');
      if(mode!=='login'&&pw.length<8)return authErr(PW_ERR);if(!pw)return authErr('اكتب كلمة المرور.');
      path='/'+mode;body={ident:id.display,name,nid:n,code:f['r-code'],device:dev};
    }
    R.busy=true;R.err='';renderAuth();
    try{
      if(mode==='mail'){
        // رجع لنفس الإيميل قبل دقيقة؟ الرمز الأول ما زال صالح
        if(!(R.lastMail===R.mailTo&&R.nextMail>Date.now()))await askCode(R.mailTo);
        R.lastMail=R.mailTo;R.mode='code';R.f['r-otp']='';R.busy=false;return renderAuth();
      }
      if(mode!=='code'&&mode!=='fresh')body.pw=await stretch(body.ident,pw);
      const d=await api(path,body);
      if(d.fresh){
        R.lastMail='';R.f['r-otp']='';R.ticket=d.ticket;
        if(R.tab==='setup'){try{await signedIn(await api('/setup',{ident:R.mailTo,ticket:d.ticket,name,code:f['r-code'],device:dev}))}catch(e){R.mode='mail';authErr(e.message)}return}
        if(R.tab==='in'&&R.role==='staff'){R.mode='mail';return authErr('هذا البريد غير مضاف كحساب مطعم. اطلب من المدير إضافته.')}
        // الإيميل تأكد، فلو فيه خطأ بالبيانات يعدّلها بدون رمز جديد
        R.mode='fresh';if(R.tab==='in')return authErr('لا يوجد حساب بهذا البريد. أكمل بياناتك لإنشائه.');
        try{await signedIn(await api('/register',{ident:R.mailTo,ticket:d.ticket,name,nid:normNid(f['r-nid']),device:dev}))}catch(e){authErr(e.message)}return;
      }
      const had=mode==='code'&&R.tab!=='in';R.lastMail='';await signedIn(d);if(had)toast('لديك حساب بهذا البريد، وتم تسجيل دخولك إليه','info');
    }catch(e){if(mode==='code'){R.f['r-otp']='';if(e.status===410)R.lastMail=''}authErr(e.message)}
  },
  emForm:()=>{R.em='';R.f['em-mail']=R.f['em-otp']='';emSheet()},
  emSend:async()=>{const id=normIdent(R.em||$('#em-mail').value);if(!id||id.kind!=='email')return mErr('اكتب بريداً إلكترونياً صحيحاً.');if(acting)return;acting=true;try{await askCode(id.display);R.em=id.display;R.f['em-otp']='';emSheet()}catch(e){mErr(e.message)}finally{acting=false}},
  emSave:async()=>{const c=$('#em-otp').value;if(!/^\d{6}$/.test(c))return mErr('الرمز 6 أرقام.');submit('/email',{ident:R.em,code:c},'أصبح دخولك بالبريد الإلكتروني')},
  rOut:async()=>{const p=api('/logout',{}).catch(()=>{});await p;signedOut('');toast('تم تسجيل الخروج')},
  logout:()=>confirmBox('تسجيل الخروج؟','','تسجيل الخروج',()=>ACT.rOut()),
  endSession:(t,id)=>act('/session/end',{id},'تم إنهاء الجلسة'),
  readAll:()=>act('/notifs/read',{}),
  allergy:(t,id,v)=>profile(u=>{u.allergies=u.allergies.includes(v)?u.allergies.filter(x=>x!==v):[...u.allergies,v]}),
  fav:(t,id,v,e)=>{e&&e.stopPropagation&&e.stopPropagation();if(me().guest)return askLogin('');profile(u=>{u.favs=u.favs.includes(v)?u.favs.filter(x=>x!==v):[...u.favs,v]})},
  payCheck:()=>payCheck(true),
  invoice:(t,id)=>invoice(id),
  invSave:()=>window.print(),
  payGo:async()=>{
    if(UI.busy||!R.payReq)return;UI.busy=true;const btn=$('#m-ok');btn.disabled=true;btn.innerHTML='<span class="spin"></span>';
    try{const q=R.payReq,d=await api('/pay',q);setPaying({group:q.group,url:d.url,charge:d.charge,user:me().id,at:Date.now()});payWait();location.assign(d.url)}
    catch(e){mErr(e.message);btn.disabled=false;btn.textContent='حاول مرة أخرى'}
    finally{UI.busy=false}
  },
  saveName:()=>{},saveNid:()=>{},
  confirm:async()=>{
    if(me().guest)return askLogin('cart');
    if(UI.busy)return;const u=me(),c=getCart(u),P=priceCart(u,c);
    if(!P.lines.length||!P.dates.length||!UI.online){UI.cartErr=!P.lines.length?'السلة فارغة.':!P.dates.length?'اختر يوم الاستلام.':'الدفع متوقف حالياً.';return rerender()}
    const b={items:Object.fromEntries(P.lines.map(l=>[l.key,l.qty])),mode:'daily',dates:P.dates,...(SITE?{site:SITE}:{}),total:P.total};
    // نفس الطلب يحتفظ بنفس المعرّف عند إعادة المحاولة، فما يتكرر لو انقطع النت
    const sig=JSON.stringify(b);if(!R.pend||R.pend.sig!==sig)R.pend={sig,group:ref()};
    R.payReq={group:R.pend.group,...b};UI.cartErr='';payReview();
  },
  // المدفوع − طلبات أخرى في الدفعة − الرسوم (رسومنا ورسوم زيرو) = سعر الطعام اللي يرجّعه الخادم
  cancel:(t,id)=>{
    const o=S.orders.find(x=>x.id===id),fee=UI.pays[o.groupId]?.fee||0,all=r2(S.orders.filter(x=>x.groupId===o.groupId).reduce((a,x)=>a+x.total,0)),rest=r2(all-o.total);
    const row=(l,v,c='')=>`<div class="pay-row ${c}"><span>${l}</span><b>${v}</b></div>`;
    confirmCb=()=>act('/orders/cancel',{id},'تم إلغاء الطلب');
    modal(`${head('إلغاء الطلب؟')}<p class="small muted mt8"><bdi>${REST[orderRest(o)].name}</bdi> · ${fmtDate(o.date)}</p>
     <div class="mt16">${row('المبلغ المدفوع',money(r2(all+fee)))}${rest>0?row('طلبات أخرى في الدفعة نفسها','− '+money(rest)):''}${row('<b style="font-family:inherit">يُعاد إليك</b>',money(o.total))}${fee?row('يُخصم',money(fee)):''}</div>
     ${fee?'<p class="tiny muted mt12">المبلغ المخصوم رسوم إدارية لا تُسترد.</p>':''}
     <div class="row mt24"><button class="btn btn-danger grow" data-a="confirmYes">إلغاء الطلب</button><button class="btn btn-ghost grow" data-a="closeModal">تراجع</button></div>`);
  },
  rateSend:async()=>{const r=UI.rate;r.text=($('#rate-text')||{}).value||'';if(!r.stars)return;closeModal();act('/orders/rate',{id:r.id,stars:r.stars,text:r.text},'شكراً على تقييمك')},
  adv:async(t,id,v)=>{const d=await act('/orders/status',{ids:[id],to:v});if(d)toast(d.done?{preparing:'بدأ التحضير',ready:'الطلب جاهز، وتم إشعار الطالب',delivered:'تم تأكيد التسليم ✓'}[v]:'تغيّرت حالة الطلب، تم التحديث',d.done?'success':'error')},
  pickGive:async(t,id)=>{const o=S.orders.find(x=>x.id===id);if(await submit('/orders/pick',{id,code:o.code}))pickDone(o)},
  batch:async(t,id,v)=>{const [d]=v.split('|');const ids=staffOrders().filter(o=>o.date===d&&o.status==='pending').map(o=>o.id);let n=0;for(let i=0;i<ids.length;i+=10){const r=await act('/orders/status',{ids:ids.slice(i,i+10),to:'preparing'});if(!r)break;n+=r.done}if(n)toast(`بدأ تحضير ${plural(n,'طلب واحد','طلبين',n>10?'طلب':'طلبات')}`)},
  pwForm:()=>pwModal(false),
  pwSave:async()=>{const has=!!$('#p-old'),o=has?$('#p-old').value:'',n=$('#p-new').value,id=me().identifier;if(has&&!o)return mErr('اكتب كلمة المرور الحالية.');if(n.length<8)return mErr(PW_ERR);submit('/password',{old:has?await stretch(id,o):'',pw:await stretch(id,n)},'تم حفظ كلمة المرور')},
  pwReset:(t,id)=>{const u=S.users[id];confirmBox('كلمة مرور جديدة؟',`سيتم تسجيل خروج ${esc(u.name)} من جميع الأجهزة، والدخول بكلمة مرور مؤقتة تسلّمها أنت.`,'إنشاء كلمة مرور مؤقتة',async()=>{const p=tempPw();if(await act('/reset',{id,pw:await stretch(u.identifier,p)}))showTemp(u.name,u.identifier,p)},false)},
  nidShow:async(t,id)=>{if(UI.nidShow===id){UI.nidShow='';UI.nidFull='';return rerender()}try{const d=await api('/students/nid',{id});UI.nidFull=d.nid;UI.nidShow=id;rerender()}catch(e){toast(esc(e.message),'error')}},
  stuForm:(t,id)=>{const u=S.users[id];UI.stu={id:u?id:'',name:u?u.name:''};modal(stuSheet());$('#st-name').focus()},
  stuSave:async()=>{
    const f=UI.stu,name=$('#st-name').value.trim(),raw=$('#st-nid').value.trim(),n=raw?normNid(raw):'';
    if(name.length<3)return mErr('اكتب اسم الطالب كاملاً.');if(n===null||(!f.id&&!n))return mErr(NID_ERR);
    if(f.id)return submit('/students/edit',{id:f.id,name,nid:n},'تم حفظ التعديل');
    const id=newIdent('#st-ident');if(!id)return;
    if(R.mail&&id.kind==='email')return submit('/students',{name,nid:n,ident:id.display},'تمت الإضافة. الدخول بالبريد الإلكتروني');
    const p=tempPw();if(await submit('/students',{name,nid:n,ident:id.display,pw:await stretch(id.display,p)}))showTemp(name,id.display,p);
  },
  stuStatus:(t,id,v)=>{const u=S.users[id],go=()=>act('/students/status',{id,status:v},v==='active'?'تم تفعيل الحساب':'تم إيقاف الحساب');if(v==='active'){closeModal();return go()}confirmBox('إيقاف الحساب؟',`لن يتمكن ${esc(u.name)} من الدخول أو الطلب.${u.wallet>0?` المبلغ المستحق ${money(u.wallet)} ولم يُعد بعد.`:''}`,'إيقاف',go)},
  refund:(t,id)=>{const u=S.users[id],key=ref();confirmBox('هل أُعيد المبلغ؟',`أكّد بعد إعادة ${money(u.wallet)} إلى ${esc(u.name)}.`,'نعم، تمت الإعادة',()=>act('/refund',{id,amount:u.wallet,ref:key},'تم التسجيل'),false)},
  moneyTab:(t,id,v)=>{UI.money=v;rerender()},
  chatOpen:(t,id,v)=>{
    if(me().role==='student'){UI.chatFrom=UI.view==='help'?'help':'rest';UI.rest=v;sessionStorage.setItem('ec.rest',v);if(me().guest)return askLogin('chat');ACT.nav(0,'','chat')}
    else{UI.chat=v;rerender()}
    window.scrollTo(0,document.body.scrollHeight);
  },
  chatBack:()=>{if(me().role==='student')return ACT.nav(0,'',UI.chatFrom||'rest');UI.chat='';rerender();window.scrollTo(0,0)},
  chatSend:async(t,id,v)=>{
    const b=$('#chat-t'),text=b.value.trim();if(!text)return b.focus();const [user,rest]=v.split('|');
    if(!R.sent||R.sent.k!==v||R.sent.text!==text)R.sent={k:v,text,ref:ref()}; // إعادة المحاولة بنفس المرجع ما تكرر الرسالة
    if(!await act('/chat',{ref:R.sent.ref,user,rest,text}))return;
    R.sent=null;(R.draft=R.draft||{})[v]='';const n=$('#chat-t');if(n){n.value='';n.focus()}window.scrollTo(0,document.body.scrollHeight);
  },
  complain:(t,id,v)=>{UI.rest=v;if(me().guest)return askLogin('rest');ACT.helpNew(t,id,'complaint',v)},
  helpNew:(t,id,v,about)=>{
    about=REST[about]?about:'';
    const l=S.orders.filter(o=>!about||orderRest(o)===about).slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,40);
    modal(`${head('رفع شكوى')}<div class="field mt16"><label for="tk-text">اكتب شكواك</label><textarea class="inp" id="tk-text" rows="4" maxlength="500"></textarea></div>
     ${l.length?`<div class="field mt12"><label for="tk-order">عن طلب معيّن؟ (اختياري)</label><select class="inp" id="tk-order"><option value="" selected>دون تحديد طلب</option>${l.map(o=>`<option value="${o.id}">${esc(REST[orderRest(o)].name)} · ${fmtDate(o.date)} · ${o.total.toFixed(2)} ر.س</option>`).join('')}</select></div><label class="tk-back" id="tk-bw" hidden><input type="checkbox" id="tk-back"><span><b>أريد استرداد المبلغ</b><small>اختياري. تُخصم الرسوم الإدارية من المبلغ.</small></span></label>`:''}${errBox()}<button class="btn btn-pri w100 mt16" id="m-ok" data-a="helpSend" data-rest="${about}" data-v="${v}" data-id="${ref()}">إرسال</button>`);
  },
  helpSend:(t,id,v)=>{
    const order=$('#tk-order')?.value||'',text=$('#tk-text').value.trim(),o=S.orders.find(x=>x.id===order);v=o&&$('#tk-back').checked?'refund':'complaint';
    if(v==='refund'&&o.status==='pending'&&canCancel(o))return ACT.cancel(t,order); // ما بدأ تجهيزه: يتلغي ويرجع مبلغه على طول
    if(text.length<3)return mErr('اكتب التفاصيل.');submit('/tickets',{ref:id,kind:v,order,text,rest:t.dataset.rest||''},'وصلتنا رسالتك');
  },
  tixTab:(t,id,v)=>{UI.tixOld=v;UI.chat='';rerender()},
  tixYes:(t,id)=>{const x=R.tix.find(y=>y.id===id);confirmBox('قبول الاسترداد؟',`يُعاد إلى ${esc(x.userName)} <b>${money(x.order.total)}</b>، ويُخصم من مستحقات <bdi>${REST[x.order.rest].name}</bdi>. بعد ذلك أعد المبلغ ثم اضغط «تمت الإعادة» في المرتجعات.`,'نعم، قبول',()=>act('/tickets/close',{id,to:'accepted'},'تم قبول الاسترداد، والمبلغ في المرتجعات'),false)},
  tixReply:(t,id)=>{const x=R.tix.find(y=>y.id===id),no=x.kind==='refund';modal(`${head(no?'رفض الاسترداد':'الرد على الشكوى')}<p class="small muted mt8">${esc(x.userName)}</p><div class="field mt12"><label for="tk-reply">${no?'سبب الرفض':'ردك'}</label><textarea class="inp" id="tk-reply" rows="4" maxlength="500"></textarea></div>${errBox()}<button class="btn btn-pri w100 mt16" id="m-ok" data-a="tixSend" data-id="${id}" data-v="${no?'rejected':'done'}">إرسال للطالب</button>`)},
  tixSend:(t,id,v)=>{const reply=$('#tk-reply').value.trim();if(reply.length<2)return mErr('اكتب الرد.');submit('/tickets/close',{id,to:v,reply},'وصل الرد للطالب')},
  invRest:(t,id,v)=>{UI.view='invoices';UI.inv=v;sessionStorage.setItem(K.view,'invoices');rerender();window.scrollTo(0,0)},
  invOpen:(t,id)=>{
    const p=((getReportLast('invoices')||{}).list||[]).find(x=>x.id===id);if(!p)return;const row=(l,v,c='')=>`<div class="sumrow ${c}"><span>${l}</span><b>${v}</b></div>`,n=p.days.length;
    modal(`${head(`فاتورة <bdi>${REST[UI.inv].name}</bdi>`)}<p class="tiny muted mt8"><bdi class="mono" dir="ltr">${p.id}</bdi> · ${fmtDT(p.at)}</p>
     <div class="inv-who mt12"><span class="tiny muted">الطالب</span><b>${esc(p.name)}</b><span class="tiny muted mono">${esc(p.no)}</span></div>
     <div class="lbl mt16">الطلب${n>1?` <span class="tiny muted">لكل يوم</span>`:''}</div>${p.items.map(i=>`<div class="sumrow"><span>${i.emoji} ${esc(i.name)} ×${i.qty}</span><b>${money(r2(i.price*i.qty))}</b></div>`).join('')}
     <div class="lbl mt16">الاستلام</div>${p.days.map(d=>`<div class="row between" style="padding:4px 0"><span class="small">${fmtDate(d.d)}</span><span class="chip ${STATUS[d.s].cls}">${STATUS[d.s].ar}</span></div>`).join('')}
     <div class="lbl mt16">المبلغ</div>${row('للمطعم'+(n>1?` (${plural(n,'يوم','يومان',n>10?'يوم':'أيام')})`:''),money(p.gross))}${p.other?row('مطاعم أخرى في الدفعة نفسها',money(p.other)):''}${row('رسومك',money(p.mine))}${row('رسوم زيرو',money(p.zero))}${row('دفع الطالب',money(p.paid),'total')}${p.gone?`<p class="small mt8" style="color:var(--red)">أُلغي منها ${money(p.gone)}، ويُعاد للطالب.</p>`:''}`);
  },
  payLoad:()=>{R.pay=null;rerender()},
  payout:(t,id,v)=>{const x=R.pay.rests[v],b={rest:v,amount:x.due,cut:R.pay.cut,ref:ref()};confirmBox('تم التحويل؟',`أكّد بعد تحويل <b>${money(x.due)}</b> إلى <bdi>${REST[v].name}</bdi> من حسابك البنكي. سيُغلق حساب ${fmtDT(b.cut)} بالكامل.`,'نعم، تم التحويل',()=>act('/payouts',b,'تم التحويل'),false)},
  payInv:async(t,id,v)=>{
    const old=id&&R.pay.list.find(y=>y.id===id),[k,nx]=old?[old.rest]:v.split('|'),top=head(`فواتير <bdi>${REST[k].name}</bdi>`),mark=R.inv={};
    modal(`${top}<div class="empty" style="padding:44px 16px"><span class="spin"></span></div>`);let d;
    try{d=await api('/payouts/orders?'+(old?'id='+encodeURIComponent(id):'rest='+k+(nx?'&next=1':'')))}catch(e){d={err:e.message}}
    if(R.inv!==mark||!$('#modal').innerHTML)return;
    if(d.err)return modal(`${top}<div class="err mt16">${ic('alert',16)}${esc(d.err)}</div>`);
    const l=d.list;
    modal(`${top}<p class="small muted mt8">${nx?'يُضاف في':'مغلق حتى'} ${fmtDT(d.to)}</p>
     ${l.length?`<div class="row between mt12"><b>${plural(d.n,'فاتورة واحدة','فاتورتان',d.n>10?'فاتورة':'فواتير')}</b><b class="mono">${money(l.length<d.n&&old?old.amount:l.length<d.n&&!nx?R.pay.rests[k].due:l.length<d.n?R.pay.rests[k].next:l.reduce((a,x)=>a+x.total,0))}</b></div>
     <div class="mt8">${l.map(x=>`<div class="sess"><div class="grow"><b class="small">${esc(x.name)}</b><div class="tiny muted"><bdi class="mono" dir="ltr">${x.id}</bdi> · ${fmtDT(x.at)}${x.days>1?` · ${plural(x.days,'يوم','يومان',x.days>10?'يوم':'أيام')}`:''}</div>${x.total<0?'<div class="tiny muted">أُلغي بعد الإغلاق، ويُخصم</div>':''}</div><b class="mono">${x.total<0?'− ':''}${money(Math.abs(x.total))}</b></div>`).join('')}</div>${d.n>l.length?`<p class="tiny muted mt8">أحدث ${l.length} فاتورة.</p>`:''}`:'<div class="empty" style="padding:44px 16px">لا توجد فواتير.</div>'}`);
  },
  payoutUndo:(t,id)=>{const x=R.pay.list.find(y=>y.id===id);confirmBox('حذف التحويل؟',`يُعاد ${money(x.amount)} إلى المبلغ المتبقي لـ <bdi>${REST[x.rest].name}</bdi>.`,'نعم، احذفه',()=>act('/payouts/undo',{id},'تم الحذف'))},
  staffForm:()=>{modal(`${head('إضافة حساب مطعم')}<div class="field mt16"><label for="sf-rest">المطعم</label><select class="inp" id="sf-rest"><option value="" disabled selected>اختر المطعم</option>${Object.entries(REST).map(([k,r])=>`<option value="${k}">${r.name}</option>`).join('')}<option value="all">مشرف عام (كل المطاعم والطلاب)</option></select></div><div class="field mt16"><label>الصلاحية</label>${lvPick()}</div><div class="field mt16"><label for="sf-name">الاسم الكامل</label><input class="inp" id="sf-name"></div><div class="field mt12"><label for="sf-ident">${IDL()}</label><input class="inp mono" id="sf-ident" ${LTR}></div>${errBox()}<button class="btn btn-pri w100 mt16" id="m-ok" data-a="staffSave">إضافة</button>`)},
  staffSave:async()=>{const pick=$('#sf-rest').value;if(!pick)return mErr('اختر المطعم.');const rest=pick==='all'?'':pick,level=rest?lvGet():'';if(rest&&!level)return mErr('اختر الصلاحية.');const name=$('#sf-name').value.trim(),id=name.length<3?mErr('اكتب الاسم الكامل.'):newIdent('#sf-ident');if(!id)return;if(R.mail&&id.kind==='email')return submit('/staff',{name,rest,level,ident:id.display},'تمت الإضافة. الدخول بالبريد الإلكتروني');const p=tempPw();if(await submit('/staff',{name,rest,level,ident:id.display,pw:await stretch(id.display,p)}))showTemp(name,id.display,p)},
  staffLevel:(t,id)=>{const x=S.users[id];modal(`${head('صلاحية الحساب')}<p class="small muted mt8">${esc(x.name)} · <bdi>${REST[x.rest].name}</bdi></p><div class="mt12">${lvPick(x.level)}</div>${errBox()}<button class="btn btn-pri w100 mt16" id="m-ok" data-a="staffLevelSave" data-id="${id}">حفظ</button>`)},
  staffLevelSave:(t,id)=>submit('/staff/level',{id,level:lvGet()},'تم تغيير الصلاحية'),
  staffStatus:(t,id,v)=>act('/staff/status',{id,status:v},v==='active'?'تم التفعيل':'تم الإيقاف')
});
// نافذة تغيير الكلمة المؤقتة إجبارية
const closeBg=ACT.closeModalBg;ACT.closeModalBg=(t,id,v,e)=>{if((me()||{}).mustChange)return;closeBg(t,id,v,e)};

// صفحة مفتوحة من قبل النشر تتحدث لحالها، إلا إذا كان المستخدم يكتب أو عنده نافذة مفتوحة أو يدفع
const pageVer=t=>(t.match(/remote\.js\?v=(\d+)/)||[])[1]||'',myVer=pageVer([...document.scripts].map(s=>s.src).join(' '));
let verAt=Date.now(),newVer='';
async function freshPage(){
  if(!newVer&&Date.now()-verAt>5*60000){verAt=Date.now();try{const v=pageVer(await (await fetch('app.html',{cache:'no-cache'})).text());if(v&&myVer&&+v>+myVer)newVer=v}catch(e){}}
  if(!newVer||sessionStorage.getItem('ec.fresh')===newVer)return;
  const a=document.activeElement;if($('#modal').innerHTML||acting||UI.auth||UI.view==='cart'||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))||Object.values(R.draft||{}).some(Boolean))return;
  sessionStorage.setItem('ec.fresh',newVer);location.reload();
}
setInterval(()=>{if(!document.hidden)freshPage()},15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)freshPage()});

// الزائر يشوف المنيو فوراً، والأكثر طلباً والتقييم يوصلون بعده
if(location.hash==='#new'||location.hash==='#login')R.tab=location.hash==='#new'?'new':'in';
if(location.hash==='#old')R.mode='login';
window.addEventListener('hashchange',()=>{if(location.hash==='#old'&&me().guest)location.reload()});
window.addEventListener('hashchange',()=>{if(wantsLogin(location.hash)&&me().guest){if(location.hash==='#setup')R.tab='setup';askLogin()}});
if(R.tok){renderBoot();pull().then(payBack)}else{
  render();
  if(!UI.auth)api('/').then(d=>{R.mail=!!d.email;if(R.mail&&location.hash!=='#old')R.mode='mail';R.pop=d.pop||{};R.ratings=d.ratings||{};if(me().guest&&!R.tok&&!UI.auth&&!$('#modal').innerHTML)rerender()}).catch(()=>{});
}
}
