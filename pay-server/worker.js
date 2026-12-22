/* End Cook — خادم الدفع (Cloudflare Worker) عبر ميسر Moyasar.
 *
 * ليش خادم؟ المفتاح السري ما ينحط في صفحة عامة، والسعر لازم يُحسب هنا
 * وليس في جهاز الطالب، وإلا يقدر أي أحد يغيّره.
 *
 * الإعدادات (Variables and Secrets في Cloudflare):
 *   MOYASAR_SECRET  سري    sk_test_... للتجربة ثم sk_live_...
 *   SITE_URL        نص     https://tamimtwuaiq-del.github.io/end-cook/app.html
 *
 * المسارات:
 *   POST /checkout             ينشئ فاتورة ويرجع رابط صفحة الدفع
 *   GET  /checkout/:id         حالة الفاتورة من ميسر مباشرة
 *   POST /checkout/:id/cancel  يلغي فاتورة لم تُدفع
 */

// لازم تطابق MENU و OPTS في app.html. إذا غيّرت سعراً هناك غيّره هنا.
const PRICES = {
  d01:5,'d01|B6':25, d02:6,'d02|B6':30, d03:12, d04:9,'d04|L':11,
  k01:3,'k01|L':5, k02:5,'k02|L':7, k03:3,'k03|L':5, k04:3, k05:5,
  s01:16,'s01|F':26, s02:15,'s02|F':24, s03:11,'s03|F':18, s04:18,'s04|F':29, s05:4, s06:1,
  r01:6,'r01|X':8, r02:5,'r02|X':7, r03:6,'r03|X':8, r04:7,'r04|X':9, r05:3,'r05|L':5, r06:5
};
const PLAN_OFF = {daily:0, weekly:.05, monthly:.10};
const MAX_DAYS = {daily:1, weekly:5, monthly:20};
const r2 = n => Math.round(n*100)/100;
const UUID = /^[0-9a-f-]{36}$/i;

function price(body){
  const items = Object.entries(body.items||{});
  if(!items.length || items.length>30) throw new Error('bad_items');
  const rest = items[0][0][0];
  let per = 0;
  for(const [key,q] of items){
    if(!Object.hasOwn(PRICES,key) || key[0]!==rest || !Number.isInteger(q) || q<1 || q>20) throw new Error('bad_items');
    per += PRICES[key]*q;
  }
  per = r2(per);
  const mode = body.mode;
  if(!Object.hasOwn(PLAN_OFF,mode)) throw new Error('bad_mode');
  const dates = [...new Set(Array.isArray(body.dates)?body.dates:[])];
  const today = new Date(Date.now()+3*3600e3).toISOString().slice(0,10); // توقيت السعودية
  if(!dates.length || dates.length>MAX_DAYS[mode] || dates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d) || d<today)) throw new Error('bad_dates');
  const gross = r2(per*dates.length);
  return {dates, total: r2(gross - r2(gross*PLAN_OFF[mode]))};
}

export default {
  async fetch(req, env){
    const site = new URL(env.SITE_URL);
    const cors = {'Access-Control-Allow-Origin':site.origin,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin','Cache-Control':'no-store'};
    const json = (o,status=200)=>new Response(JSON.stringify(o),{status,headers:{...cors,'Content-Type':'application/json'}});
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});

    const base = env.MOYASAR_API || 'https://api.moyasar.com/v1';
    const moyasar = async (method,path,body)=>{
      const r = await fetch(base+path,{method,headers:{Authorization:'Basic '+btoa(env.MOYASAR_SECRET+':'),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
      const d = await r.json().catch(()=>({}));
      if(!r.ok){console.error('moyasar',r.status,d.type,d.message);throw new Error(r.status===404?'not_found':'gateway')}
      return d;
    };
    const view = v=>({id:v.id,status:v.status,amount:v.amount,currency:v.currency,ref:(v.metadata||{}).ref||''});

    try{
      const path = new URL(req.url).pathname.replace(/\/+$/,'');
      if(req.method==='POST' && path==='/checkout'){
        const b = await req.json().catch(()=>({}));
        const {dates,total} = price(b);
        const ref = String(b.ref||''); if(!/^[a-z0-9]{8,40}$/.test(ref)) throw new Error('bad_ref');
        const who = String(b.name||'').replace(/[\r\n]/g,' ').slice(0,60), no = String(b.studentNo||'').slice(0,12);
        const list = Object.entries(b.items).map(([k,q])=>`${k}×${q}`).join(' ');
        const back = s=>{const u=new URL(site);u.searchParams.set('pay',s);return u.href};
        const inv = await moyasar('POST','/invoices',{
          amount: Math.round(total*100), currency:'SAR',
          description: `End Cook · ${who} (${no}) · ${dates.length} يوم`,
          success_url: back('done'), back_url: back('back'),
          expired_at: new Date(Date.now()+30*60000).toISOString(),
          metadata: {ref, student_no:no, items:list.slice(0,490), dates:dates.join(',').slice(0,490)}
        });
        return json({...view(inv),ref,url:inv.url});
      }
      const m = path.match(/^\/checkout\/([^/]+)(\/cancel)?$/);
      if(m && UUID.test(m[1])){
        if(req.method==='GET' && !m[2]) return json(view(await moyasar('GET','/invoices/'+m[1])));
        if(req.method==='POST' && m[2]) return json(view(await moyasar('PUT','/invoices/'+m[1]+'/cancel')));
      }
      return json({error:'not_found'},404);
    }catch(e){
      const c = /^(bad_\w+|not_found|gateway)$/.test(e.message)?e.message:'server';
      if(c==='server') console.error(e);
      return json({error:c},c.startsWith('bad_')?400:c==='not_found'?404:502);
    }
  }
};
