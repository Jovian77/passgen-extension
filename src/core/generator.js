/**
 * 密码生成主逻辑：
 *  - 校验选项
 *  - 从每个已启用字符集各取至少 1 个字符，再补齐到目标长度
 *  - 用安全随机数进行 Fisher–Yates 洗牌打乱顺序
 * 所有失败都通过 { ok: false, code, message } 返回，不抛异常给界面层。
 */

import {
  AMBIGUOUS_CHARS,
  CHARSET_KEYS,
  CHARSETS,
  DEFAULT_OPTIONS,
  LENGTH_MAX,
  LENGTH_MIN,
} from './charset.js';
import { secureRandomInt, secureShuffle } from './random.js';

export const ERROR_CODES = Object.freeze({
  NO_CHARSET: 'NO_CHARSET',
  INVALID_LENGTH: 'INVALID_LENGTH',
  LENGTH_TOO_SHORT: 'LENGTH_TOO_SHORT',
  NO_CRYPTO: 'NO_CRYPTO',
  GENERATION_FAILED: 'GENERATION_FAILED',
});

function failure(code, message) {
  return { ok: false, code, message };
}

function readBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeLength(value) {
  if (value === '' || value === null || value === undefined) {
    return DEFAULT_OPTIONS.length;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return DEFAULT_OPTIONS.length;
  }
  return Math.min(LENGTH_MAX, Math.max(LENGTH_MIN, Math.round(number)));
}

/**
 * 清洗任意来源的选项（本地存储、预设、界面输入），保证输出始终合法：
 *  - 长度取整并夹在 [LENGTH_MIN, LENGTH_MAX]
 *  - 布尔项只接受真正的布尔值，其余回退到默认值
 *  - 不允许四种字符类型全部关闭（回退为默认字符集）
 */
export function normalizeOptions(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const options = {
    length: normalizeLength(source.length),
    uppercase: readBoolean(source.uppercase, DEFAULT_OPTIONS.uppercase),
    lowercase: readBoolean(source.lowercase, DEFAULT_OPTIONS.lowercase),
    numbers: readBoolean(source.numbers, DEFAULT_OPTIONS.numbers),
    symbols: readBoolean(source.symbols, DEFAULT_OPTIONS.symbols),
    excludeAmbiguous: readBoolean(source.excludeAmbiguous, DEFAULT_OPTIONS.excludeAmbiguous),
  };

  if (!CHARSET_KEYS.some((key) => options[key])) {
    options.uppercase = DEFAULT_OPTIONS.uppercase;
    options.lowercase = DEFAULT_OPTIONS.lowercase;
    options.numbers = DEFAULT_OPTIONS.numbers;
    options.symbols = DEFAULT_OPTIONS.symbols;
  }
  return options;
}

/** 过滤掉易混淆字符 */
export function filterAmbiguous(chars) {
  if (!AMBIGUOUS_CHARS) {
    return chars;
  }
  let result = '';
  for (const char of chars) {
    if (!AMBIGUOUS_CHARS.includes(char)) {
      result += char;
    }
  }
  return result;
}

/** 按启用状态构造字符集列表，过滤易混淆字符后返回 [{ key, chars }] */
export function buildCharsets(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const excludeAmbiguous = Boolean(opts.excludeAmbiguous);
  const sets = [];
  for (const key of CHARSET_KEYS) {
    if (!opts[key]) {
      continue;
    }
    const chars = excludeAmbiguous ? filterAmbiguous(CHARSETS[key]) : CHARSETS[key];
    if (chars.length > 0) {
      sets.push({ key, chars });
    }
  }
  return sets;
}

/** 严格校验：不合法时返回 { ok: false, code, message } */
export function validateOptions(options) {
  const opts = options && typeof options === 'object' ? options : {};
  if (!Number.isInteger(opts.length) || opts.length < LENGTH_MIN || opts.length > LENGTH_MAX) {
    return failure(
      ERROR_CODES.INVALID_LENGTH,
      `密码长度需为 ${LENGTH_MIN}–${LENGTH_MAX} 之间的整数`,
    );
  }

  const sets = buildCharsets(opts);
  if (sets.length === 0) {
    return failure(ERROR_CODES.NO_CHARSET, '至少需要选择一种字符类型');
  }
  if (opts.length < sets.length) {
    // 防御性检查：当前常量（最小长度 4、最多 4 种字符集）下不会触发，
    // 但如果以后放宽范围，这里能避免生成的密码超长。
    return failure(
      ERROR_CODES.LENGTH_TOO_SHORT,
      `当前选择了 ${sets.length} 种字符类型，密码长度至少为 ${sets.length} 位`,
    );
  }
  return { ok: true };
}

/** 比较两份选项是否完全一致（用于高亮当前预设） */
export function areOptionsEqual(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (a.length !== b.length) {
    return false;
  }
  if (Boolean(a.excludeAmbiguous) !== Boolean(b.excludeAmbiguous)) {
    return false;
  }
  return CHARSET_KEYS.every((key) => Boolean(a[key]) === Boolean(b[key]));
}

/**
 * 生成密码。
 * 成功：{ ok: true, password, length, poolSize, charsetCount }
 * 失败：{ ok: false, code, message }
 */
export function generatePassword(options) {
  const validation = validateOptions(options);
  if (!validation.ok) {
    return validation;
  }

  try {
    const sets = buildCharsets(options);
    const pool = sets.map((set) => set.chars).join('');
    const characters = [];

    // 1) 每个已启用字符集先放 1 个字符，保证密码包含所有选中的类型
    for (const set of sets) {
      characters.push(set.chars[secureRandomInt(set.chars.length)]);
    }
    // 2) 其余位置从合并字符池中随机补齐
    while (characters.length < options.length) {
      characters.push(pool[secureRandomInt(pool.length)]);
    }
    // 3) 安全洗牌打乱顺序，避免“每类第一个字符固定在前”的可预测结构
    secureShuffle(characters);

    return {
      ok: true,
      password: characters.join(''),
      length: options.length,
      poolSize: pool.length,
      charsetCount: sets.length,
    };
  } catch (error) {
    if (error && error.code === ERROR_CODES.NO_CRYPTO) {
      return failure(ERROR_CODES.NO_CRYPTO, error.message);
    }
    return failure(
      ERROR_CODES.GENERATION_FAILED,
      `生成密码时出错：${error && error.message ? error.message : String(error)}`,
    );
  }
}
