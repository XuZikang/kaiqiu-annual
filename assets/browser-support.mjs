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
    if (!response.ok) {
      throw Object.assign(new Error('数据服务返回 HTTP ' + response.status + '。'), {
        httpStatus: response.status,
        retryable: [408, 500, 502, 503, 504].includes(response.status)
      });
    }
    const result = await response.json();
    checkAbort(controller.signal);
    return result;
  } catch (error) {
    checkAbort(signal);
    if (expired) throw new DOMException('查询超时', 'TimeoutError');
    if (error instanceof TypeError || error instanceof SyntaxError) {
      const interrupted = error instanceof SyntaxError;
      throw Object.assign(new Error(interrupted ? '数据服务返回的内容不完整。' : '浏览器没有收到战绩服务的有效响应。'), {
        retryable: true, kind: interrupted ? 'invalid-json' : 'connection'
      });
    }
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
