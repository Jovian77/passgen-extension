/**
 * 核心逻辑单元测试（无第三方依赖，直接 node tests/run-tests.mjs 运行）
 * 覆盖：生成器、随机数均匀性、强度评估、选项清洗、本地存储适配器。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { AMBIGUOUS_CHARS, CHARSETS, DEFAULT_OPTIONS, LENGTH_MAX, LENGTH_MIN, PRESETS } from '../src/core/charset.js';
import { buildCharsets, generatePassword, normalizeOptions, validateOptions, ERROR_CODES, areOptionsEqual } from '../src/core/generator.js';
import { secureRandomInt } from '../src/core/random.js';
import { analyzeStrength, classifyStrength, detectPoolSize, estimateCrackTime, formatDuration } from '../src/core/strength.js';
import {
  HISTORY_LIMIT,
  createChromeStorageAdapter,
  createDefaultAdapter,
  createMemoryStorage,
  createWebStorageAdapter,
  pushHistory,
  sanitizeState,
  STORAGE_KEY,
} from '../src/core/storage.js';

const results = [];
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed += 1;
    results.push({ name, ok: false, error });
    console.log(`  ✗ ${name}`);
    console.log(`    ${error && error.message ? error.message : error}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

/* ------------------------------------------------------------------ */
section('生成器 · 基本约束');

await test('默认选项生成 16 位密码，且包含四类字符', () => {
  for (let i = 0; i < 50; i += 1) {
    const result = generatePassword(DEFAULT_OPTIONS);
    assert.equal(result.ok, true);
    assert.equal(result.password.length, 16);
    assert.match(result.password, /[A-Z]/);
    assert.match(result.password, /[a-z]/);
    assert.match(result.password, /[0-9]/);
    assert.match(result.password, /[^A-Za-z0-9]/);
    // 所有字符都在允许的字符池里
    const allowed = new Set(Object.values(CHARSETS).join(''));
    for (const ch of result.password) {
      assert.ok(allowed.has(ch), `出现未允许字符: ${JSON.stringify(ch)}`);
    }
  }
});

await test('selected 字符集 = 输出字符集（不泄露未勾选类型）', () => {
  const options = { length: 40, uppercase: false, lowercase: true, numbers: true, symbols: false, excludeAmbiguous: false };
  for (let i = 0; i < 30; i += 1) {
    const { password } = generatePassword(options);
    assert.match(password, /^[a-z0-9]+$/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[0-9]/);
  }
});

await test('排除易混淆字符后，输出中不出现 0 O o 1 l I |', () => {
  const options = { length: 64, uppercase: true, lowercase: true, numbers: true, symbols: true, excludeAmbiguous: true };
  for (let i = 0; i < 50; i += 1) {
    const { password, ok } = generatePassword(options);
    assert.equal(ok, true);
    for (const ch of password) {
      assert.ok(!AMBIGUOUS_CHARS.includes(ch), `出现易混淆字符: ${JSON.stringify(ch)}`);
    }
    // 四类字符依然都有代表
    assert.match(password, /[A-Z]/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[0-9]/);
    assert.match(password, /[^A-Za-z0-9]/);
  }
});

await test('字符集构建：过滤易混淆字符后每种字符集仍非空', () => {
  const sets = buildCharsets({ length: 8, uppercase: true, lowercase: true, numbers: true, symbols: true, excludeAmbiguous: true });
  assert.equal(sets.length, 4);
  for (const set of sets) {
    assert.ok(set.chars.length > 0);
    for (const ch of set.chars) {
      assert.ok(!AMBIGUOUS_CHARS.includes(ch));
    }
  }
});

await test('长度边界 4 和 64 均可生成', () => {
  const min = generatePassword({ ...DEFAULT_OPTIONS, length: LENGTH_MIN });
  const max = generatePassword({ ...DEFAULT_OPTIONS, length: LENGTH_MAX });
  assert.equal(min.ok, true);
  assert.equal(min.password.length, LENGTH_MIN);
  assert.equal(max.ok, true);
  assert.equal(max.password.length, LENGTH_MAX);
});

await test('每次生成结果不重复（1000 次无碰撞）', () => {
  const seen = new Set();
  for (let i = 0; i < 1000; i += 1) {
    const { password } = generatePassword(DEFAULT_OPTIONS);
    assert.ok(!seen.has(password), '出现重复密码');
    seen.add(password);
  }
});

