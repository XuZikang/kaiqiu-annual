export function is104Error(error) {
  return String(error?.code) === '104' || /错误码\s*[:：]?\s*104\b/u.test(String(error?.message || ''));
}

function abortReason(signal) {
  return signal?.reason ?? new DOMException('查询已取消', 'AbortError');
}

function waitForRetry(delay, signal) {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delay);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Background opponent enrichment only retries explicit upstream 104s.
// Limit network retries to a player the visitor actually requested.
export function with104Retry(request, options = {}) {
  return withQueryRetry(request, {...options, retryNetwork:false});
}

export async function withQueryRetry(request, { signal, onRetry, delays = [800, 1600], retryNetwork = true } = {}) {
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (signal?.aborted) throw abortReason(signal);
    try {
      return await request();
    } catch (error) {
      if (signal?.aborted) throw abortReason(signal);
      const transient = is104Error(error) || (retryNetwork && (error?.retryable || error?.name === 'TimeoutError'));
      if (!transient || error?.name === 'AbortError' || attempt === delays.length ||
          (retryNetwork && typeof navigator !== 'undefined' && navigator.onLine === false)) throw error;
      const delay = delays[attempt];
      onRetry?.({ attempt: attempt + 2, maxAttempts: delays.length + 1, delay });
      await waitForRetry(delay, signal);
    }
  }
}
