/**
 * 安全随机数工具：全部基于 Web Crypto 的 crypto.getRandomValues，
 * 全项目不使用 Math.random。
 */

const UINT32_RANGE = 0x100000000; // 2^32

export class RandomUnavailableError extends Error {
  constructor() {
    super('当前环境不支持加密安全随机数（crypto.getRandomValues）');
    this.name = 'RandomUnavailableError';
    this.code = 'NO_CRYPTO';
  }
}

export function getCrypto() {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new RandomUnavailableError();
  }
  return cryptoObj;
}

/**
 * 返回 [0, maxExclusive) 内的均匀随机整数。
 * 使用拒绝采样消除取模偏差（modulo bias）：只接受落在
 * floor(2^32 / n) * n 范围内的 32 位随机值。
 */
export function secureRandomInt(maxExclusive) {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError(`secureRandomInt: 需要正整数上界，收到 ${maxExclusive}`);
  }
  if (maxExclusive > UINT32_RANGE) {
    throw new RangeError('secureRandomInt: 上界不能超过 2^32');
  }

  const cryptoObj = getCrypto();
  const limit = Math.floor(UINT32_RANGE / maxExclusive) * maxExclusive;
  const buffer = new Uint32Array(1);
  let value;
  do {
    cryptoObj.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return value % maxExclusive;
}

/** 从数组或字符串中均匀随机取一个元素 */
export function securePick(sequence) {
  const length = sequence.length;
  if (!length) {
    throw new RangeError('securePick: 序列不能为空');
  }
  return sequence[secureRandomInt(length)];
}

/** 原地 Fisher–Yates 洗牌，随机源同样来自 secureRandomInt */
export function secureShuffle(array) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = secureRandomInt(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

/** 生成十六进制随机串（用于记录 ID，不用于密码本体） */
export function secureHex(byteLength = 8) {
  const cryptoObj = getCrypto();
  const bytes = new Uint8Array(byteLength);
  cryptoObj.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
