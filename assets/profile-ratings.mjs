// The search service and player detail service use different field names.
// Only an explicit rolling-year value may populate the 12-month peak.
const keys = {
  score: ['score', 'currentScore'],
  yearMaxScore: ['yearMaxScore', 'maxScoreTheYear'],
  last12MaxScore: ['last12MaxScore', 'maxscore12month'],
  maxScore: ['maxScore', 'maxscore']
};
export const labels = {
  score: '当前积分', yearMaxScore: '年度积分', last12MaxScore: '近一年最高', maxScore: '历史最高'
};
function read(row, key) {
  for (const alias of keys[key]) {
    const raw = row?.[alias];
    if (!['number', 'string'].includes(typeof raw)) continue;
    const value = Number(raw);
    if (Number.isInteger(value) && value > 0 && value < 10000) return value;
  }
  return null;
}

export function resolveRatings(live, directory, retry, today, previous) {
  const uid = String(live.uid);
  const matches = row => /^\d+$/.test(uid) && String(row?.uid) === uid;
  const profile = { ...live.profile };
  const fields = {};
  const missing = [];
  function detail(bundle) {
    if (!matches(bundle) || !bundle.profile) return null;
    const stamp = Date.parse(bundle.meta?.generatedAt);
    const day = Number.isFinite(stamp) && Math.abs(stamp) < 8.64e15 - 28800000 ? new Date(stamp + 28800000).toISOString().slice(0, 10) : null;
    return { row: bundle.profile, asOf: day && day <= today ? day : today, source: '选手资料' };
  }
  const first = detail(live);
  const second = detail(retry);
  const list = matches(directory) ? {row: directory, asOf: today, source: '同 UID 搜索结果'} : null;
  // A partial response sometimes only contains the final reconstructed curve
  // point as score. Prefer an exact directory match or fuller detail in that case.
  const loneScore = !['yearMaxScore','last12MaxScore','maxScore'].some(k => read(profile,k));
  for (const key of Object.keys(keys)) {
    const sources = key === 'score' && loneScore ? [list,second,first] : [first,second,list];
    const found = sources.find(item => item && read(item.row,key) !== null);
    profile[key] = found ? read(found.row,key) : null;
    if (found) fields[key] = { asOf: found.asOf, source: found.source };
    else if (previous?.uid === uid && previous.fields[key]) {
      fields[key] = previous.fields[key];
      profile[key] = previous.profile[key];
    } else missing.push(key);
  }
  return {uid,profile,fields,missing,current:{current:profile.score,asOf:fields.score?.asOf,label:'当前积分'}};
}