await test('所有预设均可生成且符合各自的字符集约束', () => {
  for (const preset of PRESETS) {
    const result = generatePassword(preset.options);
    assert.equal(result.ok, true, `预设 ${preset.id} 失败`);
    assert.equal(result.password.length, preset.options.length);
    if (!preset.options.symbols) assert.match(result.password, /^[A-Za-z0-9]+$/);
    if (preset.id === 'pin') assert.match(result.password, /^[0-9]+$/);
  }
});

/* ------------------------------------------------------------------ */
section('生成器 · 错误处理与清洗');

await test('全部字符集关闭 → NO_CHARSET，不生成空密码', () => {
  const result = generatePassword({ ...DEFAULT_OPTIONS, uppercase: false, lowercase: false, numbers: false, symbols: false });
  assert.equal(result.ok, false);
  assert.equal(result.code, ERROR_CODES.NO_CHARSET);
  assert.ok(result.message.includes('至少'));
});

await test('长度越界/非整数 → INVALID_LENGTH', () => {
  for (const bad of [0, 3, 65, 999, 12.5, NaN, Infinity, '12']) {
    const result = generatePassword({ ...DEFAULT_OPTIONS, length: bad });
    assert.equal(result.ok, false, `长度 ${bad} 应被拒绝`);
    assert.equal(result.code, ERROR_CODES.INVALID_LENGTH);
  }
});

await test('normalizeOptions：把任意脏数据清洗为合法选项', () => {
  assert.deepEqual(normalizeOptions(null), { ...DEFAULT_OPTIONS });
  assert.equal(normalizeOptions({ length: 999 }).length, LENGTH_MAX);
  assert.equal(normalizeOptions({ length: -5 }).length, LENGTH_MIN);
  assert.equal(normalizeOptions({ length: '20' }).length, 20);
  assert.equal(normalizeOptions({ length: 12.6 }).length, 13);
  assert.equal(normalizeOptions({ length: '' }).length, DEFAULT_OPTIONS.length);
  assert.equal(normalizeOptions({ length: 'abc' }).length, DEFAULT_OPTIONS.length);
  // 非布尔值回退默认
  assert.equal(normalizeOptions({ uppercase: 'yes' }).uppercase, DEFAULT_OPTIONS.uppercase);
  // 全关时回退默认字符集
  const allOff = normalizeOptions({ uppercase: false, lowercase: false, numbers: false, symbols: false });
  assert.equal(allOff.uppercase && allOff.lowercase && allOff.numbers && allOff.symbols, true);
});

await test('validateOptions 与 areOptionsEqual', () => {
  assert.equal(validateOptions(DEFAULT_OPTIONS).ok, true);
  assert.equal(validateOptions({ ...DEFAULT_OPTIONS, length: 2 }).ok, false);
  assert.equal(areOptionsEqual(DEFAULT_OPTIONS, { ...DEFAULT_OPTIONS }), true);
  assert.equal(areOptionsEqual(DEFAULT_OPTIONS, { ...DEFAULT_OPTIONS, length: 15 }), false);
  assert.equal(areOptionsEqual(DEFAULT_OPTIONS, { ...DEFAULT_OPTIONS, excludeAmbiguous: true }), false);
  assert.equal(areOptionsEqual(DEFAULT_OPTIONS, null), false);
});

await test('密码类型分布大致均匀（首字符类型不偏向某一类）', () => {
  // 每种字符集都先塞一个字符再洗牌：统计第一个字符的类型，四类都应出现
  const counts = { upper: 0, lower: 0, digit: 0, symbol: 0 };
  const options = { length: 12, uppercase: true, lowercase: true, numbers: true, symbols: true, excludeAmbiguous: false };
  const N = 4000;
  for (let i = 0; i < N; i += 1) {
    const ch = generatePassword(options).password[0];
    if (/[A-Z]/.test(ch)) counts.upper += 1;
    else if (/[a-z]/.test(ch)) counts.lower += 1;
    else if (/[0-9]/.test(ch)) counts.digit += 1;
    else counts.symbol += 1;
  }
  // 每类理论概率：1/12 + (11/12)*(26/90) ≈ 0.348（字母），数字/符号更低。
  // 这里只做粗粒度检查：四类都必须出现，没有任何一类占比超过 50%。
  for (const key of Object.keys(counts)) {
    assert.ok(counts[key] > 0, `${key} 一次都没出现: ${JSON.stringify(counts)}`);
    assert.ok(counts[key] / N < 0.5, `${key} 占比异常: ${JSON.stringify(counts)}`);
  }
});

