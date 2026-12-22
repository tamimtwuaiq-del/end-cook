/* End Cook — الربط بالخادم. يشتغل فقط إذا كان EC_API في config.js معبّأ.
 * التطبيق يقرأ دائماً من S؛ هنا نعبّيها من الخادم ونستبدل الإجراءات المحلية بطلبات للخادم. */
'use strict';
if(API){
const TOK='ec.tok';
const R={tok:localStorage.getItem(TOK)||'',ver:'',ledger:[],pop:{},ratings:{},mode:localStorage.getItem('ec.known')||localStorage.getItem(TOK)?'login':'register',err:'',busy:false,f:{},off:false};

/* ---------- network ---------- */
async function api(path,body){
  let r;
  try{r=await fetch(API+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(R.tok?{Authorization:'Bearer '+R.tok}:{})},body:body?JSON.stringify(body):undefined})}
  catch(e){const x=new Error('ما فيه اتصال. تأكد من الإنترنت وجرّب مرة ثانية.');x.net=true;throw x}
  const d=await r.json().catch(()=>({}));
  if(!r.ok){if(r.status===401&&R.tok&&path!=='/login'){signedOut();}const x=new Error(d.error||'صار خطأ. جرّب بعد شوي.');x.status=r.status;throw x}
  return d;
}
function signedOut(msg='انتهت الجلسة، سجّل الدخول من جديد'){
  R.tok='';R.ver='';R.ledger=[];SID='';localStorage.removeItem(TOK);S.users={};S.orders=[];S.sessions={};S.notifs={};Object.assign(UI,{view:'',nidShow:'',nidFull:'',stq:'',pick:null,cartErr:''});closeModal();render();if(msg)toast(msg,'error');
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
      if(R.off){R.off=false;toast('رجع الاتصال','info')}
      if(d.same)return;
      const first=!S.sessions[SID],was=me();R.ver=d.ver;if(was&&(was.status!==d.me.status||was.wallet!==d.me.wallet))UI.cartErr='';R.ledger=d.ledger;R.pop=d.pop;R.ratings=d.ratings;
      S.users=Object.fromEntries([...d.users,d.me].map(u=>[u.id,u]));
      S.orders=d.me.role==='staff'?d.orders:d.orders.reverse();
      S.notifs={[target(d.me)]:d.notifs};
      SID=(d.sessions.find(x=>x.current)||{}).id||'';S.sessions=Object.fromEntries(d.sessions.map(x=>[x.id,{...x,userId:d.me.id}]));
      S.carts=LS.get(K.carts,{});
      if(first){seen=new Set(d.notifs.map(n=>n.id));if(!UI.view||(d.me.role==='staff')!==['queue','prep','students','ledger'].includes(UI.view)&&UI.view!=='account')UI.view=d.me.role==='staff'?'queue':'home';render()}
      else{checkNotifs();if(!$('#modal').innerHTML)rerender()}
      if(d.me.mustChange&&!$('#modal').innerHTML)pwModal(true);
    }catch(e){
      if(e.net){if(!R.off){R.off=true;toast('انقطع الاتصال. اللي تشوفه آخر نسخة محفوظة.','error',4500)}if(!S.sessions[SID])renderBoot(true)}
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
(function tick(){setTimeout(async()=>{if(!document.hidden&&R.tok)await pull();tick()},(me()||{}).role==='staff'?6000:20000)})();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pull()});

async function stretch(ident,pw){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveBits']);
  const b=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:210000,salt:new TextEncoder().encode('end-cook|'+ident)},k,256);
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
const tempPw=()=>{const A='abcdefghjkmnpqrstuvwxyz23456789';return Array.from({length:8},()=>A[rnd(A.length)]).join('')};
const ref=()=>(uid()+uid()).toLowerCase().replace(/[^a-z0-9]/g,'');
const PW_ERR='كلمة المرور لازم تكون 8 خانات أو أكثر.';

