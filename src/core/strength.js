/**
 * 强度评估：
 *  - 熵值 bits = 长度 × log2(字符池大小)
 *  - 0–100% 进度值以 128 bit 为满格
 *  - 等级：弱 < 28 bit ≤ 一般 < 50 bit ≤ 良好 < 70 bit ≤ 强
 *  - 附带“离线暴力破解耗时”估算（假设 1e11 次/秒，取需要尝试一半空间）
 */

import { CHARSETS } from './charset.js';

export const MAX_DISPLAY_BITS = 128;
export const DEFAULT_GUESS_RATE = 1e11; // 每秒猜测次数（离线 GPU 量级）

const SECONDS_PER_YEAR = 365.25 * 24 * 60 * 60;

export const STRENGTH_LEVELS = Object.freeze([
  Object.freeze({ level: 'weak', label: '弱', upperBits: 28 }),
  Object.freeze({ level: 'fair', label: '一般', upperBits: 50 }),
  Object.freeze({ level: 'good', label: '良好', upperBits: 70 }),
  Object.freeze({ level: 'strong', label: '强', upperBits: Infinity }),
]);

/** 未传入字符池大小时，按密码实际包含的字符类别估算池大小 */
export function detectPoolSize(password) {
  const text = typeof password === 'string' ? password : '';
  let size = 0;
  if (/[a-z]/.test(text)) size += CHARSETS.lowercase.length;
  if (/[A-Z]/.test(text)) size += CHARSETS.uppercase.length;
  if (/[0-9]/.test(text)) size += CHARSETS.numbers.length;
  if (/[^A-Za-z0-9]/.test(text)) size += CHARSETS.symbols.length;
  return size;
}

export function classifyStrength(bits) {
  const value = Number.isFinite(bits) ? bits : 0;
  for (const level of STRENGTH_LEVELS) {
    if (value < level.upperBits) {
      return level;
    }
  }
  return STRENGTH_LEVELS[STRENGTH_LEVELS.length - 1];
}

function formatNumber(value) {
  if (value >= 100) {
    return String(Math.round(value));
  }
  if (value >= 10) {
    return value.toFixed(1).replace(/\.0$/, '');
  }
  return value.toFixed(2).replace(/\.?0+$/, '');
}

/** 把秒数格式化为中文可读时长 */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 1) {
    return '瞬间';
  }
  if (seconds < 60) {
    return `${Math.round(seconds)} 秒`;
  }
  if (seconds < 3600) {
    return `${Math.round(seconds / 60)} 分钟`;
  }
  if (seconds < 86400) {
    return `${Math.round(seconds / 3600)} 小时`;
  }
  if (seconds < SECONDS_PER_YEAR) {
    return `${Math.round(seconds / 86400)} 天`;
  }
  const years = seconds / SECONDS_PER_YEAR;
  if (years < 1e4) {
    return `${formatNumber(years)} 年`;
  }
  if (years < 1e8) {
    return `${formatNumber(years / 1e4)} 万年`;
  }
  if (years < 1e12) {
    return `${formatNumber(years / 1e8)} 亿年`;
  }
  if (years < 1e16) {
    return `${formatNumber(years / 1e12)} 万亿年`;
  }
  return '超过 1 亿亿年';
}

/** 估算暴力破解时间（平均需尝试一半的密钥空间） */
export function estimateCrackTime(bits, guessesPerSecond = DEFAULT_GUESS_RATE) {
  if (!Number.isFinite(bits) || bits <= 0) {
    return { seconds: 0, text: '瞬间' };
  }
  const seconds = Math.pow(2, bits) / 2 / Math.max(1, guessesPerSecond);
  return { seconds, text: formatDuration(seconds) };
}

/**
 * 分析密码强度。
 * @param {string} password 密码原文
 * @param {number} [poolSize] 生成时使用的字符池大小（由生成器返回，最准确）
 */
export function analyzeStrength(password, poolSize) {
  const text = typeof password === 'string' ? password : '';
  const effectivePool =
    Number.isFinite(poolSize) && poolSize >= 2 ? poolSize : detectPoolSize(text);

  const rawBits = text.length === 0 || effectivePool < 2 ? 0 : text.length * Math.log2(effectivePool);
  const bits = Math.round(rawBits * 10) / 10;
  const score = Math.min(100, Math.round((rawBits / MAX_DISPLAY_BITS) * 100));
  const { level, label } = classifyStrength(rawBits);
  const crackTime = estimateCrackTime(rawBits);

  return {
    bits,
    score,
    level,
    label,
    poolSize: effectivePool,
    crackTime,
  };
}
