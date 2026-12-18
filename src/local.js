// Quản lý thiết lập chế độ 2 Người Chơi Offline (chung máy + tùy chỉnh tên).
// Module thuần không phụ thuộc DOM để có thể kiểm thử trực tiếp bằng Node.

export const DEFAULT_LOCAL_NAMES = ['Người chơi 1', 'Người chơi 2'];
export const MAX_PLAYER_NAME_LEN = 24;
export const LOCAL_NAMES_STORAGE_KEY = 'pocket-clash-3d:local-names';

export function normalizePlayerName(raw, fallback = DEFAULT_LOCAL_NAMES[0]) {
  const clean = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_PLAYER_NAME_LEN)
    .trim();
  return clean || fallback;
}

export function validateLocalNames(raw1, raw2) {
  const n1 = normalizePlayerName(raw1, DEFAULT_LOCAL_NAMES[0]);
  const n2 = normalizePlayerName(raw2, DEFAULT_LOCAL_NAMES[1]);
  if (n1.toLocaleLowerCase('vi') === n2.toLocaleLowerCase('vi')) {
    return {
      ok: false,
      error: 'Tên hai người chơi không được trùng nhau để tránh nhầm lẫn.',
      names: [n1, n2],
    };
  }
  return { ok: true, error: '', names: [n1, n2] };
}

export function swapLocalNames(raw1, raw2) {
  return [String(raw2 ?? ''), String(raw1 ?? '')];
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis?.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSavedLocalNames(storage) {
  const store = resolveStorage(storage);
  if (!store || typeof store.getItem !== 'function') return { p1: '', p2: '' };
  try {
    const raw = store.getItem(LOCAL_NAMES_STORAGE_KEY);
    if (!raw) return { p1: '', p2: '' };
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        p1: typeof parsed[0] === 'string' ? parsed[0].slice(0, MAX_PLAYER_NAME_LEN) : '',
        p2: typeof parsed[1] === 'string' ? parsed[1].slice(0, MAX_PLAYER_NAME_LEN) : '',
      };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        p1: typeof parsed.p1 === 'string' ? parsed.p1.slice(0, MAX_PLAYER_NAME_LEN) : '',
        p2: typeof parsed.p2 === 'string' ? parsed.p2.slice(0, MAX_PLAYER_NAME_LEN) : '',
      };
    }
    return { p1: '', p2: '' };
  } catch {
    return { p1: '', p2: '' };
  }
}

export function saveLocalNames(names, storage) {
  const store = resolveStorage(storage);
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    const p1 = Array.isArray(names)
      ? String(names[0] ?? '').slice(0, MAX_PLAYER_NAME_LEN)
      : String(names?.p1 ?? '').slice(0, MAX_PLAYER_NAME_LEN);
    const p2 = Array.isArray(names)
      ? String(names[1] ?? '').slice(0, MAX_PLAYER_NAME_LEN)
      : String(names?.p2 ?? '').slice(0, MAX_PLAYER_NAME_LEN);
    store.setItem(LOCAL_NAMES_STORAGE_KEY, JSON.stringify([p1, p2]));
    return true;
  } catch {
    return false;
  }
}

export function nextLocalStarter(prevStarter) {
  return prevStarter === 0 ? 1 : 0;
}