/* ------------------------------------------------------------------ */
section('随机数 · 均匀性与无取模偏差');

await test('secureRandomInt 参数校验', () => {
  assert.throws(() => secureRandomInt(0), RangeError);
  assert.throws(() => secureRandomInt(-3), RangeError);
  assert.throws(() => secureRandomInt(1.5), RangeError);
  assert.throws(() => secureRandomInt(2 ** 33), RangeError);
});

await test('secureRandomInt 落在 [0, n) 且各值分布均匀（卡方粗检）', () => {
  const n = 10;
  const N = 60000;
  const counts = new Array(n).fill(0);
  for (let i = 0; i < N; i += 1) {
    const v = secureRandomInt(n);
    assert.ok(Number.isInteger(v) && v >= 0 && v < n);
    counts[v] += 1;
  }
  const expected = N / n;
  const chi2 = counts.reduce((sum, c) => sum + ((c - expected) ** 2) / expected, 0);
  // df=9, 99.9% 临界值约 27.9；取 40 作为宽松阈值，避免偶发误报
  assert.ok(chi2 < 40, `卡方值过大: ${chi2.toFixed(2)} counts=${JSON.stringify(counts)}`);
});

await test('secureRandomInt 对大上界（如 62）也均匀', () => {
  const n = 95;
  const N = 95000;
  const counts = new Array(n).fill(0);
  for (let i = 0; i < N; i += 1) counts[secureRandomInt(n)] += 1;
  const expected = N / n;
  const chi2 = counts.reduce((sum, c) => sum + ((c - expected) ** 2) / expected, 0);
  // df=94，均值 94；阈值 160 足够宽松
  assert.ok(chi2 < 160, `卡方值过大: ${chi2.toFixed(2)}`);
});

/* ------------------------------------------------------------------ */
section('强度评估');

await test('熵值计算：长度 × log2(字符池)', () => {
  // 16 位、池 90（A-Z a-z 0-9 + 26 符号）→ 16*log2(90) ≈ 103.8
  const s = analyzeStrength('Ab3!'.repeat(4), 90);
  assert.equal(s.bits, Math.round(16 * Math.log2(90) * 10) / 10);
  assert.equal(s.score, Math.min(100, Math.round((16 * Math.log2(90) / 128) * 100)));
  assert.equal(s.level, 'strong');
});

await test('强度分级阈值', () => {
  assert.equal(classifyStrength(0).level, 'weak');
  assert.equal(classifyStrength(27.9).level, 'weak');
  assert.equal(classifyStrength(28).level, 'fair');
  assert.equal(classifyStrength(49.9).level, 'fair');
  assert.equal(classifyStrength(50).level, 'good');
  assert.equal(classifyStrength(69.9).level, 'good');
  assert.equal(classifyStrength(70).level, 'strong');
  assert.equal(classifyStrength(200).level, 'strong');
});

await test('短密码 / 纯数字 PIN 被正确判为弱', () => {
  assert.equal(analyzeStrength('123456').level, 'weak'); // 6*log2(10)=19.9
  assert.equal(analyzeStrength('abc').level, 'weak');
  assert.equal(analyzeStrength('').bits, 0);
  assert.equal(analyzeStrength('').score, 0);
  assert.equal(analyzeStrength('').level, 'weak');
});

await test('detectPoolSize 按实际字符类别估算', () => {
  assert.equal(detectPoolSize('abc'), 26);
  assert.equal(detectPoolSize('abcABC'), 52);
  assert.equal(detectPoolSize('abcABC123'), 62);
  assert.equal(detectPoolSize('abcABC123!'), 62 + CHARSETS.symbols.length);
  assert.equal(detectPoolSize(''), 0);
});

