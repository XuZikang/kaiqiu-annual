// Keep the timeout active while the body is being read, not just until headers arrive.
export function checkAbort(signal) {
  if (signal.aborted) throw signal.reason || new DOMException('已取消查询', 'AbortError');
}

export async function fetchJson(url, signal, timeout) {
  checkAbort(signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, {once:true});
  let expired = false;
  const timer = setTimeout(() => { expired = true; cancel(); }, timeout);
  try {
    const response = await fetch(url, {
      signal: controller.signal, headers: {Accept:'application/json'}, cache:'no-store'
    });
    if (!response.ok) throw new Error('数据服务返回 HTTP ' + response.status + '。');
    const result = await response.json();
    checkAbort(controller.signal);
    return result;
  } catch (error) {
    checkAbort(signal);
    if (expired) throw new DOMException('查询超时', 'TimeoutError');
    if (error instanceof TypeError) throw new Error('无法连接战绩服务，请切换 Wi-Fi 或移动网络，或在系统浏览器中重试。');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

export function replaceContent(node, ...children) {
  node.textContent = '';
  if (children.length) node.append(...children);
}

export function searchTerm(raw) {
  return raw.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\u200b\u200e\u200f\ufeff]/g, '').trim();
}
