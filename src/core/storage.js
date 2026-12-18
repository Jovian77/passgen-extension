/**
 * 本地存储层：
 *  - 插件环境（需要确认与弹窗共享）使用 chrome.storage.local
 *  - 普通网页预览环境降级为 window.localStorage
 *  - 所有读写都经过清洗，损坏的数据不会让界面崩溃
 *  - 提供 createMemoryStorage 供单元测试使用
 */

import { DEFAULT_OPTIONS } from './charset.js';
import { generatePassword, normalizeOptions } from './generator.js';
import { secureHex } from './random.js';
import { analyzeStrength } from './strength.js';

export const STORAGE_KEY = 'spg_state_v1';
export const HISTORY_LIMIT = 20;

let idCounter = 0;

/** 生成记录 ID：优先使用安全随机数，环境不支持时退回时间戳 + 递增序号 */
function nextId(now = Date.now()) {
  try {
    return `${now}-${secureHex(4)}`;
  } catch (error) {
    idCounter += 1;
    return `${now}-${idCounter.toString(36)}`;
  }
}

function createDefaultState() {
  return {
    options: { ...DEFAULT_OPTIONS },
    autoGenerate: true,
    history: [],
  };
}

function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }
  const password = typeof entry.password === 'string' ? entry.password : '';
  if (password.length === 0 || password.length > 256) {
    return null;
  }

  const options = normalizeOptions(entry.options);
  let strength = entry.strength;
  const validStrength =
    strength &&
    typeof strength === 'object' &&
    Number.isFinite(strength.bits) &&
    typeof strength.label === 'string' &&
    typeof strength.level === 'string';
  if (!validStrength) {
    strength = analyzeStrength(password);
  }

  const created =
    typeof entry.created === 'string' && !Number.isNaN(Date.parse(entry.created))
      ? entry.created
      : new Date().toISOString();

  return {
    id: typeof entry.id === 'string' && entry.id ? entry.id : nextId(),
    password,
    options,
    strength: {
      bits: strength.bits,
      score: Number.isFinite(strength.score) ? strength.score : 0,
      level: strength.level,
      label: strength.label,
    },
    created,
  };
}

/** 清洗整个状态对象，返回保证合法的状态 */
export function sanitizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const options = normalizeOptions(raw.options);
  const autoGenerate = typeof raw.autoGenerate === 'boolean' ? raw.autoGenerate : true;
  const list = Array.isArray(raw.history) ? raw.history : [];
  const history = [];
  for (const item of list) {
    const clean = sanitizeHistoryEntry(item);
    if (clean) {
      history.push(clean);
    }
    if (history.length >= HISTORY_LIMIT) {
      break;
    }
  }
  return { options, autoGenerate, history };
}

/** 新增一条历史记录（相同密码去重到最近一条，超出上限时截断） */
export function pushHistory(history, password, options, strength, now = new Date()) {
  const entry = {
    id: nextId(now.getTime()),
    password,
    options: normalizeOptions(options),
    strength: {
      bits: strength.bits,
      score: strength.score,
      level: strength.level,
      label: strength.label,
    },
    created: now.toISOString(),
  };
  const rest = (Array.isArray(history) ? history : []).filter(
    (item) => item && item.password !== password,
  );
  return [entry, ...rest].slice(0, HISTORY_LIMIT);
}

function storageError(code, error) {
  return {
    ok: false,
    code,
    message: error && error.message ? error.message : String(error),
  };
}

/** Chrome / Edge / Firefox 的 chrome.storage.local 适配器 */
export function createChromeStorageAdapter(area) {
  return {
    kind: 'chrome',
    async load() {
      try {
        const result = await area.get(STORAGE_KEY);
        return { ok: true, state: sanitizeState(result ? result[STORAGE_KEY] : undefined) };
      } catch (error) {
        return { ...storageError('STORAGE_READ', error), state: createDefaultState() };
      }
    },
    async save(state) {
      try {
        await area.set({ [STORAGE_KEY]: sanitizeState(state) });
        return { ok: true };
      } catch (error) {
        return storageError('STORAGE_WRITE', error);
      }
    },
  };
}

/** 普通网页预览环境的 localStorage 适配器（带内存兜底） */
export function createWebStorageAdapter(win) {
  let backing = null;
  let available = false;
  try {
    backing = win.localStorage;
    const probe = '__spg_probe__';
    backing.setItem(probe, '1');
    backing.removeItem(probe);
    available = true;
  } catch (error) {
    available = false;
  }

  const memory = new Map();

  return {
    kind: 'local',
    available,
    async load() {
      try {
        if (!available) {
          return { ok: false, code: 'STORAGE_UNAVAILABLE', message: '浏览器本地存储不可用', state: createDefaultState() };
        }
        const raw = backing.getItem(STORAGE_KEY);
        if (!raw) {
          return { ok: true, state: createDefaultState() };
        }
        return { ok: true, state: sanitizeState(JSON.parse(raw)) };
      } catch (error) {
        return { ...storageError('STORAGE_PARSE', error), state: createDefaultState() };
      }
    },
    async save(state) {
      const json = JSON.stringify(sanitizeState(state));
      try {
        if (!available) {
          memory.set(STORAGE_KEY, json);
          return storageError('STORAGE_UNAVAILABLE', '浏览器本地存储不可用，设置仅在本次会话生效');
        }
        backing.setItem(STORAGE_KEY, json);
        return { ok: true };
      } catch (error) {
        // QuotaExceededError 等
        return storageError('STORAGE_WRITE', error);
      }
    },
  };
}

/** 纯内存适配器，供单元测试与极端降级场景使用 */
export function createMemoryStorage(initialState) {
  let state = sanitizeState(initialState);
  return {
    kind: 'memory',
    async load() {
      return { ok: true, state };
    },
    async save(next) {
      state = sanitizeState(next);
      return { ok: true };
    },
  };
}

/** 在插件环境中安全地取得 chrome.storage.local（不可用时返回 null） */
export function getChromeStorageArea() {
  try {
    const chromeApi = typeof globalThis !== 'undefined' ? globalThis.chrome : undefined;
    if (chromeApi && chromeApi.storage && chromeApi.storage.local) {
      return chromeApi.storage.local;
    }
  } catch (error) {
    // 某些上下文访问 chrome 对象会抛错，按不可用处理
  }
  return null;
}

/** 便捷方法：按环境自动选择适配器 */
export function createDefaultAdapter(win = typeof globalThis !== 'undefined' ? globalThis : undefined) {
  const area = getChromeStorageArea();
  if (area) {
    return createChromeStorageAdapter(area);
  }
  if (win) {
    return createWebStorageAdapter(win);
  }
  return createMemoryStorage();
}

/** 生成一条“保险”的随机密码（用于界面自检与初始占位） */
export function previewPassword(options) {
  return generatePassword(options);
}