await test('暴力破解时间格式化', () => {
  assert.equal(formatDuration(0.2), '瞬间');
  assert.equal(formatDuration(10), '10 秒');
  assert.equal(formatDuration(600), '10 分钟');
  assert.equal(formatDuration(7200), '2 小时');
  assert.equal(formatDuration(86400 * 30), '30 天');
  assert.ok(formatDuration(86400 * 365.25 * 500).includes('年'));
  assert.ok(formatDuration(86400 * 365.25 * 1e9).includes('亿年'));
  assert.equal(estimateCrackTime(0).text, '瞬间');
  assert.ok(estimateCrackTime(100).seconds > 0);
});

/* ------------------------------------------------------------------ */
section('本地存储与历史');

await test('sanitizeState：损坏数据回退默认值', () => {
  for (const bad of [null, undefined, 'x', 42, [], { options: 'bad' }, { history: 'nope' }]) {
    const s = sanitizeState(bad);
    assert.deepEqual(s.options, { ...DEFAULT_OPTIONS });
    assert.deepEqual(s.history, []);
    assert.equal(s.autoGenerate, true);
  }
});

await test('sanitizeState：过滤非法历史条目并截断到上限', () => {
  const many = Array.from({ length: 50 }, (_, i) => ({
    id: `id-${i}`,
    password: `Passw0rd!${i}`,
    options: DEFAULT_OPTIONS,
    strength: { bits: 100, score: 80, level: 'strong', label: '强' },
    created: new Date().toISOString(),
  }));
  const s = sanitizeState({ history: [null, { password: '' }, { password: 123 }, ...many] });
  assert.equal(s.history.length, HISTORY_LIMIT);
  assert.equal(s.history[0].id, 'id-0');
  assert.equal(s.history[0].strength.label, '强');
  // 缺少 strength 的合法条目会被补齐
  const patched = sanitizeState({ history: [{ password: 'good-Pass-123', options: DEFAULT_OPTIONS }] });
  assert.equal(patched.history.length, 1);
  assert.ok(patched.history[0].strength.bits > 0);
  assert.ok(patched.history[0].id.length > 0);
});

await test('pushHistory：新条目在最前、去重、超限截断', () => {
  let history = [];
  const strength = { bits: 80, score: 63, level: 'strong', label: '强' };
  for (let i = 0; i < 30; i += 1) {
    history = pushHistory(history, `Pass-${i}-Ab3!`, DEFAULT_OPTIONS, strength);
  }
  assert.equal(history.length, HISTORY_LIMIT);
  assert.equal(history[0].password, 'Pass-29-Ab3!');
  assert.equal(history[HISTORY_LIMIT - 1].password, 'Pass-10-Ab3!');
  // 相同密码不重复堆积
  const before = history.length;
  history = pushHistory(history, 'Pass-29-Ab3!', DEFAULT_OPTIONS, strength);
  assert.equal(history.length, before);
  assert.equal(history.filter((h) => h.password === 'Pass-29-Ab3!').length, 1);
});

await test('内存适配器：保存后读回一致', async () => {
  const adapter = createMemoryStorage();
  const state = { options: { ...DEFAULT_OPTIONS, length: 24 }, autoGenerate: false, history: [] };
  const saved = await adapter.save(state);
  assert.equal(saved.ok, true);
  const loaded = await adapter.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.state.options.length, 24);
  assert.equal(loaded.state.autoGenerate, false);
});

await test('chrome.storage.local 适配器：正常读写与异常兜底', async () => {
  // 模拟 chrome.storage.local
  let store = {};
  const mockArea = {
    async get(key) {
      return { [key]: store[key] };
    },
    async set(obj) {
      store = { ...store, ...obj };
    },
  };
  const adapter = createChromeStorageAdapter(mockArea);
  const saved = await adapter.save({ options: { ...DEFAULT_OPTIONS, length: 20 }, autoGenerate: true, history: [] });
  assert.equal(saved.ok, true);
  assert.equal(store[STORAGE_KEY].options.length, 20);
  const loaded = await adapter.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.state.options.length, 20);

  // 读取抛错 → 返回默认状态 + 错误信息
  const brokenLoad = createChromeStorageAdapter({ async get() { throw new Error('boom'); }, async set() {} });
  const r = await brokenLoad.load();
  assert.equal(r.ok, false);
  assert.equal(r.code, 'STORAGE_READ');
  assert.deepEqual(r.state.options, { ...DEFAULT_OPTIONS });

  // 写入抛错（如配额超限）→ 返回错误而不是抛出
  const brokenSave = createChromeStorageAdapter({ async get() { return {}; }, async set() { throw new Error('QUOTA_BYTES'); } });
  const w = await brokenSave.save({});
  assert.equal(w.ok, false);
  assert.equal(w.code, 'STORAGE_WRITE');
});

