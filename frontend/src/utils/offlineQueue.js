// Progress saves made offline, sent when the connection returns. Only the latest per item
// is kept: progress is a position, not a log. firstAt (the first offline save for the item)
// and queuedAt go along as playedFrom / playedTo, so the play history (Stats, Recap) counts
// the whole offline stretch at the time it was played.
const KEY = 'plinthio_progress_queue';

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function write(queue) {
  try {
    if (Object.keys(queue).length) localStorage.setItem(KEY, JSON.stringify(queue));
    else localStorage.removeItem(KEY);
  } catch (e) {
    // Storage unavailable.
  }
}

export function queueProgress(url, data) {
  const queue = read();
  const now = Date.now();
  queue[url] = { data, queuedAt: now, firstAt: queue[url]?.firstAt || now };
  write(queue);
}

let flushing = false;
export async function flushProgressQueue(api) {
  if (flushing || !navigator.onLine) return;
  const queue = read();
  const urls = Object.keys(queue);
  if (!urls.length) return;
  flushing = true;
  try {
    for (const url of urls) {
      try {
        const { data, queuedAt, firstAt } = queue[url];
        const body = data && typeof data === 'object' ? { ...data, playedFrom: firstAt || queuedAt, playedTo: queuedAt } : data;
        await api.post(url, body, { _fromQueue: true });
        const latest = read();
        // Only drop it if nothing newer was queued for the same item meanwhile.
        if (latest[url]?.queuedAt === queue[url].queuedAt) {
          delete latest[url];
          write(latest);
        }
      } catch (err) {
        if (!err.response) break; // Still offline.
        // Rejected (e.g. item gone): don't retry, but keep any newer save for the item.
        const latest = read();
        if (latest[url]?.queuedAt === queue[url].queuedAt) {
          delete latest[url];
          write(latest);
        }
      }
    }
  } finally {
    flushing = false;
  }
}
