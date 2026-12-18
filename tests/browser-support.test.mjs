import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJson, replaceContent, searchTerm } from '../assets/browser-support.mjs';

test('phone input normalizes full-width digits and invisible clipboard marks', () => {
  assert.equal(searchTerm(' ７４６\u200b１３２　'), '746132');
  assert.equal(searchTerm(' \ufeff球友 甲\u200f'), '球友 甲');
});

test('refreshes nodes with no replaceChildren support', () => {
  const el = {textContent:'old', append(...nodes) { this.nodes = nodes; }};
  replaceContent(el,'a','b');
  assert.equal(el.textContent,'');
  assert.deepEqual(el.nodes,['a','b']);
});

test('query works without static AbortSignal methods', async t => {
  t.mock.method(AbortSignal,'any',()=>{throw Error('unsupported');});
  t.mock.method(AbortSignal,'timeout',()=>{throw Error('unsupported');});
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({code:1})}));
  assert.deepEqual(await fetchJson('/player',new AbortController().signal,500),{code:1});
});

test('timeout covers a stalled response body and leaves caller signal usable',async t=>{
  const caller = new AbortController();
  t.mock.method(globalThis,'fetch',async (_, {signal})=>({ok:true,json:()=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(new TypeError('interrupted')));
  })}));
  await assert.rejects(fetchJson('/player',caller.signal,10),{name:'TimeoutError'});
  assert.equal(caller.signal.aborted,false);
});

test('starting a new search cancels the pending request without a network error',async t=>{
  const caller = new AbortController();
  t.mock.method(globalThis,'fetch',(_, {signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(new TypeError('interrupted')));
  }));
  const pending = fetchJson('/player',caller.signal,500);
  caller.abort();
  await assert.rejects(pending,{name:'AbortError'});
});
