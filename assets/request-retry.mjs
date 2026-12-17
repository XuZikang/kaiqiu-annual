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

/** Retry only temporary upstream 104 errors, with a finite, abortable backoff. */
export async function with104Retry(request, { signal, onRetry, delays = [800, 1600] } = {}) {
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (signal?.aborted) throw abortReason(signal);
    try {
      return await request();
    } catch (error) {
      if (signal?.aborted) throw abortReason(signal);
      if (error?.name === 'AbortError' || !is104Error(error) || attempt === delays.length) throw error;
      const delay = delays[attempt];
      onRetry?.({ attempt: attempt + 2, maxAttempts: delays.length + 1, delay });
      await waitForRetry(delay, signal);
    }
  }
}
