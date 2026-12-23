// يضيف منتجات menu.js إلى متجر زيرو بصورها، ويعمل رابط دفع لكل منتج.
// node server/tools/zero-products.mjs        تجربة بمنتج واحد
// node server/tools/zero-products.mjs all    الكل (يكمل من حيث وقف، ولا يكرر)
// المفتاح يُكتب في النافذة، ولا ينحفظ ولا ينطبع.
import {createRequire} from 'node:module';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
createRequire(import.meta.url)(root+'menu.js');
const {MENU,REST,payTotal}=globalThis.EC_MENU;
const STORE=process.env.ZERO_STORE||'tamimimpact',BASE=(process.env.ZERO_BASE||'https://zero.com.sa/api/v1')+'/dashboard/'+STORE;
const GAP=+(process.env.ZERO_GAP??700),OUT=process.env.ZERO_OUT||root+'server/zero-links.json',all=process.argv.includes('all');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function askKey(){
  if(process.env.ZERO_TEST_KEY)return Promise.resolve(process.env.ZERO_TEST_KEY);
  return new Promise((ok,no)=>{
    const i=process.stdin;if(!i.isTTY)return no(new Error('Run this in a terminal window.'));
    process.stdout.write('Paste the Zero API key (sk_live_...), then press Enter. It stays hidden: ');
    let s='';i.setRawMode(true);i.setEncoding('utf8');i.resume();
    i.on('data',function f(d){for(const c of d){
      if(c==='\u0003')process.exit(1);
      if(c==='\r'||c==='\n'){i.setRawMode(false);i.pause();i.off('data',f);process.stdout.write('\n');return ok(s.replace(/\x1b\[20[01]~/g,'').trim())}
      if(c==='\b'||c==='\x7f')s=s.slice(0,-1);else s+=c;
    }});
  });
}
let key;
async function api(method,path,body){
  for(let n=0;;n++){
    await sleep(GAP);
    const r=await fetch(BASE+path,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
    if(r.status===429&&n<4){await sleep(GAP?20000:0);continue}
    const j=await r.json().catch(()=>({}));
    if(!r.ok||j.status==='error')throw new Error(method+' '+path+' -> '+r.status+' '+(j.code||'')+' '+(j.message||''));
    return j.data||{};
  }
}
const title=m=>m.name+' - '+REST[m.cat].name;
const save=o=>writeFileSync(OUT,JSON.stringify(o,null,1)+'\n');

key=await askKey();
if(!/^sk_(live|test)_/.test(key)){console.error('This is not a Zero key (sk_live_ or sk_test_).');process.exit(1)}
try{
  // ما هو موجود في المتجر هو المرجع، عشان الإعادة ما تكرر شيء
  const products=new Map,links=new Map,cats=new Map;
  for(let skip=0;;){const d=await api('GET','/products/?limit=40&sort=1&skip='+skip),p=d.products||[];p.forEach(x=>products.set(x.title,x._id));skip+=p.length;if(!d.hasMore||!p.length)break}
  for(const l of (await api('GET','/paylinks/')).paylinks||[])links.set(l.title,l);
  for(const c of (await api('GET','/categories/')).categories||[])cats.set(c.name,c._id);
  const out=existsSync(OUT)?JSON.parse(readFileSync(OUT,'utf8')):{},list=all?MENU:MENU.slice(0,1);
  let added=0,made=0;
  for(const [i,m] of list.entries()){
    const t=title(m),rest=REST[m.cat].name,food=Math.round(m.price*(1-(REST[m.cat].off?.pct||0))*100)/100,amount=payTotal(food); // بعد خصم المطعم، مثل السلة
    if(!cats.has(rest))cats.set(rest,(await api('POST','/categories/',{name:rest})).categoryId);
    if(!products.has(t)){
      const img=readFileSync(root+'assets/food/'+m.img+'.jpg').toString('base64');
      products.set(t,(await api('POST','/products/',{title:t,price:amount,productType:'normal',quantity:-1,currency:'SAR',description:m.sec+' من '+rest,categories:[cats.get(rest)].filter(Boolean),images:['data:image/jpeg;base64,'+img]})).productId);added++;
    }
    const pid=products.get(t);if(!pid)throw new Error('No product id returned for '+m.id);
    if(!links.has(t)){links.set(t,await api('POST','/paylinks/',{title:t,description:m.sec+' من '+rest,amount,currency:'SAR',mode:'recurring',products:{[pid]:{quantity:1}},metadata:{item:m.id,rest:m.cat,food}}));made++}
    const l=links.get(t);
    if(l.amount!=null&&Math.abs(l.amount-amount)>.001)console.log('! price differs on Zero:',m.id,l.amount,'should be',amount);
    out[m.id]={title:t,food,amount,product:pid,url:l.url};save(out);
    process.stdout.write('\r'+(i+1)+' / '+list.length+'   ');
  }
  console.log('\nDone. New products: '+added+', new links: '+made+', total links: '+Object.keys(out).length);
  if(!all)console.log(Object.values(out)[0].url);
}catch(e){console.error('\nStopped: '+e.message);process.exitCode=1}
