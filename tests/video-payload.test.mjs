import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seasonRows,videoPayload} from '../assets/video-payload.mjs';

const day=new Date(Date.now()+8*3600_000).toISOString().slice(0,10);
const row={gameId:'12',eventId:23,date:day,doubles:false,myScore:3,oppScore:1,scoreChange:'-12',oppUid:'31',opponentName:'无关姓名'};
const bundle={uid:'42',profile:{name:'球友',score:1660,yearMaxScore:1655,total:2,birth:'1999'},matches:[row,{...row,gameId:'19',date:'2001-01-01'},row]};
test('仅提交本年去重对局，排除多余个人信息',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({code:1,data:bundle}));
  const body=await videoPayload('42',bundle,bundle.profile,new AbortController().signal);
  assert.equal(body.matches.length,1);
  assert.equal(body.matches[0].scoreChange,-12);
  assert.ok(!('opponentName' in body.matches[0]));
  assert.ok(!('birth' in body.profile));
  assert.equal(seasonRows({...bundle,matches:[row]},day),null);
});
test('错人或反复缺盘时拒绝生成',async t=>{
  const signal=new AbortController().signal;
  await assert.rejects(videoPayload('7',bundle,{},signal),/不匹配/);
  t.mock.method(globalThis,'fetch',async()=>Response.json({code:1,data:{...bundle,matches:[row]}}));
  await assert.rejects(videoPayload('42',bundle,{},signal),/复核未通过/);
});
