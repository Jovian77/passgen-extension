/**
 * 字符集与选项常量：生成器、强度评估与界面共用同一份定义。
 */

export const CHARSET_KEYS = Object.freeze(['uppercase', 'lowercase', 'numbers', 'symbols']);

export const CHARSETS = Object.freeze({
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  // 与参考实现保持一致：去掉引号、反斜杠等容易在表单/命令行中引发转义的符号
  symbols: '!@#$%^&*()_+-=[]{}|;:,.<>?',
});

/** 勾选“排除易混淆字符”后，从每个字符集中移除这些字符 */
export const AMBIGUOUS_CHARS = '0Oo1lIi|';

export const LENGTH_MIN = 4;
export const LENGTH_MAX = 64;

export const DEFAULT_OPTIONS = Object.freeze({
  length: 16,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeAmbiguous: false,
});

/**
 * 快速预设，对应参考页面的 Simple / Strong / Ultra Secure / 6-Digit PIN。
 */
export const PRESETS = Object.freeze([
  Object.freeze({
    id: 'simple',
    name: '简易',
    hint: '12 位',
    options: Object.freeze({
      length: 12,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: false,
      excludeAmbiguous: false,
    }),
  }),
  Object.freeze({
    id: 'standard',
    name: '标准',
    hint: '16 位',
    options: Object.freeze({
      length: 16,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeAmbiguous: false,
    }),
  }),
  Object.freeze({
    id: 'strong',
    name: '高强度',
    hint: '24 位',
    options: Object.freeze({
      length: 24,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeAmbiguous: false,
    }),
  }),
  Object.freeze({
    id: 'pin',
    name: 'PIN',
    hint: '6 位',
    options: Object.freeze({
      length: 6,
      uppercase: false,
      lowercase: false,
      numbers: true,
      symbols: false,
      excludeAmbiguous: false,
    }),
  }),
]);
