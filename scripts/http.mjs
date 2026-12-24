export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function get(url, as = 'json') {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await pause(2000 * attempt);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; daily-report)' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res[as]();
    } catch (err) { last = err; }
  }
  throw last;
}
