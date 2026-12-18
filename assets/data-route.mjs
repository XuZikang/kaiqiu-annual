import { fetchJson, checkAbort } from './browser-support.mjs?v=2';

import { is104Error } from './request-retry.mjs?v=2';

const direct = 'https://chenlongpingpang-github-io-frontend.vercel.app/api';

export function createRoute(backup, notify = () => {}, available = async () => true) {
  let preferBackupUntil = 0;
  let unavailableUntil = 0;
  return async function getJson(path, fields, signal, timeout, interactive = true) {
    checkAbort(signal);
    const secondary = preferBackupUntil > Date.now();
    const url = new URL((secondary ? backup : direct) + path);
    for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
    // The caller owns the retry budget. A failed request changes its next destination.
    const limit = !secondary && Date.now() >= unavailableUntil && interactive && path === '/user/lists' ? Math.min(timeout, 6000) : timeout;
    try {
      const result = await fetchJson(url, signal, limit);
      if (!result || typeof result !== 'object' || result.code == null)
        throw Object.assign(new Error('数据服务返回的内容不完整。'), {retryable:true});
      if (String(result.code) !== '1') throw Object.assign(new Error(result.msg || '暂时无法查询该选手。'), {
        code: result.code, endpoint: path
      });
      const data = result.data;
      if (path === '/user/lists' ? !Array.isArray(data?.data) :
          String(data?.uid) !== String(fields.uid) || (!data?.profile && !Array.isArray(data?.matches)))
        throw Object.assign(new Error('数据服务没有返回对应选手的有效资料。'), {retryable:true});
      if (interactive) notify(secondary, false);
      return data;
    } catch (error) {
      checkAbort(signal);
      if (interactive && ((!secondary && is104Error(error)) || error.retryable || error.name === 'TimeoutError') &&
          (typeof navigator === 'undefined' || navigator.onLine !== false) && error.name !== 'AbortError') {
        if (!secondary && Date.now() < unavailableUntil) throw error;
        if (!secondary && !await available(signal)) {
          checkAbort(signal);
          unavailableUntil = Date.now() + 30000;
          throw error;
        }
        checkAbort(signal);
        preferBackupUntil = secondary ? 0 : Date.now() + 10 * 60 * 1000;
        notify(!secondary, true);
      }
      throw error;
    }
  };
}

const backupBase = 'https://zikangxu.site/kq-fallback';
export const getJson = createRoute(backupBase, (secondary, switching) => {
  const label = typeof document !== 'undefined' && document.getElementById('data-route');
  if (label) label.textContent = switching ? '当前线路暂时不可用，重试时将切换线路。'
    : secondary ? '已通过国内备用线路查询。' : '已通过主线路查询。';
}, async signal => {
  try {
    return (await fetchJson(backupBase + '/ready', signal, 2500))?.ready === true;
  } catch {
    checkAbort(signal);
    return false;
  }
});