/* ---------- sign in ---------- */
function renderBoot(fail){
  $('#app').innerHTML=`<div class="auth"><div style="min-height:80vh;display:grid;place-items:center;text-align:center"><div>${logo('xl')}<p class="mt16 muted">${fail?'ما قدرنا نوصل للخادم.':'<span class="spin"></span> لحظة…'}</p>${fail?'<button class="btn btn-orange mt16" data-a="rRetry">جرّب مرة ثانية</button>':''}</div></div></div>`;
}
const fld=(id,label,attrs='',cls='')=>`<div class="field mt12"><label for="${id}">${label}</label><input class="inp ${cls}" id="${id}" value="${esc(R.f[id]||'')}" ${attrs}></div>`;
const LTR='dir="ltr" style="text-align:right"';
authForm=function(){
  const reg=R.mode==='register',set=R.mode==='setup';
  return `<h2>${reg?'حساب طالب جديد':set?'إعداد المشرف الأول':'تسجيل الدخول'}</h2>
  <p class="lead">${reg?'بعد التسجيل راجع البوفية ومعك هويتك عشان يفعّلون حسابك.':set?'هذه الخطوة مرة واحدة فقط، وتحتاج رمز الإعداد.':'للطلاب ومشرفي البوفية.'}</p>
  ${reg||set?fld('r-name','الاسم الكامل','autocomplete="name"'):''}
  ${fld('r-ident','رقم الجوال أو البريد المدرسي',`${LTR} autocomplete="username" placeholder="05XXXXXXXX"`,'mono')}
  ${reg?fld('r-nid','رقم الهوية أو الإقامة',`${LTR} inputmode="numeric" maxlength="10" autocomplete="off" placeholder="1XXXXXXXXX"`,'mono'):''}
  ${set?fld('r-code','رمز الإعداد',`${LTR} type="password" autocomplete="off"`,'mono'):''}
  ${fld('r-pw','كلمة المرور',`${LTR} type="password" autocomplete="${reg||set?'new-password':'current-password'}"`)}
  ${R.err?`<div class="err mt12">${ic('alert',16)}${esc(R.err)}</div>`:''}
  <button class="btn btn-orange btn-lg w100 mt16" data-a="rAuth" ${R.busy?'disabled':''}>${R.busy?'<span class="spin"></span> لحظة…':reg||set?'إنشاء الحساب':'دخول'}</button>
  <div class="row between mt16"><button class="link small" data-a="rMode" data-v="${reg||set?'login':'register'}">${reg||set?'عندي حساب':'حساب طالب جديد'}</button>
  ${reg||set?'':'<span class="tiny muted">نسيت كلمة المرور؟ راجع البوفية.</span>'}</div>`;
};
renderBanner=function(){$('#banner').classList.remove('show')};
if(location.hash==='#setup')R.mode='setup';
A.step='form';OTP=null;
document.addEventListener('input',e=>{if(/^r-/.test(e.target.id))R.f[e.target.id]=e.target.value});
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;const id=e.target.id||'';
  if(/^r-/.test(id)){e.preventDefault();ACT.rAuth()}else if(id==='w-amt'){e.preventDefault();ACT.walletSave()}else if(/^p-/.test(id)){e.preventDefault();ACT.pwSave()}
});
const authErr=m=>{R.err=m;R.busy=false;renderAuth()};

