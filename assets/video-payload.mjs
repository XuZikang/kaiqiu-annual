// Keep the existing full history in the browser. Only pass the current season to the local renderer.
const source = 'https://chenlongpingpang-github-io-frontend.vercel.app/api';
const id = value => /^\d{1,14}$/.test(String(value)) ? String(value) : '';
const clean = value => Array.from(String(value || '').replace(/[\p{C}]/gu, '').trim()).slice(0, 36).join('');
const rating = v => Number.isInteger(Number(v)) && Number(v)>0 && Number(v)<10000 ? Number(v) : null;
export function seasonRows(bundle, cutoff) {
  const all = new Map();
  for (const row of bundle.matches || []) {
    const gameId = id(row.gameId);
    if (!gameId || all.has(gameId)) continue;
    const doubles = /^(true|1|yes)$/i.test(String(row.doubles));
    if ([row.myScore,row.oppScore].some(x=>!/^\d{1,2}$/.test(String(x)))) continue;
    if (+row.myScore===+row.oppScore) continue;
    all.set(gameId,{gameId, date:row.date, eventId:id(row.eventId), doubles,
      myScore:+row.myScore,oppScore:+row.oppScore,
      scoreChange:/^[+-]?\d{1,4}$/.test(String(row.scoreChange)) ? Number(row.scoreChange) : null,
      oppUid:doubles?'':id(row.oppUid),teammateName:doubles?clean(row.teammateName):''});
  }
  const rows = [...all.values()];
  if (+bundle.profile?.total>rows.filter(r=>!r.doubles).length) return null;
  return rows.filter(r=>r.date?.slice(0,4)===cutoff.slice(0,4)&&r.date<=cutoff)
    .sort((a,b)=>a.gameId.localeCompare(b.gameId));
}
async function get(path,signal,ms) {
  const res = await fetch(source+path,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(ms)])});
  const body = await res.json();
  if (!res.ok || String(body.code)!=='1'||!body.data) throw new Error('查询服务暂时无法复核，请稍后重试。');
  return body.data;
}
export async function videoPayload(uid,bundle,profile,signal) {
  uid=String(uid);
  const cutoff=new Date(Date.now()+8*3600_000).toISOString().slice(0,10);
  const seen=new Set();
  for (let attempt=0;attempt<3;attempt++) {
    let snap=bundle;
    if (attempt) {
      try { snap=await get('/player?uid='+encodeURIComponent(uid),signal,80000); }
      catch { signal.throwIfAborted(); continue; }
    }
    if (String(snap.uid)!==uid) throw new Error('选手资料不匹配，请重新查询。');
    const matches=seasonRows(snap,cutoff);
    if (!matches) continue;
    if (!matches.length) throw new Error('本年度暂无有效战绩。');
    const signature=JSON.stringify(matches);
    if (!seen.has(signature)) { seen.add(signature); continue; }
    const p=snap.profile||{};
    const info={name:clean(p.name||profile.name),nickname:clean(p.nickname||profile.nickname),
      score:rating(profile.score)||rating(p.score),yearMaxScore:rating(profile.yearMaxScore)||rating(p.yearMaxScore)};
    if (!info.yearMaxScore || !info.score || !info.name || info.name===info.nickname) {
      try {
        const search=await get('/user/lists?page=1&key='+encodeURIComponent(info.name||info.nickname||uid),signal,15000);
        const found=search.data?.find(i=>String(i.uid)===uid);
        info.name=clean(found?.realname)||info.name;
        info.score=rating(found?.score)||info.score;
        info.yearMaxScore=rating(found?.maxScoreTheYear)||info.yearMaxScore;
      } catch { signal.throwIfAborted(); }
    }
    return {uid,cutoff,profile:info,matches};
  }
  throw new Error('战绩复核未通过，请重新查询选手后再试。');
}
