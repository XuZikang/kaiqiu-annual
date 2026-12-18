import { fetchJson } from './browser-support.mjs?v=2';

const direct = 'https://chenlongpingpang-github-io-frontend.vercel.app/api';

export async function getJson(path, fields, signal, timeout) {
  const url = new URL(direct + path);
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  const result = await fetchJson(url, signal, timeout);
  if (!result || typeof result !== 'object' || result.code == null)
    throw Object.assign(new Error('数据服务返回的内容不完整。'), {retryable:true});
  if (String(result.code) !== '1') throw Object.assign(new Error(result.msg || '暂时无法查询该选手。'), {
    code: result.code, endpoint: path
  });
  const data = result.data;
  if (path === '/user/lists' ? !Array.isArray(data?.data) :
      String(data?.uid) !== String(fields.uid) || (!data?.profile && !Array.isArray(data?.matches)))
    throw Object.assign(new Error('数据服务没有返回对应选手的有效资料。'), {retryable:true});
  return data;
}
