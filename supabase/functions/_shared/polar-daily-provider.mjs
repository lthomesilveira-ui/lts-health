// The dated activity summary is independent of exercise and step samples.
// Polar's calories field includes basal metabolism. Never reconstruct a total.
const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const unavailable = (date, state, http, attempts) => ({
  date, state, http, attempts, kcal: null, steps: null, start: null, end: null, active: null
});
function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return false;
  const d = new Date(date + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === date;
}
function localClock(now) {
  const parts = Object.fromEntries(clock.formatToParts(now).map(({type,value}) => [type,value]));
  return {date: [parts.year, parts.month, parts.day].join('-'),
    seconds: Number(parts.hour)*3600 + Number(parts.minute)*60 + Number(parts.second) + new Date(now).getUTCMilliseconds()/1000};
}
function timestamp(value) {
  if (typeof value !== 'string') return null;
  // AccessLink drops the seconds component on an exact minute.
  const stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ? value + ':00' : value;
  const m = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d{1,9})?$/.exec(stamp);
  if (!m || !validDate(m[1])) return null;
  return {date:m[1], seconds:Number(m[2])*3600 + Number(m[3])*60 + Number(m[4]) + Number(m[5] || 0)};
}
function duration(value) {
  if (typeof value !== 'string' || value.length > 40) return null;
  const parts = /^PT(?=\d)(?:(\d{1,2})H)?(?:(\d{1,4})M)?(?:(\d{1,5}(?:\.\d{1,9})?)S)?$/.exec(value);
  if (!parts) return null;
  return Number(parts[1] || 0)*3600 + Number(parts[2] || 0)*60 + Number(parts[3] || 0) <= 86400 ? value : null;
}

export function classifyDaily(date, payload, now, http = 200, attempts = 1) {
  const fail = state => unavailable(date, state, http, attempts);
  if (!validDate(date)) return fail('date_mismatch');
  if (http === 401) return fail('unauthorized');
  if (http === 403) return fail('forbidden');
  if (http === 204) return fail('no_reading');
  if (http !== 200 || !payload || typeof payload !== 'object' || Array.isArray(payload)) return fail('unavailable');
  const today = localClock(now);
  const {start_time:start, end_time:end, calories:kcal, steps, active_duration} = payload;
  const first = timestamp(start), last = timestamp(end);
  if (date > today.date || (first && first.date !== date) || (last && last.date !== date)) return fail('date_mismatch');
  if (kcal == null || steps == null || kcal === 0 || steps === 0 || start == null || end == null) return fail('no_reading');
  if (!first || !last || !Number.isSafeInteger(kcal) || kcal < 0 || !Number.isSafeInteger(steps) || steps < 0)
    return fail('unavailable');
  if (last.seconds <= first.seconds || (date === today.date && (last.seconds < 60 || last.seconds > today.seconds)))
    return fail('no_reading');
  return {date, state:'valid', http, attempts, kcal, steps, start, end, active:duration(active_duration)};
}

// All retries stay on the same date and host. Long retry windows are left to
// the next scheduler tick. Authorization failures return to the token owner.
export async function readDaily(accessToken, date, {fetcher=fetch, sleep=wait, now=Date.now()}={}) {
  if (!validDate(date) || date > localClock(now).date) return unavailable(date, 'date_mismatch', null, 0);
  if (typeof accessToken !== 'string' || !accessToken.trim()) return unavailable(date, 'unauthorized', null, 0);
  const url = 'https://www.polaraccesslink.com/v3/users/activities/' + date;
  for (let attempts=1; attempts<=3; attempts++) {
    let response;
    try {
      response = await fetcher(url, {method:'GET', redirect:'error', signal:AbortSignal.timeout(9000),
        headers:{Authorization:'Bearer ' + accessToken, Accept:'application/json'}});
    } catch {
      if (attempts === 3) return unavailable(date, 'unavailable', null, attempts);
      await sleep(300 * attempts);
      continue;
    }
    const http = response.status;
    if (http === 200) {
      try {
        if (Number(response.headers?.get('content-length')) > 65536) throw Error();
        const text = await response.text();
        if (text.length > 65536) throw Error();
        return classifyDaily(date, JSON.parse(text), now, http, attempts);
      } catch {
        return unavailable(date, 'unavailable', http, attempts);
      }
    }
    await response.body?.cancel().catch(() => {});
    if (attempts === 3 || ![408,425,429,500,502,503,504].includes(http))
      return classifyDaily(date, null, now, http, attempts);
    const hint = response.headers?.get('retry-after');
    const delay = !hint ? 300*attempts : /^\d+$/.test(hint) ? Number(hint)*1000 : Date.parse(hint) - Number(now);
    if (!Number.isFinite(delay) || delay > 2000) return unavailable(date, 'unavailable', http, attempts);
    await sleep(Math.max(300*attempts,delay));
  }
}
