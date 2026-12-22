// إرسال إيميل واحد عبر smtp.gmail.com:465
const b64=s=>{let o='';for(const x of new TextEncoder().encode(s))o+=String.fromCharCode(x);return btoa(o)};
const word=s=>`=?UTF-8?B?${b64(s)}?=`;
const wrap=s=>b64(s).replace(/.{76}/g,'$&\r\n');

export function message({from,to,subject,text,html}){
  const id=crypto.randomUUID(),part=(type,body)=>`--${id}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(body)}\r\n`;
  return `From: End Cook <${from}>\r\nTo: <${to}>\r\nSubject: ${word(subject)}\r\nDate: ${new Date().toUTCString().replace('GMT','+0000')}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${id}"\r\n\r\n${part('text/plain',text)}${part('text/html',html)}--${id}--`;
}

export async function smtp({user,pass,connect,timeout=15000},mail){
  connect=connect||(await import('cloudflare:sockets')).connect;
  const sock=connect({hostname:'smtp.gmail.com',port:465},{secureTransport:'on',allowHalfOpen:false});
  if(sock.closed)sock.closed.catch(()=>{});
  const w=sock.writable.getWriter(),r=sock.readable.getReader(),enc=new TextEncoder(),dec=new TextDecoder();let buf='',timer;
  const reply=async want=>{
    for(;;){
      const m=buf.match(/^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\n/);
      if(m){buf=buf.slice(m[0].length);if(m[1]!==String(want)){const e=new Error('smtp '+m[0].trim().replace(/\s+/g,' ').replace(/\S+@\S+/g,'***').slice(0,200));e.code=+m[1];throw e}return m[0].trim()}
      const {value,done}=await r.read();if(done)throw new Error('smtp closed');buf+=dec.decode(value,{stream:true});
    }
  };
  const say=async(line,want)=>{await w.write(enc.encode(line+'\r\n'));return reply(want)};
  const run=async()=>{
    await reply(220);await say('EHLO endcook.app',250);
    await say('AUTH PLAIN '+b64(`\0${user}\0${pass}`),235);
    await say(`MAIL FROM:<${user}>`,250);await say(`RCPT TO:<${mail.to}>`,250);await say('DATA',354);
    const ok=await say(message({from:user,...mail})+'\r\n.',250);
    w.write(enc.encode('QUIT\r\n')).catch(()=>{}); // انقبلت الرسالة، فما ننتظر الرد
    return ok;
  };
  const job=run();job.catch(()=>{});
  try{return await Promise.race([job,new Promise((_,no)=>{timer=setTimeout(()=>no(new Error('smtp timeout')),timeout)})])}
  finally{clearTimeout(timer);try{Promise.resolve(sock.close()).catch(()=>{})}catch(e){}}
}