/* ---------- views ---------- */
popularity=function(){return R.pop};
restRating=function(k){const x=R.ratings[k];return x?{avg:x.sum/x.n,n:x.n}:null};
const KIND={topup:'شحن',withdraw:'سحب',order:'طلب',refund:'استرداد'};
const amt=n=>`<b class="mono" dir="ltr" style="color:var(--${n<0?'red':'green'})">${n<0?'−':'+'}${Math.abs(n).toFixed(2)}</b>`;
walletCard=function(u){return `<div class="card"><div class="card-head"><h3>${ic('wallet',18)} المحفظة</h3></div>
  <div class="row between"><span class="muted">الرصيد الحالي</span><b class="mono" style="font-size:26px;color:var(--orange)">${u.wallet.toFixed(2)} <span class="small">ر.س</span></b></div>
  <p class="small muted mt8">للشحن: ادفع للبوفية وأعطهم رقمك <b class="mono">${u.studentNo}</b>، ويوصلك الرصيد هنا.</p>
  ${R.ledger.length?`<div class="tbl-wrap mt12"><table class="tbl"><thead><tr><th>الحركة</th><th>المبلغ</th><th>الرصيد بعدها</th></tr></thead><tbody>${R.ledger.slice(0,10).map(l=>`<tr><td>${KIND[l.kind]}<div class="tiny muted">${fmtDT(l.at)}</div></td><td>${amt(l.amount)}</td><td class="mono">${l.balance==null?'':l.balance.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>`:''}</div>`};
accountExtra=function(u){
  const staff=u.admin?Object.values(S.users).filter(x=>x.role==='staff'):[];
  return `<div class="card"><div class="card-head"><h3>${ic('shield',18)} كلمة المرور</h3></div><button class="btn btn-ghost w100" data-a="pwForm">تغيير كلمة المرور</button></div>
  ${u.admin?`<div class="card"><div class="card-head"><h3>${ic('chef',18)} مشرفو البوفية</h3><button class="btn btn-orange btn-sm" data-a="staffForm">إضافة</button></div>
   ${staff.map(x=>`<div class="sess"><div class="grow"><b class="small">${esc(x.name)}</b>${x.admin?' <span class="chip good">مدير</span>':x.status==='blocked'?' <span class="chip danger">موقوف</span>':''}<div class="tiny muted mono">${esc(x.identifier)}</div></div>
     ${x.id===u.id||x.admin?'':`<button class="btn btn-ghost btn-sm" data-a="pwReset" data-id="${x.id}">كلمة مرور جديدة</button><button class="btn btn-ghost btn-sm" data-a="staffStatus" data-id="${x.id}" data-v="${x.status==='blocked'?'active':'blocked'}">${x.status==='blocked'?'تفعيل':'إيقاف'}</button>`}</div>`).join('')}</div>`:''}`;
};
const oldAccount=VIEWS.account;
VIEWS.account=u=>oldAccount(u).replace(/<div class="field mt16"><label for="acc-(name|nid)">[\s\S]*?<\/button><\/div><\/div>/g,'').replace('ويلزم التحقق برمز جديد','ويلزم تسجيل الدخول من جديد').replace(/بعد \d+ ساعة/,u.role==='staff'?'بعد 12 ساعة':'بعد 30 يوم');
const oldHome=VIEWS.home;
VIEWS.home=u=>oldHome(u).replace('<div class="home">',`<div class="home">${u.status==='active'?'':`<div class="card" style="border-color:var(--orange);margin-bottom:16px"><b>حسابك ينتظر التفعيل</b><p class="small muted mt8">راجع البوفية ومعك هويتك ورقمك <b class="mono">${u.studentNo}</b>. تقدر تتصفح المنيو وتجهّز سلتك لين يتفعّل.</p></div>`}`);

const oldTabs=tabsFor;
tabsFor=u=>{const t=oldTabs(u);if(u.role==='staff')t.splice(3,0,['ledger','wallet.log','wallet']);return t};
NAV_AR.ledger='الشحن';
VIEWS.ledger=function(){
  const l=R.ledger,t0=new Date();t0.setHours(0,0,0,0);const today=l.filter(x=>x.at>=t0.getTime());const sum=k=>today.filter(x=>x.kind===k).reduce((a,x)=>a+Math.abs(x.amount),0);
  return `<div class="page-head"><div><h1>سجل الشحن</h1><p class="muted">كل شحن أو سحب: لمين، وكم، ومتى، ومين سوّاه.</p></div></div>
  <div class="stats"><div class="card stat"><div class="sl">مشحون اليوم</div><div class="sv">${sum('topup').toFixed(2)}</div><div class="ss">ر.س</div></div><div class="card stat"><div class="sl">مسحوب اليوم</div><div class="sv">${sum('withdraw').toFixed(2)}</div><div class="ss">ر.س</div></div>
  <div class="card stat"><div class="sl">أرصدة الطلاب</div><div class="sv">${Object.values(S.users).filter(x=>x.role==='student').reduce((a,x)=>a+x.wallet,0).toFixed(2)}</div><div class="ss">ر.س محفوظة عند البوفية</div></div></div>
  <div class="card">${l.length?`<div class="tbl-wrap"><table class="tbl" style="min-width:620px"><thead><tr><th>الوقت</th><th>الطالب</th><th>الحركة</th><th>المبلغ</th><th>الرصيد بعدها</th><th>المشرف</th></tr></thead><tbody>
   ${l.map(x=>`<tr><td class="small">${fmtDT(x.at)}</td><td><b>${esc(x.userName)}</b><div class="tiny muted mono">${x.studentNo}</div></td><td>${KIND[x.kind]}</td><td>${amt(x.amount)}</td><td class="mono">${x.balance.toFixed(2)}</td><td>${esc(x.by)}</td></tr>`).join('')}</tbody></table></div>
   ${l.length>=200?'<p class="tiny muted mt12">آخر 200 حركة.</p>':''}`:'<div class="empty" style="padding:44px 16px"><div class="ei">💰</div><b style="color:var(--text)">ما فيه شحن للحين</b><p class="mt8">من صفحة الطلاب اضغط «شحن» عند اسم الطالب.</p></div>'}</div>`;
};
VIEWS.students=function(){
  const all=Object.values(S.users).filter(x=>x.role==='student').sort((a,b)=>(b.status==='pending')-(a.status==='pending')||a.name.localeCompare(b.name,'ar'));
  const q=toEn(UI.stq||'').trim().toLowerCase();const list=(q?all.filter(x=>[x.name,x.studentNo,x.identifier,x.nid].some(v=>String(v||'').toLowerCase().includes(q))):all);
  const wait=all.filter(x=>x.status==='pending').length,ST={pending:'<span class="chip warn">ينتظر التفعيل</span>',active:'<span class="chip good">مفعّل</span>',blocked:'<span class="chip danger">موقوف</span>'};
  return `<div class="page-head"><div><h1>الطلاب</h1><p class="muted">${wait?`${plural(wait,'طالب واحد ينتظر','طالبان ينتظران',wait>10?'طالب ينتظرون':'طلاب ينتظرون')} التفعيل. طابق الاسم والهوية قبل ما تفعّل.`:'الأسماء والهويات والأرصدة.'}</p></div>
   <button class="btn btn-orange" data-a="stuForm">${ic('plus',16,2.4)} إضافة طالب</button></div>
  <div class="card"><div class="row between" style="flex-wrap:wrap;gap:12px"><input class="inp" id="stq" style="max-width:360px" placeholder="ابحث بالاسم أو الرقم المدرسي أو الجوال" value="${esc(UI.stq||'')}"><span class="chip">${all.length} طالب</span></div>
  ${list.length?`<div class="tbl-wrap mt16"><table class="tbl" style="min-width:820px"><thead><tr><th>اسم الطالب</th><th></th><th>رقم الهوية</th><th>الرصيد</th><th>الحالة</th><th>الجوال أو البريد</th></tr></thead><tbody>
  ${list.slice(0,200).map(x=>`<tr><td><b>${esc(x.name)}</b><div class="tiny muted mono">${x.studentNo}</div></td>
   <td style="white-space:nowrap">${x.status==='active'?`<button class="btn btn-orange btn-sm" data-a="walletForm" data-id="${x.id}">شحن</button>`:`<button class="btn btn-green btn-sm" data-a="stuStatus" data-id="${x.id}" data-v="active">تفعيل</button>`} <button class="btn btn-ghost btn-sm" data-a="stuForm" data-id="${x.id}">تعديل</button></td>
   <td><bdi class="mono" dir="ltr">${UI.nidShow===x.id?UI.nidFull:x.nid}</bdi> <button class="link tiny" data-a="nidShow" data-id="${x.id}">${UI.nidShow===x.id?'إخفاء':'إظهار'}</button></td>
   <td class="mono"><b>${x.wallet.toFixed(2)}</b></td><td>${ST[x.status]}</td><td class="mono"><bdi dir="ltr">${esc(x.identifier)}</bdi></td></tr>`).join('')}</tbody></table></div>${list.length>200?'<p class="tiny muted mt12">أول 200 طالب. استخدم البحث للباقي.</p>':''}`
  :`<div class="empty" style="padding:44px 16px"><div class="ei">🎒</div><b style="color:var(--text)">${all.length?'ما فيه طالب بهذا البحث':'ما فيه طلاب مسجّلين'}</b></div>`}</div>`;
};

/* ---------- dialogs ---------- */
const head=t=>`<div class="row between"><h3 style="font-size:18px">${t}</h3><button data-a="closeModal" aria-label="إغلاق">${ic('x',18)}</button></div>`;
const errBox=()=>`<div id="m-err"></div>`;
const mErr=m=>{const e=$('#m-err');if(e)e.innerHTML=`<div class="err mt12">${ic('alert',16)}${esc(m)}</div>`;else toast(esc(m),'error',5000)};
async function submit(path,body,ok){
  if(acting)return null;acting=true;const b=$('#m-ok');if(b)b.disabled=true;
  try{const d=await api(path,body);closeModal();await pull(true);if(ok)toast(ok);return d}
  catch(e){mErr(e.message);if(b)b.disabled=false;return null}
  finally{acting=false}
}
function pwModal(force){
  modal(`${force?'<h3 style="font-size:18px">اختر كلمة مرور جديدة</h3><p class="small muted mt8">دخلت بكلمة مؤقتة. لازم تغيّرها قبل ما تكمل.</p>':head('تغيير كلمة المرور')}
   <div class="field mt16"><label for="p-old">${force?'كلمة المرور المؤقتة':'كلمة المرور الحالية'}</label><input class="inp" id="p-old" type="password" ${LTR} autocomplete="current-password"></div>
   <div class="field mt12"><label for="p-new">كلمة المرور الجديدة (8 خانات أو أكثر)</label><input class="inp" id="p-new" type="password" ${LTR} autocomplete="new-password"></div>${errBox()}
   <button class="btn btn-orange w100 mt16" id="m-ok" data-a="pwSave">حفظ</button>${force?'<button class="btn btn-ghost w100 mt8" data-a="rOut">تسجيل الخروج</button>':''}`);
}
function showTemp(name,ident,pw){modal(`${head('سلّمه كلمة المرور')}<p class="small muted mt8">كلمة مؤقتة لـ ${esc(name)}. ما تطلع مرة ثانية، وبيغيّرها أول ما يدخل.</p>
  <div class="card mt16" style="text-align:center"><div class="small muted mono"><bdi dir="ltr">${esc(ident)}</bdi></div><b class="mono" dir="ltr" style="font-size:28px;letter-spacing:.08em">${pw}</b></div><button class="btn btn-orange w100 mt16" data-a="closeModal">تم</button>`)}
stuSheet=function(){const f=UI.stu,u=S.users[f.id];return `${head(u?'تعديل بيانات الطالب':'إضافة طالب')}
  <div class="field mt16"><label for="st-name">اسم الطالب</label><input class="inp" id="st-name" value="${esc(f.name)}"></div>
  <div class="field mt12"><label for="st-nid">رقم الهوية أو الإقامة${u?' (اتركه فاضي إذا ما تغيّر)':''}</label><input class="inp mono" id="st-nid" ${LTR} inputmode="numeric" maxlength="10" placeholder="${u?u.nid:'1XXXXXXXXX'}"></div>
  ${u?'':`<div class="field mt12"><label for="st-ident">رقم الجوال أو البريد المدرسي</label><input class="inp mono" id="st-ident" ${LTR}></div>`}${errBox()}
  <button class="btn btn-orange w100 mt16" id="m-ok" data-a="stuSave">حفظ</button>
  ${u?`<div class="row mt8"><button class="btn btn-ghost btn-sm grow" data-a="pwReset" data-id="${u.id}">كلمة مرور جديدة</button><button class="btn btn-danger btn-sm grow" data-a="stuStatus" data-id="${u.id}" data-v="${u.status==='blocked'?'active':'blocked'}">${u.status==='blocked'?'رفع الإيقاف':'إيقاف الحساب'}</button></div>`:''}`};
function walletSheet(){const w=UI.w,u=S.users[w.id];modal(`${head(w.out?'سحب من الرصيد':'شحن الرصيد')}
  <p class="mt8"><b>${esc(u.name)}</b> <span class="muted mono">${u.studentNo}</span></p><p class="small muted">الرصيد الحالي: <b class="mono">${u.wallet.toFixed(2)}</b> ر.س</p>
  <div class="seg full mt16"><button class="${w.out?'':'on'}" data-a="walletDir" data-v="">شحن</button><button class="${w.out?'on':''}" data-a="walletDir" data-v="1">سحب</button></div>
  ${w.out?'':`<div class="three mt12">${[10,20,50].map(v=>`<button class="btn btn-ghost" data-a="walletQuick" data-v="${v}">${v} ر.س</button>`).join('')}</div>`}
  <div class="field mt12"><label for="w-amt">المبلغ بالريال</label><input class="inp mono" id="w-amt" ${LTR} inputmode="decimal" value="${esc(w.amt)}"></div>
  <p class="tiny muted mt8">${w.out?'اضغط بعد ما تسلّم الطالب الفلوس.':'اضغط بعد ما تستلم الفلوس من الطالب.'}</p>${errBox()}
  <button class="btn btn-orange w100 mt16" id="m-ok" data-a="walletSave">${w.out?'تأكيد السحب':'تأكيد الشحن'}</button>`);$('#w-amt').focus()}

/* ---------- actions ---------- */
const oldNav=ACT.nav;ACT.nav=(t,id,v)=>{UI.nidShow='';UI.nidFull='';oldNav(t,id,v)};
const profile=fn=>{const u=me();fn(u);rerender();return act('/profile',{allergies:u.allergies,favs:u.favs})};
Object.assign(ACT,{
  rRetry:()=>{renderBoot();pull()},
  rMode:(t,id,v)=>{R.mode=v;R.err='';renderAuth()},
  rAuth:async()=>{
    if(R.busy)return;const f=R.f,id=normIdent(f['r-ident']),pw=f['r-pw']||'',mk=R.mode!=='login';
    if(mk&&(f['r-name']||'').trim().length<3)return authErr('اكتب اسمك الكامل.');
    if(!id)return authErr('أدخل رقم جوال سعودي صحيح (05XXXXXXXX) أو بريداً مدرسياً.');
    const n=R.mode==='register'?normNid(f['r-nid']):'';if(n===null)return authErr(NID_ERR);
    if(mk&&pw.length<8)return authErr(PW_ERR);if(!pw)return authErr('اكتب كلمة المرور.');
    R.busy=true;R.err='';renderAuth();
    try{
      const d=await api({login:'/login',register:'/register',setup:'/setup'}[R.mode],{ident:id.display,name:(f['r-name']||'').trim(),nid:n,code:f['r-code'],pw:await stretch(id.display,pw),device:device()});
      R.tok=d.token;localStorage.setItem(TOK,R.tok);localStorage.setItem('ec.known','1');R.f={};R.busy=false;R.mode='login';R.ver='';if(location.hash==='#setup')history.replaceState(null,'',location.pathname);await pull(true);
    }catch(e){authErr(e.message)}
  },
  rOut:async()=>{const p=api('/logout',{}).catch(()=>{});await p;signedOut('');toast('تم تسجيل الخروج')},
  logout:()=>confirmBox('تسجيل الخروج؟','بتحتاج كلمة المرور عشان تدخل مرة ثانية.','تسجيل الخروج',()=>ACT.rOut()),
  endSession:(t,id)=>act('/session/end',{id},'تم إنهاء الجلسة'),
  readAll:()=>act('/notifs/read',{}),
  allergy:(t,id,v)=>profile(u=>{u.allergies=u.allergies.includes(v)?u.allergies.filter(x=>x!==v):[...u.allergies,v]}),
  fav:(t,id,v,e)=>{e&&e.stopPropagation&&e.stopPropagation();profile(u=>{u.favs=u.favs.includes(v)?u.favs.filter(x=>x!==v):[...u.favs,v]})},
  topup:()=>{},saveName:()=>{},saveNid:()=>{},
  confirm:async()=>{
    if(UI.busy)return;const u=me(),c=getCart(u),P=priceCart(u,c);
    if(!P.lines.length||!P.dates.length||(P.ps&&P.ps.err)){UI.cartErr=!P.lines.length?'السلة فارغة.':!P.dates.length?'اختر يوم الاستلام.':P.ps.err;return rerender()}
    const b={items:Object.fromEntries(P.lines.map(l=>[l.key,l.qty])),mode:orderMode(c),dates:P.dates,pay:c.pay,note:c.note,promo:P.ps?P.ps.code:'',total:P.total};
    // نفس الطلب يحتفظ بنفس المعرّف عند إعادة المحاولة، فما يتكرر لو انقطع النت
    const sig=JSON.stringify(b);if(!R.pend||R.pend.sig!==sig)R.pend={sig,group:ref()};
    UI.busy=true;UI.cartErr='';rerender();
    try{
      const d=await api('/orders',{group:R.pend.group,...b});R.pend=null;
      mutate(()=>{const k=getCart(u);k.items={};k.note='';k.promo=''});UI.busy=false;UI.view='orders';sessionStorage.setItem(K.view,'orders');await pull(true);rerender();window.scrollTo({top:0});
      toast(`تم تأكيد ${d.n>1?d.n+' طلبات مجدولة':'طلبك'} بإجمالي ${money(d.total)}`);
    }catch(e){UI.busy=false;UI.cartErr=esc(e.message);rerender();toast(esc(e.message),'error',5000);pull(true)}
  },
  cancel:(t,id)=>{const o=S.orders.find(x=>x.id===id);confirmBox('إلغاء الطلب؟',`سيتم إلغاء الطلب ${id} (${fmtDate(o.date)})${o.pay==='wallet'?` ويرجع ${money(o.total)} إلى محفظتك`:''}.`,'نعم، إلغاء الطلب',()=>act('/orders/cancel',{id},'تم إلغاء الطلب'))},
  rateSend:async()=>{const r=UI.rate;r.text=($('#rate-text')||{}).value||'';if(!r.stars)return;closeModal();act('/orders/rate',{id:r.id,stars:r.stars,text:r.text},'شكراً على تقييمك')},
  adv:async(t,id,v)=>{const d=await act('/orders/status',{ids:[id],to:v});if(d)toast(d.done?{preparing:'بدأ التحضير',ready:'الطلب جاهز، ووصل الطالب إشعار',delivered:'تم تأكيد التسليم ✓'}[v]:'تغيّرت حالة الطلب، تم التحديث',d.done?'success':'error')},
  batch:async(t,id,v)=>{const [d]=v.split('|');const ids=S.orders.filter(o=>o.date===d&&o.status==='pending').map(o=>o.id);let n=0;for(let i=0;i<ids.length;i+=10){const r=await act('/orders/status',{ids:ids.slice(i,i+10),to:'preparing'});if(!r)break;n+=r.done}if(n)toast(`بدأ تحضير ${plural(n,'طلب واحد','طلبين',n>10?'طلب':'طلبات')}`)},
  pwForm:()=>pwModal(false),
  pwSave:async()=>{const o=$('#p-old').value,n=$('#p-new').value,id=me().identifier;if(!o)return mErr('اكتب كلمة المرور الحالية.');if(n.length<8)return mErr(PW_ERR);submit('/password',{old:await stretch(id,o),pw:await stretch(id,n)},'تم تغيير كلمة المرور')},
  pwReset:(t,id)=>{const u=S.users[id];confirmBox('كلمة مرور جديدة؟',`بيطلع ${esc(u.name)} من كل أجهزته ويدخل بكلمة مؤقتة تسلّمها له.`,'إنشاء كلمة مؤقتة',async()=>{const p=tempPw();if(await act('/reset',{id,pw:await stretch(u.identifier,p)}))showTemp(u.name,u.identifier,p)},false)},
  nidShow:async(t,id)=>{if(UI.nidShow===id){UI.nidShow='';UI.nidFull='';return rerender()}try{const d=await api('/students/nid',{id});UI.nidFull=d.nid;UI.nidShow=id;rerender()}catch(e){toast(esc(e.message),'error')}},
  stuForm:(t,id)=>{const u=S.users[id];UI.stu={id:u?id:'',name:u?u.name:''};modal(stuSheet());$('#st-name').focus()},
  stuSave:async()=>{
    const f=UI.stu,name=$('#st-name').value.trim(),raw=$('#st-nid').value.trim(),n=raw?normNid(raw):'';
    if(name.length<3)return mErr('اكتب اسم الطالب كاملاً.');if(n===null||(!f.id&&!n))return mErr(NID_ERR);
    if(f.id)return submit('/students/edit',{id:f.id,name,nid:n},'تم حفظ التعديل');
    const id=normIdent($('#st-ident').value);if(!id)return mErr('أدخل رقم جوال سعودي صحيح (05XXXXXXXX) أو بريداً مدرسياً.');
    const p=tempPw();if(await submit('/students',{name,nid:n,ident:id.display,pw:await stretch(id.display,p)}))showTemp(name,id.display,p);
  },
  stuStatus:(t,id,v)=>{const u=S.users[id],go=()=>act('/students/status',{id,status:v},v==='active'?'تم تفعيل الحساب':'تم إيقاف الحساب');if(v==='active'){closeModal();return go()}confirmBox('إيقاف الحساب؟',`ما يقدر ${esc(u.name)} يدخل أو يطلب. رصيده يبقى محفوظ: ${money(u.wallet)}.`,'إيقاف',go)},
  walletForm:(t,id)=>{UI.w={id,out:'',amt:'',ref:ref()};walletSheet()},
  walletDir:(t,id,v)=>{UI.w.amt=$('#w-amt').value;UI.w.out=v;walletSheet()},
  walletQuick:(t,id,v)=>{UI.w.amt=v;walletSheet()},
  walletSave:async()=>{
    const w=UI.w,u=S.users[w.id],a=r2(+toEn($('#w-amt').value).replace('٫','.'));w.amt=$('#w-amt').value;
    if(!(a>=1&&a<=500))return mErr('المبلغ لازم يكون بين 1 و500 ريال.');if(w.out&&a>u.wallet)return mErr('رصيد الطالب أقل من المبلغ.');
    const key=`${w.out}|${a}`;if(w.key&&w.key!==key)w.ref=ref();w.key=key; // إعادة المحاولة بنفس المبلغ ما تشحن مرتين
    const d=await submit('/wallet',{id:w.id,amount:w.out?-a:a,ref:w.ref});if(d)toast(`${w.out?'تم سحب':'تم شحن'} ${money(a)} — رصيد ${esc(u.name)} الآن ${money(d.wallet)}`,'success',5000);
  },
  staffForm:()=>{modal(`${head('إضافة مشرف')}<div class="field mt16"><label for="sf-name">الاسم الكامل</label><input class="inp" id="sf-name"></div><div class="field mt12"><label for="sf-ident">رقم الجوال أو البريد</label><input class="inp mono" id="sf-ident" ${LTR}></div>${errBox()}<button class="btn btn-orange w100 mt16" id="m-ok" data-a="staffSave">إضافة</button>`)},
  staffSave:async()=>{const name=$('#sf-name').value.trim(),id=normIdent($('#sf-ident').value);if(name.length<3)return mErr('اكتب الاسم الكامل.');if(!id)return mErr('أدخل رقم جوال سعودي صحيح أو بريداً.');const p=tempPw();if(await submit('/staff',{name,ident:id.display,pw:await stretch(id.display,p)}))showTemp(name,id.display,p)},
  staffStatus:(t,id,v)=>act('/staff/status',{id,status:v},v==='active'?'تم التفعيل':'تم الإيقاف')
});
// نافذة تغيير الكلمة المؤقتة إجبارية
const closeBg=ACT.closeModalBg;ACT.closeModalBg=(t,id,v,e)=>{if((me()||{}).mustChange)return;closeBg(t,id,v,e)};

if(R.tok){renderBoot();pull()}else render();
}
