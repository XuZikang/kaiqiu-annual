import test from 'node:test';
import assert from 'node:assert/strict';
import {getJson} from '../assets/data-route.mjs';
import {withQueryRetry} from '../assets/request-retry.mjs';

const signal = new AbortController().signal;
const base = 'https://chenlongpingpang-github-io-frontend.vercel.app/api';
test('name search, transient failures and UID lookup use only Vercel', async t => {
  const urls = [];
  t.mock.method(globalThis,'fetch',async url => {
    urls.push(url.href);
    if (urls.length === 1) throw new TypeError('disconnected');
    if (urls.length === 2) return Response.json({code:0,msg:'错误码：104'});
    return Response.json({code:1,data:urls.length === 3 ? {data:[]} : {uid:7,matches:[]}});
  });
  const query = {key:'球友 + A',page:1};
  await withQueryRetry(() => getJson('/user/lists',query,signal,500),{signal,delays:[1,1]});
  await getJson('/player',{uid:7},signal,500);
  const search = base + '/user/lists?' + new URLSearchParams(query);
  assert.deepEqual(urls,[search,search,search,base + '/player?uid=7']);
});
test('rejects wrong UID and malformed listings', async t => {
  t.mock.method(globalThis,'fetch',async()=>Response.json({code:1,data:{uid:9,matches:[]}}));
  await assert.rejects(getJson('/player',{uid:7},signal,500),{retryable:true});
  await assert.rejects(getJson('/user/lists',{key:'A'},signal,500),{retryable:true});
});
test('cancellation before lookup sends no requests',async t=>{
  const stub = t.mock.method(globalThis,'fetch',async()=>Response.json({}));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(getJson('/player',{uid:7},controller.signal,500),{name:'AbortError'});
  assert.equal(stub.mock.callCount(),0);
});