await test('localStorage 适配器：正常读写 + 损坏 JSON 不崩溃', async () => {
  const backing = new Map();
  const mockWin = {
    localStorage: {
      getItem: (k) => (backing.has(k) ? backing.get(k) : null),
      setItem: (k, v) => backing.set(k, String(v)),
      removeItem: (k) => backing.delete(k),
    },
  };
  const adapter = createWebStorageAdapter(mockWin);
  assert.equal(adapter.available, true);
  const okLoad = await adapter.load();
  assert.equal(okLoad.ok, true);
  assert.deepEqual(okLoad.state.options, { ...DEFAULT_OPTIONS });

  await adapter.save({ options: { ...DEFAULT_OPTIONS, length: 32 }, autoGenerate: false, history: [] });
  const reloaded = await adapter.load();
  assert.equal(reloaded.state.options.length, 32);
  assert.equal(reloaded.state.autoGenerate, false);

  backing.set(STORAGE_KEY, '{not valid json');
  const corrupt = await adapter.load();
  assert.equal(corrupt.ok, false);
  assert.equal(corrupt.code, 'STORAGE_PARSE');
  assert.deepEqual(corrupt.state.options, { ...DEFAULT_OPTIONS });

  // localStorage 抛错（隐私模式）→ available=false，save 返回 STORAGE_UNAVAILABLE 而不抛
  const throwingWin = {
    localStorage: {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('SecurityError'); },
      removeItem() { throw new Error('SecurityError'); },
    },
  };
  const unavailable = createWebStorageAdapter(throwingWin);
  assert.equal(unavailable.available, false);
  const res = await unavailable.save({});
  assert.equal(res.ok, false);
  assert.equal(res.code, 'STORAGE_UNAVAILABLE');
});

await test('createDefaultAdapter 在无 chrome 环境下回退到 localStorage/内存', () => {
  const adapter = createDefaultAdapter({});
  assert.ok(['local', 'memory'].includes(adapter.kind));
});

/* ------------------------------------------------------------------ */
section('代码卫生');

await test('核心目录不包含 Math.random 调用', () => {
  const root = path.dirname(fileURLToPath(import.meta.url));
  for (const file of ['charset.js', 'random.js', 'generator.js', 'strength.js', 'storage.js']) {
    const text = readFileSync(path.join(root, '..', 'src', 'core', file), 'utf8');
    assert.ok(!/Math\.random\s*\(/.test(text), `${file} 中出现了 Math.random`);
  }
});

await test('manifest.json 关键字段齐全且路径存在', () => {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const manifest = JSON.parse(readFileSync(path.join(root, '..', 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name && manifest.version && manifest.description);
  assert.ok(Array.isArray(manifest.permissions) && manifest.permissions.includes('storage'));
  assert.equal(manifest.action.default_popup, 'src/popup/popup.html');
  for (const size of ['16', '32', '48', '128']) {
    assert.ok(manifest.icons[size].endsWith(`icon${size}.png`));
  }
  // 引用的文件真实存在
  const fs = readFileSync;
  fs(path.join(root, '..', manifest.action.default_popup), 'utf8');
  fs(path.join(root, '..', manifest.background.service_worker), 'utf8');
  for (const p of Object.values(manifest.icons)) {
    fs(path.join(root, '..', p));
  }
});

await test('popup.js 引用的 DOM ID 在 popup.html 中都存在', () => {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const html = readFileSync(path.join(root, '..', 'src', 'popup', 'popup.html'), 'utf8');
  const js = readFileSync(path.join(root, '..', 'src', 'popup', 'popup.js'), 'utf8');
  const ids = [...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 10);
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `popup.html 缺少 id="${id}"`);
  }
});

/* ------------------------------------------------------------------ */
console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}：${results.length - failed}/${results.length}`);
if (failed > 0) {
  process.exitCode = 1;
}
