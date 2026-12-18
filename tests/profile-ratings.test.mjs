import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveRatings} from '../assets/profile-ratings.mjs';
const day = '2026-12-18';
const live = profile => ({uid:'42',profile});
const directory = {uid:42, score:'1600',maxScoreTheYear:'1640',maxscore:'1810'};

test('a missing timestamp, missing peak or large annual gap must not hide scores',()=>{
  const lone = resolveRatings(live({score:1593}),null,null,day);
  assert.equal(lone.profile.score,1593);
  assert.equal(lone.current.asOf,day);
  const result = resolveRatings({...live({score:1300,yearMaxScore:1680}),meta:{generatedAt:'invalid'}},null,null,day);
  assert.equal(result.profile.score,1300);
  assert.equal(result.profile.yearMaxScore,1680);
});

test('same UID directory restores partial profiles without inventing a rolling peak',()=>{
  const result = resolveRatings(live({score:1540}),directory,null,day);
  assert.deepEqual(result.profile,{score:1600,yearMaxScore:1640,maxScore:1810,last12MaxScore:null});
  assert.deepEqual(result.missing,['last12MaxScore']);
  assert.equal(result.fields.yearMaxScore.source,'同 UID 搜索结果');
  const retry = resolveRatings(live({score:1540}),directory,live({last12MaxScore:1720}),day);
  assert.equal(retry.profile.last12MaxScore,1720);
  assert.deepEqual(retry.missing,[]);
});

test('retry and directory must match UID even with identical names',()=>{
  const wrong = {uid:'420',profile:{last12MaxScore:1700}};
  const result = resolveRatings(live({}),{...directory,uid:'420'},wrong,day);
  assert.equal(result.missing.length,4);
  const previous = resolveRatings(live({}),directory,null,day);
  assert.equal(resolveRatings({uid:'420',profile:{}},null,null,day,previous).missing.length,4);
  assert.equal(resolveRatings(live({}),null,null,day,previous).profile.maxScore,1810);
});

test('complete detail wins and invalid placeholders do not become ratings',()=>{
  const detail={score:1502,yearMaxScore:1612,maxScore:1822,last12MaxScore:1690};
  assert.deepEqual(resolveRatings(live(detail),directory,null,day).profile,detail);
  assert.equal(resolveRatings(live({score:true,yearMaxScore:'—',maxScore:0,last12MaxScore:-7}),null,null,day).missing.length,4);
  assert.equal(resolveRatings(live({maxscore12month:'1712'}),null,null,day).profile.last12MaxScore,1712);
});
