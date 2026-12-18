import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoute} from '../assets/data-route.mjs';
import {withQueryRetry} from '../assets/request-retry.mjs';

const backup = 'https://backup.example/api';
const search = {key:'球友 + A', page:1};
const signal = new AbortController().signal;
test('connection failure routes both name and subsequent UID to backup, then recovers',async t=>{
  const get=createRoute(backup);
  const urls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url);
    if ([1,4].includes(urls.length)) throw new TypeError('offline');
    return Response.json({code:1,data:url.pathname.endsWith('lists')?{data:[]}:{uid:7,matches:[]}});
  });
  const run=(path,fields)=>withQueryRetry(()=>get(path,fields,signal,500),{signal,delays:[1]});
  await run('/user/lists',search);
  await run('/player',{uid:7});
  await run('/player',{uid:7});
  assert.deepEqual(urls.map(u=>u.hostname==='backup.example'),[false,true,true,true,false]);
  assert.equal(urls[1].searchParams.get('key'),search.key);
  assert.equal(urls[2].search,'?uid=7');
});
test('aborts, business errors and background requests never change the preferred route',async t=>{
  const get=createRoute(backup);
  const c=new AbortController();
  let count=0;
  t.mock.method(globalThis,'fetch',async url=>{
    assert.notEqual(url.hostname,'backup.example');
    count++;
    if(count===1)c.abort();
    if(count<=2)throw new TypeError('offline');
    return Response.json({code:102});
  });
  await assert.rejects(get('/user/lists',search,c.signal,500),{name:'AbortError'});
  await assert.rejects(get('/user/lists',search,signal,500,false),{retryable:true});
  for(let i=0;i<2;i++)await assert.rejects(get('/user/lists',search,signal,500),{code:102});
});
test('invalid UID cannot leak through on either route',async t=>{
  const get=createRoute(backup);
  t.mock.method(globalThis,'fetch',async()=>Response.json({code:1,data:{uid:9,profile:{}}}));
  await assert.rejects(withQueryRetry(()=>get('/player',{uid:7},signal,500),{signal,delays:[1]}),{retryable:true});
});
test('temporary 104 message and timeout switch routes without multiplying retries',async t=>{
  for (const mode of ['104','timeout']) {
    const get=createRoute(backup);
    const stub=t.mock.method(globalThis,'fetch',async (url,{signal})=>{
      if (url.hostname==='backup.example') return Response.json({code:1,data:{data:[]}});
      if (mode==='104') return Response.json({code:0,msg:'内部错误，错误码：104'});
      return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
    });
    await withQueryRetry(()=>get('/user/lists',search,signal,50),{signal,delays:[1]});
    assert.equal(stub.mock.callCount(),2);
    stub.mock.restore();
  }
});
test('backup 104 after a primary outage retries the reachable route',async t=>{
  const get=createRoute(backup);
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url.hostname);
    if(url.hostname!=='backup.example') throw new TypeError('offline');
    if(calls.length===2) return Response.json({code:0,msg:'错误码：104'});
    return Response.json({code:1,data:{data:[]}});
  });
  await withQueryRetry(()=>get('/user/lists',search,signal,500),{signal,delays:[1,1]});
  assert.deepEqual(calls.slice(1),['backup.example','backup.example']);
});
test('an unavailable relay never receives search parameters',async t=>{
  const get=createRoute(backup,()=>{},async()=>false);
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url.hostname);
    if(calls.length===1)throw new TypeError('offline');
    return Response.json({code:1,data:{data:[]}});
  });
  await withQueryRetry(()=>get('/user/lists',search,signal,500),{signal,delays:[1]});
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
});
