import { checkAbort } from './browser-support.mjs?v=1';
// Only the common background is cached. No player data is stored here.
const url=new URL('./court.mp4',import.meta.url);
const size=16877860;
const digest='9ae21ce9e6855093dfc450f21fc6ae29d7bbb93790bb4bba29e5c6d6935070ea';
async function valid(buffer){
  if(buffer.byteLength!==size) return false;
  const hash=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===digest;
}
export async function animationSource(signal,notify){
  let cache;
  try{
    cache=await caches.open('kaiqiu-court-'+digest.slice(0,12));
    const cached=await cache.match(url.href);
    if(cached){
      const buffer=await cached.arrayBuffer();
      if(await valid(buffer))return buffer;
    }
  }catch{ /* Storage can be unavailable in private browsing. */ }
  const bytes=new Uint8Array(size);
  let received=0,shown=-1;
  function update(n){
    received+=n;
    const percent=Math.floor(100*received/size);
    if(percent===shown)return;
    shown=percent;
    notify(10+Math.floor(percent*.25),'正在加载动画与配乐 · '+(received/1048576).toFixed(1)+' / '+(size/1048576).toFixed(1)+' MB');
  }
  async function read(response,start,end){
    const reader=response.body.getReader();
    let offset=start;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        if(offset+value.length>end)throw Error('动画分段长度异常，请刷新页面。');
        bytes.set(value,offset);offset+=value.length;update(value.length);
      }
    }finally{reader.releaseLock();}
    if(offset!==end)throw Error('动画未完整下载，请重试。');
  }
  const part=1024*1024;
  const group=new AbortController();
  checkAbort(signal);
  const cancel=()=>group.abort();
  signal.addEventListener('abort',cancel,{once:true});
  const combined=group.signal;
  const request=(start,end)=>fetch(url,{signal:combined,headers:{Range:'bytes='+start+'-'+(end-1)}});
  async function segment(start,end,response){
    if(response.status!==206 || response.headers.get('Content-Range')!=='bytes '+start+'-'+(end-1)+'/'+size)
      throw Error('无法分段获取动画。');
    await read(response,start,end);
  }
  try{
    const first=await request(0,part);
    if(first.status===200)await read(first,0,size);
    else{
      let next=part;
      async function lane(){
        while(next<size){
          const start=next,end=Math.min(size,start+part);
          next=end;
          await segment(start,end,await request(start,end));
        }
      }
      await Promise.all([segment(0,part,first).then(lane),lane(),lane(),lane()]);
    }
  }catch{
    group.abort();
    checkAbort(signal);
    received=0;shown=-1;
    const response=await fetch(url,{signal});
    if(!response.ok)throw Error('动画加载失败，请检查网络后重试。');
    await read(response,0,size);
  }finally{signal.removeEventListener('abort',cancel);}
  if(!await valid(bytes.buffer))throw Error('动画文件校验失败，请刷新后重试。');
  try{await cache?.put(url.href,new Response(bytes,{headers:{'Content-Type':'video/mp4'}}));}catch{}
  return bytes.buffer;
}
