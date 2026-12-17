import {videoPayload} from './video-payload.mjs';
import {analyze} from './stats.mjs';
import {paint} from './paint.mjs';

async function readAnimation(response,notify){
  const total=Number(response.headers.get('Content-Length'));
  if(!response.body || !Number.isSafeInteger(total) || total<=0 || total>40000000) return response.arrayBuffer();
  const bytes=new Uint8Array(total);
  const reader=response.body.getReader();
  let offset=0,shown=-1;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes.set(value,offset);
      offset+=value.length;
      const percent=Math.floor(100*offset/total);
      if(percent!==shown){
        shown=percent;
        notify(10+Math.floor(percent*.25),'正在加载动画与配乐 · '+(offset/1048576).toFixed(1)+' / '+(total/1048576).toFixed(1)+' MB');
      }
    }
  }finally{reader.releaseLock();}
  if(offset!==total)throw Error('动画文件未完整下载，请重新生成。');
  return bytes.buffer;
}

async function encode(data,signal,notify) {
  if (!globalThis.VideoEncoder || !globalThis.VideoDecoder) throw Error('设备缺少视频编码功能，请用电脑上的新版 Chrome 或 Edge 打开本站。');
  const {Input,MP4,BufferSource,Output,Mp4OutputFormat,BufferTarget,Conversion} = await import('./mediabunny.min.mjs');
  const response=await fetch(new URL('./court.mp4',import.meta.url),{signal});
  if (!response.ok) throw Error('动画文件加载失败，请检查网络并重试。');
  const bytes=await readAnimation(response,notify);
  signal.throwIfAborted();
  const input=new Input({formats:[MP4],source:new BufferSource(bytes)});
  const canvas=document.createElement('canvas');
  canvas.width=720; canvas.height=1280;
  const ctx=canvas.getContext('2d',{alpha:false});
  const output=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target:new BufferTarget()});
  let frames=0;
  const conversion=await Conversion.init({input,output,video:{
    codec:'avc',bitrate:2600000,forceTranscode:true,
    process(sample){
      signal.throwIfAborted();
      sample.draw(ctx,0,0,720,1280);
      ctx.save();ctx.scale(2/3,2/3);
      paint(ctx,sample.timestamp,data);
      ctx.restore();
      frames++;
      if(frames%12===0) notify(35+Math.floor(64*frames/2592),'正在绘制动画 · '+Math.min(86,Math.floor(frames/30))+' / 86 秒');
      return canvas;
    }
  }});
  if(!conversion.isValid||conversion.discardedTracks.length) throw Error('当前设备不支持完整的 MP4 编码，请在电脑端新版 Chrome 或 Edge 中生成。');
  signal.throwIfAborted();
  const cancel=()=>void conversion.cancel().catch(()=>{});
  signal.addEventListener('abort',cancel,{once:true});
  try {
    await conversion.execute();
    if(frames!==2592 || !output.target.buffer?.byteLength) throw Error('成片帧数不完整，请重试。');
    return new Blob([output.target.buffer],{type:'video/mp4'});
  } finally {
    signal.removeEventListener('abort',cancel);
    input.dispose();
  }
}
export function createAnnualVideoController(doc=document){
  const get=s=>doc.getElementById('annual-video'+s);
  const button=get(''),panel=get('-panel'),state=get('-state'),status=get('-status'),progress=get('-progress'),download=get('-download'),retry=get('-retry'),cancel=get('-cancel');
  let active,player,href;
  function reset(){
    active?.abort(); active=null;
    if(href)URL.revokeObjectURL(href);
    href=null;download.removeAttribute('href');
    panel.hidden=download.hidden=retry.hidden=cancel.hidden=progress.hidden=true;
    button.disabled=!player;
  }
  async function start(){
    if(!player||active)return;
    reset();
    active=new AbortController();
    const {signal}=active;
    const {uid,bundle,profile}=player;
    const notify=(n,msg)=>{ if(!signal.aborted){ progress.value=n;state.textContent=n+'%';status.textContent=msg; } };
    button.disabled=true;panel.hidden=cancel.hidden=progress.hidden=false;
    notify(2,'正在复核本年战绩，请保持网页打开…');
    try{
      const data=await videoPayload(uid,bundle,profile,signal);
      signal.throwIfAborted();
      notify(9,'正在加载球台动画与配乐…');
      const report=analyze(data,data.cutoff);
      const blob=await encode(report,signal,notify);
      signal.throwIfAborted();
      href=URL.createObjectURL(blob);
      download.href=href; download.download='开球网-'+uid+'-'+data.cutoff.slice(0,4)+'-年度回顾.mp4';
      download.hidden=false;
      notify(100,'已生成 '+(blob.size/1048576).toFixed(1)+' MB 的 MP4。若没有自动下载，请点下方按钮保存。');
      download.click();
    }catch(error){
      if(signal.aborted)return;
      state.textContent='生成中断';retry.hidden=false;progress.hidden=true;
      status.textContent=error instanceof TypeError?'未能加载数据或编码视频，请检查网络并使用新版电脑浏览器重试。':error.message;
      console.error(error);
    }finally{if(!signal.aborted){active=null;cancel.hidden=true;button.disabled=false;}}
  }
  button.onclick=retry.onclick=start;cancel.onclick=reset;
  return {clear(){player=null;reset();},setContext(uid,bundle,profile){player={uid,bundle,profile};reset();}};
}
