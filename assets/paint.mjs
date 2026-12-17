const cream='#fff2d9',gold='#ffd494',colors=['#ffd494','#ff9188','#90dcff','#9df0cf'];
const clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>1-(1-clamp(x))**3;
const meta=new WeakMap();
function prepare(d){
  const estimate=d.profile.score && !d.delta.includes(null) && d.counts.singles;
  const values=Array.from({length:d.delta.length+1},(_,i)=>estimate?
    d.profile.score-d.delta.slice(i).reduce((a,b)=>a+b,0):d.rows.filter(r=>Number(r.date.slice(5,7))<=i).length);
  const lo=Math.min(...values),hi=Math.max(...values),pad=Math.max(4,(hi-lo)*.12);
  const points=values.map((v,i)=>[105+870*i/(values.length-1),1250-540*(v-lo+pad)/(hi-lo+2*pad)]);
  const days=new Map();
  for(const r of d.rows)days.set(r.date,(days.get(r.date)||0)+1);
  const [date,count]=[...days].sort((a,b)=>b[1]-a[1])[0];
  const events=new Set(d.rows.map(r=>r.eventId).filter(Boolean));
  const highlights=[['出勤印记',d.story.days+' 天','有比赛的日子，散落在 '+d.story.months+' 个月里。'],
    ['最忙的比赛日',count+' 盘',date.replaceAll('-','.')+'  ·  这一天，你打得最多。'],
    ['球台两侧',d.counts.singles+' 单打  /  '+d.counts.doubles+' 双打',d.story.record],
    ['这一年，你的足迹',events.size?events.size+' 场赛事':d.rows.length+' 盘比赛',d.story.fact]];
  return {estimate,values,points,highlights};
}
export function paint(c,t,d){
  if(!meta.has(d))meta.set(d,prepare(d));
  const {estimate,values,points,highlights}=meta.get(d),s=d.story;
  function text(line,x,y,size,color=cream,weight=700,max=930,align='center'){
    c.font=weight+' '+size+'px "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
    c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;
    c.shadowColor='#160d29bb';c.shadowBlur=6;c.fillText(line,x,y,max);c.shadowBlur=0;
  }
  function cue(a,b,y,line,size,kind,tint){
    if(t<=a||t>=b)return;
    const f=ease((t-a)/.62),z=clamp((t-b+.5)/.5);
    c.save();c.globalAlpha=f*(1-z);
    text(line,540+58*(1-f)-43*z+10*Math.sin(t),y+36*(1-f)-66*z+8*Math.cos(t),size,tint?gold:cream,kind==='body'?500:800);c.restore();
  }
  function stroke(x,y,u,v,w,color){
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=color;c.lineWidth=w;c.lineCap='round';c.stroke();
  }
  function ball(x,y,r){
    const g=c.createRadialGradient(x-r*.35,y-r*.4,1,x,y,r);
    g.addColorStop(0,'white');g.addColorStop(.7,'#fff4d9');g.addColorStop(1,'#f79b56');
    c.fillStyle=g;c.shadowBlur=20;c.shadowColor='#ffaf57';c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();c.shadowBlur=0;
  }
  if(t<41.3){for(const row of s.cues)cue(...row);return;}
  if(t<54.2){
    cue(41.3,54.1,228,'年 度  ·  高 光',59,'title',true);
    const i=Math.min(3,Math.floor((t-41.3)/3.15)),a=41.3+i*3.15,b=a+3.15;
    const [label,value,line]=highlights[i];
    cue(a,b,422,label,59,'body');cue(a+.12,b,620,value,128,'title',true);cue(a+.23,b,1690,line,50,'body');
    return;
  }
  if(t<61.6){
    c.save();c.globalAlpha=clamp((t-54.2)/.42)*clamp((61.6-t)/.5);
    text(d.year+(estimate?'  ·  单打积分走势':'  ·  累计参赛盘数'),540,300,78);
    text(estimate?'按当前分与逐盘净分回推，不含其他调整':'积分记录不足，改按比赛盘数统计',540,429,41,gold,500);
    const n=points.length-1,u=ease((t-54.35)/5.7)*n;
    for(let k=0;k<5;k++)stroke(105,692+k*145,975,692+k*145,2,'#fff2d937');
    let [x,y]=points[0];
    for(let i=0;i<=n;i++){
      const [xx,yy]=points[i];
      text(i||'始',xx,1362,31,cream,500);
      if(i===0||u<=i-1)continue;
      const [px,py]=points[i-1],f=clamp(u-i+1);
      x=px+(xx-px)*f;y=py+(yy-py)*f;stroke(px,py,x,y,9,gold);
      if(f===1)ball(x,y,8);
    }
    ball(x,y,27);
    text(String(values[Math.floor(u)]),x,y-81,47,gold);
    const diff=values[n]-values[0];
    text(estimate?'单打累计净分  '+(diff>0?'+':'')+diff:'全年共 '+d.rows.length+' 盘',540,1638,69,gold);
    c.restore();return;
  }
  if(t<76){
    c.save();c.globalAlpha=clamp((t-61.6)/.4)*clamp((76-t)/.45);
    c.fillStyle='#160f30c9';c.fillRect(0,0,1080,1920);
    text(s.name+'   /   '+d.year,540,145,44,gold);
    text('你的年度乒乓人格',540,264,82);
    const labels=[['S  独行者','D  协作者','参赛偏好'],['T  坚持型','B  爆发型','参赛习惯'],['A  探索型','F  熟悉型','对手偏好'],['R  反弹型','P  蓄力型','积分韧性']];
    let prev=[540,340];
    for(let i=0;i<4;i++){
      const [left,right,label]=labels[i],y=526+326*i,v=d.scores[i],pct=d.threshold[i],col=colors[i];
      const q=t-62-3*i,f=ease(q/2.1),p=v===null?0:v*f;
      const x=104+872*p/100,marker=104+8.72*pct;
      text(label,540,y-123,35,cream,500);
      text(left,104,y-56,46,d.code[i]===left[0]?col:cream,700,255,'left');
      text(right,976,y-56,46,d.code[i]===right[0]?col:cream,700,255,'right');
      text(v===null?'—':p.toFixed(1)+'%',540,y-57,56,col);
      stroke(104,y,976,y,17,'#ffffff38');if(p)stroke(104,y,x,y,17,col);
      stroke(marker,y-20,marker,y+20,4,cream);
      text(d.descs[i],104,y+67,33,cream,500,580,'left');text('阈值 '+pct+'%',976,y+67,32,cream,500,240,'right');
      if(q>=-.4&&(q<2.6||i===3)){
        const k=ease((q+.4)/.4);ball(prev[0]+(x-prev[0])*k,prev[1]+(y-prev[1])*k-62*Math.sin(k*Math.PI),24);
      }
      prev=[x,y];
    }
    text('基于公开对局的趣味画像  ·  非心理测评',540,1775,35,gold,500);c.restore();return;
  }
  if(t<82.45){
    cue(75.95,82.38,200,s.name+' 的年度乒乓人格',51,'body');
    for(let i=0;i<4;i++){
      const f=ease((t-76-.19*i)/.6);
      c.save();c.globalAlpha=f*clamp((82.4-t)/.5);
      text(d.code[i],213+218*i,410+(1-f)*70,210,colors[i],900,195);
      text(d.scores[i]===null?'—':d.scores[i].toFixed(1)+'%',213+218*i,576,42,colors[i]);c.restore();
    }
    cue(76.6,82.3,775,d.title,120,'title',true);cue(76.9,82.3,1510,s.fact,44,'body');
    cue(77.35,82.38,1640,d.comment[0],56,'title',true);cue(77.85,82.4,1755,d.comment[1],74,'title',true);
  }
  cue(82.4,86.22,209,s.identity,51,'body');cue(82.58,86.22,415,s.current,104,'title',true);
  cue(82.8,86.22,553,s.annual,62,'body');cue(83.04,86.22,1633,'下一场，球台见。',82,'title');
  cue(83.2,86.22,1785,'开球网公开数据  ·  截至 '+d.cutoff.replaceAll('-','.'),34,'body');
}
