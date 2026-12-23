/* قارئ باركود End Cook للأجهزة اللي متصفحها ما يقرأ الباركود بنفسه (الآيفون وويندوز).
   يقرأ الباركود اللي ترسمه المنصة فقط: QR رقم 3، تصحيح M، قناع 0. ينزل عند المطعم أول ما يفتح الكاميرا. */
{
const N=29,ECC=26,TOTAL=70;
// خانات ثابتة ما فيها بيانات
const fixed=(x,y)=>x===6||y===6||(x<9&&y<9)||(x>=N-8&&y<9)||(x<9&&y>=N-8)||(x>=20&&x<=24&&y>=20&&y<=24);
const PATH=[];
for(let right=N-1;right>=1;right-=2){if(right===6)right=5;for(let v=0;v<N;v++)for(let j=0;j<2;j++){const x=right-j,y=((right+1)&2)===0?N-1-v:v;if(!fixed(x,y)&&PATH.length<TOTAL*8)PATH.push([x,y])}}

/* ---------- تصحيح الأخطاء (Reed-Solomon) ---------- */
const EXP=new Uint8Array(512),LOG=new Uint8Array(256);
for(let i=0,x=1;i<255;i++){EXP[i]=EXP[i+255]=x;LOG[x]=i;x<<=1;if(x&256)x^=0x11D}
const mul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0,inv=a=>EXP[255-LOG[a]];
const at=(p,x)=>{let r=0;for(let i=p.length-1;i>=0;i--)r=mul(r,x)^p[i];return r}; // المعاملات من الأصغر
function fix(c){
  const S=[];let bad=false;
  for(let i=0;i<ECC;i++){let s=0;for(const b of c)s=mul(s,EXP[i])^b;S.push(s);if(s)bad=true}
  if(!bad)return c;
  let C=[1],B=[1],L=0,m=1,b=1;
  for(let n=0;n<ECC;n++){
    let d=S[n];for(let i=1;i<=L;i++)d^=mul(C[i]||0,S[n-i]);
    if(!d){m++;continue}
    const T=C.slice(),k=mul(d,inv(b));for(let i=0;i<B.length;i++)C[i+m]=(C[i+m]||0)^mul(k,B[i]);
    for(let i=0;i<C.length;i++)C[i]=C[i]||0;
    if(2*L<=n){L=n+1-L;B=T;b=d;m=1}else m++;
  }
  if(L>ECC/2)return null;
  const W=[];for(let i=0;i<ECC;i++){let v=0;for(let j=0;j<=i&&j<C.length;j++)v^=mul(C[j],S[i-j]);W.push(v)}
  const D=C.map((v,i)=>i&1?v:0).slice(1),out=c.slice();let found=0;
  for(let i=0;i<TOTAL;i++){const X=EXP[i],Xi=inv(X);if(at(C,Xi))continue;const d=at(D,Xi);if(!d)return null;found++;out[TOTAL-1-i]^=mul(X,mul(at(W,Xi),inv(d)))}
  if(found!==L)return null;
  for(let i=0;i<ECC;i++){let s=0;for(const v of out)s=mul(s,EXP[i])^v;if(s)return null}
  return out;
}

/* ---------- الصورة ---------- */
// أسود/أبيض حسب إضاءة المنطقة نفسها، فالظل ما يخربه
function binarize(g,w,h){
  const I=new Float64Array((w+1)*(h+1)),out=new Uint8Array(w*h),R=Math.max(12,Math.round(Math.min(w,h)/9));
  for(let y=0;y<h;y++){let s=0;for(let x=0;x<w;x++){s+=g[y*w+x];I[(y+1)*(w+1)+x+1]=I[y*(w+1)+x+1]+s}}
  for(let y=0;y<h;y++){const a=Math.max(0,y-R),b=Math.min(h,y+R+1);for(let x=0;x<w;x++){const l=Math.max(0,x-R),r=Math.min(w,x+R+1);
    const m=(I[b*(w+1)+r]-I[a*(w+1)+r]-I[b*(w+1)+l]+I[a*(w+1)+l])/((b-a)*(r-l));out[y*w+x]=g[y*w+x]<m-4?1:0}}
  return out;
}
const ratio=c=>{const t=c[0]+c[1]+c[2]+c[3]+c[4];if(t<7)return 0;const m=t/7,e=m*.62;return Math.abs(c[0]-m)<e&&Math.abs(c[1]-m)<e&&Math.abs(c[2]-3*m)<3*e&&Math.abs(c[3]-m)<e&&Math.abs(c[4]-m)<e?m:0};
// من نقطة سوداء في الوسط: يقيس 1:1:3:1:1 باتجاه معيّن ويرجع الوسط الدقيق
function cross(B,w,h,x,y,dx,dy,max){
  const c=[0,0,0,0,0],px=(i)=>{const X=x+dx*i,Y=y+dy*i;return X<0||Y<0||X>=w||Y>=h?-1:B[Y*w+X]};
  let i=0;while(px(i)===1){c[2]++;i--}while(px(i)===0&&c[1]<=max){c[1]++;i--}while(px(i)===1&&c[0]<=max){c[0]++;i--}
  let j=1;while(px(j)===1){c[2]++;j++}const e=j;while(px(j)===0&&c[3]<=max){c[3]++;j++}while(px(j)===1&&c[4]<=max){c[4]++;j++}
  const m=ratio(c);return m?{m,o:e-c[2]/2-.5}:null;
}
function finders(B,w,h){
  const F=[];
  for(let y=1;y<h;y+=2){
    let c=[0,0,0,0,0],s=0,x=0;while(x<w&&!B[y*w+x])x++;
    for(;x<=w;x++){
      const v=x<w?B[y*w+x]:-1;if(v===(s&1?0:1)){c[s]++;continue}
      if(s<4){s++;c[s]=1;if(v<0)break;continue}
      const m=ratio(c);
      if(m){
        const cx=Math.round(x-c[4]-c[3]-c[2]/2-.5),V=cross(B,w,h,cx,y,0,1,m*3);
        if(V){const cy=Math.round(y+V.o),H=cy>=0&&cy<h&&B[cy*w+cx]?cross(B,w,h,cx,cy,1,0,m*3):null;
          if(H&&V.m/H.m<2.2&&H.m/V.m<2.2){const X=cx+H.o,Y=y+V.o,M=(H.m+V.m)/2,p=F.find(p=>Math.hypot(p.x-X,p.y-Y)<M*3);
            if(p){p.x=(p.x*p.n+X)/(p.n+1);p.y=(p.y*p.n+Y)/(p.n+1);p.m=(p.m*p.n+M)/(p.n+1);p.n++}else F.push({x:X,y:Y,m:M,n:1})}}
      }
      c=[c[2],c[3],c[4],1,0];s=3;if(v<0)break;
    }
  }
  return F.sort((a,b)=>b.n-a.n).slice(0,9);
}
// تحويل المنظور من 4 نقاط: مكان الخانة في الباركود إلى مكانها في الصورة
function warp(S,D){
  const A=[];for(let i=0;i<4;i++){const [x,y]=S[i],[X,Y]=D[i];A.push([x,y,1,0,0,0,-x*X,-y*X,X],[0,0,0,x,y,1,-x*Y,-y*Y,Y])}
  for(let i=0;i<8;i++){let p=i;for(let r=i+1;r<8;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;if(Math.abs(A[p][i])<1e-9)return null;[A[i],A[p]]=[A[p],A[i]];
    for(let r=0;r<8;r++)if(r!==i){const f=A[r][i]/A[i][i];for(let c=i;c<9;c++)A[r][c]-=f*A[i][c]}}
  const k=A.map((r,i)=>r[8]/r[i]);return (x,y)=>{const d=k[6]*x+k[7]*y+1;return [(k[0]*x+k[1]*y+k[2])/d,(k[3]*x+k[4]*y+k[5])/d]};
}
const te=globalThis.TextDecoder?new TextDecoder():null;
function read(B,w,h,map){
  const px=(x,y)=>{const [X,Y]=map(x,y),i=Math.floor(X),j=Math.floor(Y);return i<0||j<0||i>=w||j>=h?0:B[j*w+i]};
  const bit=(x,y)=>px(x+.5,y+.5)*2+px(x+.3,y+.5)+px(x+.7,y+.5)+px(x+.5,y+.3)+px(x+.5,y+.7)>=3?1:0;
  let c=[];for(let i=0;i<TOTAL;i++){let b=0;for(let j=0;j<8;j++){const [x,y]=PATH[i*8+j];b=b<<1|(bit(x,y)^((x+y)%2===0?1:0))}c.push(b)}
  c=fix(c);if(!c||c[0]>>4!==4)return null;
  const n=(c[0]&15)<<4|c[1]>>4;if(!n||n>42)return null;
  const o=new Uint8Array(n);for(let i=0;i<n;i++)o[i]=(c[i+1]&15)<<4|c[i+2]>>4;
  return te.decode(o);
}
function tryThree(B,w,h,a,b,c){ // a الزاوية، b يمينها، c تحتها
  const P=(x,y)=>{const u=(x-3.5)/22,v=(y-3.5)/22;return [a.x+.5+(b.x-a.x)*u+(c.x-a.x)*v,a.y+.5+(b.y-a.y)*u+(c.y-a.y)*v]};
  const px=(X,Y)=>{const i=Math.floor(X),j=Math.floor(Y);return i<0||j<0||i>=w||j>=h?0:B[j*w+i]};
  // المربع الصغير يحدد ميلان الجوال: ندور على أقرب مكان يشبهه
  const [gx,gy]=P(22.5,22.5),ux=(b.x-a.x)/22,uy=(b.y-a.y)/22,vx=(c.x-a.x)/22,vy=(c.y-a.y)/22,cand=[];
  for(let dv=-6;dv<=6;dv+=.34)for(let du=-6;du<=6;du+=.34){
    const X=gx+ux*du+vx*dv,Y=gy+uy*du+vy*dv;if(!px(X,Y))continue;let s=0;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++)if(px(X+ux*i+vx*j,Y+uy*i+vy*j)===(Math.max(Math.abs(i),Math.abs(j))===1?0:1))s++;
    if(s>=20)cand.push([s-Math.hypot(du,dv)*.35,X,Y]);
  }
  cand.sort((p,q)=>q[0]-p[0]);
  const S=[[3.5,3.5],[25.5,3.5],[3.5,25.5],[22.5,22.5]],Q=[[a.x+.5,a.y+.5],[b.x+.5,b.y+.5],[c.x+.5,c.y+.5]];
  for(const [,X,Y] of [...cand.slice(0,14),[0,gx,gy]]){const m=warp(S,[...Q,[X,Y]]),t=m&&read(B,w,h,m);if(t)return t}
  return null;
}
// صورة رمادية ← نص الباركود، أو null
window.EC_SCAN=(g,w,h)=>{
  const B=binarize(g,w,h),F=finders(B,w,h),T=[];
  for(let i=0;i<F.length;i++)for(let j=0;j<F.length;j++)for(let k=j+1;k<F.length;k++){
    if(i===j||i===k)continue;const a=F[i],b=F[j],c=F[k],M=Math.max(a.m,b.m,c.m)/Math.min(a.m,b.m,c.m);if(M>2)continue;
    const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y,l1=Math.hypot(bx,by),l2=Math.hypot(cx,cy),r=Math.max(l1,l2)/Math.min(l1,l2),cos=Math.abs(bx*cx+by*cy)/(l1*l2);
    if(r>1.9||cos>.55||l1<a.m*9)continue;
    T.push([r-1+cos+(M-1)*.5,a,bx*cy-by*cx>0?b:c,bx*cy-by*cx>0?c:b]);
  }
  T.sort((p,q)=>p[0]-q[0]);
  for(const [,a,b,c] of T.slice(0,6)){const t=tryThree(B,w,h,a,b,c);if(t)return t}
  return null;
};
}
