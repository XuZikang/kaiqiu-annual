import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchJson} from '../assets/browser-support.mjs';
import {withQueryRetry,with104Retry} from '../assets/request-retry.mjs';

test('recovers from a connection reset and interrupted JSON body',async t=>{
  let attempts=0;
  const signal=new AbortController().signal;
  t.mock.method(globalThis,'fetch',async()=>{
    attempts++;
    if(attempts===1)throw new TypeError('failed to fetch');
    if(attempts===2)return new Response('{"code":');
    return Response.json({code:1});
  });
  assert.deepEqual(await withQueryRetry(()=>fetchJson('/player',signal,500),{delays:[1,1],signal}),{code:1});
  assert.equal(attempts,3);
});

test('timeouts and temporary gateway failures are bounded, persistent 4xx are not retried',async t=>{
  for(const [status,expected] of [[408,2],[502,2],[503,2],[504,2],[403,1],[429,1]]){
    const signal=new AbortController().signal;
    const stub=t.mock.method(globalThis,'fetch',async()=>new Response('',{status}));
    await assert.rejects(withQueryRetry(()=>fetchJson('/player',signal,500),{delays:[1],signal}),{httpStatus:status});
    assert.equal(stub.mock.callCount(),expected);
    stub.mock.restore();
  }
});

test('background lookups do not amplify connection failures',async()=>{
  let count=0;
  await assert.rejects(with104Retry(async()=>{count++;throw Object.assign(new Error('offline'),{retryable:true});},{delays:[1]}));
  assert.equal(count,1);
});

test('changing player stops automatic retries during backoff',async()=>{
  const controller=new AbortController();
  let count=0;
  await assert.rejects(withQueryRetry(async()=>{
    count++;throw Object.assign(new Error('disconnected'),{retryable:true});
  },{signal:controller.signal,onRetry:()=>controller.abort()}),{name:'AbortError'});
  assert.equal(count,1);
});
