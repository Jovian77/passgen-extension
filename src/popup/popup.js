/**
 * 弹窗控制器：把 core 层的纯逻辑接到 DOM 上。
 *  - 仅在选项变化时生成新密码（自动生成开关控制）
 *  - 设置与最近生成的密码副本自动保存到本地（防抖写入）
 *  - 复制、显示/隐藏、长度输入校验、错误横幅、Toast 提示
 */

import { LENGTH_MAX, LENGTH_MIN, PRESETS } from '../core/charset.js';
import { areOptionsEqual, generatePassword, normalizeOptions } from '../core/generator.js';
import {
  createDefaultAdapter,
  pushHistory,
  sanitizeState,
} from '../core/storage.js';
import { analyzeStrength } from '../core/strength.js';

const $ = (id) => document.getElementById(id);

const dom = {
  errorBanner: $('error-banner'),
  errorBannerText: $('error-banner-text'),
  errorBannerClose: $('error-banner-close'),
  autoGenerate: $('auto-generate'),
  passwordDisplay: $('password-display'),
  toggleVisibility: $('toggle-visibility'),
  copyBtn: $('copy-btn'),
  copyBtnLabel: $('copy-btn-label'),
  generateBtn: $('generate-btn'),
  strengthLabel: $('strength-label'),
  strengthBar: $('strength-bar'),
  strengthFill: $('strength-fill'),
  strengthBits: $('strength-bits'),
  strengthCrack: $('strength-crack'),
  presetGrid: $('preset-grid'),
  lengthRange: $('length-range'),
  lengthNumber: $('length-number'),
  lengthError: $('length-error'),
  optUppercase: $('opt-uppercase'),
  optLowercase: $('opt-lowercase'),
  optNumbers: $('opt-numbers'),
  optSymbols: $('opt-symbols'),
  optAmbiguous: $('opt-ambiguous'),
  charsetError: $('charset-error'),
  historyCount: $('history-count'),
  historyToggle: $('history-toggle'),
  historyClear: $('history-clear'),
  historyBody: $('history-body'),
  historyList: $('history-list'),
  historyEmpty: $('history-empty'),
  toast: $('toast'),
};

const state = {
  options: normalizeOptions({}),
  autoGenerate: true,
  history: [],
  password: '',
  poolSize: 0,
  strength: null,
  placeholder: '',
  visible: true,
  copied: false,
  historyExpanded: false,
};

const adapter = createDefaultAdapter();

/* ---------------- 通用界面辅助 ---------------- */

let toastTimer = null;
function showToast(message, variant = 'info') {
  dom.toast.textContent = message;
  dom.toast.className = `toast is-visible${variant === 'success' ? ' is-success' : variant === 'error' ? ' is-error' : ''}`;
  dom.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.classList.remove('is-visible');
    setTimeout(() => {
      if (!dom.toast.classList.contains('is-visible')) {
        dom.toast.hidden = true;
      }
    }, 220);
  }, 1800);
}

let bannerTimer = null;
function showErrorBanner(message) {
  dom.errorBannerText.textContent = message;
  dom.errorBanner.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideErrorBanner, 6000);
}

function hideErrorBanner() {
  clearTimeout(bannerTimer);
  dom.errorBanner.hidden = true;
}

/* ---------------- 持久化（防抖） ---------------- */

let saveTimer = null;
let pendingSave = false;

function scheduleSave() {
  pendingSave = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void flushSave();
  }, 250);
}

async function flushSave() {
  pendingSave = false;
  clearTimeout(saveTimer);
  const result = await adapter.save({
    options: state.options,
    autoGenerate: state.autoGenerate,
    history: state.history,
  });
  if (!result.ok) {
    showErrorBanner(`保存设置失败：${result.message || result.code}`);
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    if (pendingSave) {
      void flushSave();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pendingSave) {
      void flushSave();
    }
  });
}

/* ---------------- 渲染 ---------------- */

function renderPresets() {
  dom.presetGrid.textContent = '';
  for (const preset of PRESETS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset-btn';
    button.dataset.preset = preset.id;
    button.title = `${preset.name}：${preset.hint}，点击套用`;

    const name = document.createElement('span');
    name.className = 'preset-name';
    name.textContent = preset.name;
    const hint = document.createElement('span');
    hint.className = 'preset-hint';
    hint.textContent = preset.hint;
    button.append(name, hint);

    button.addEventListener('click', () => applyPreset(preset.id));
    dom.presetGrid.appendChild(button);
  }
  highlightPreset();
}

function highlightPreset() {
  const active = PRESETS.find((preset) => areOptionsEqual(preset.options, state.options));
  for (const button of dom.presetGrid.querySelectorAll('.preset-btn')) {
    button.classList.toggle('is-active', Boolean(active && button.dataset.preset === active.id));
  }
}

function syncControlsFromState() {
  const { options } = state;
  dom.autoGenerate.checked = state.autoGenerate;
  dom.lengthRange.value = String(options.length);
  updateRangeFill();
  if (document.activeElement !== dom.lengthNumber) {
    dom.lengthNumber.value = String(options.length);
  }
  dom.optUppercase.checked = options.uppercase;
  dom.optLowercase.checked = options.lowercase;
  dom.optNumbers.checked = options.numbers;
  dom.optSymbols.checked = options.symbols;
  dom.optAmbiguous.checked = options.excludeAmbiguous;
  updateLengthError();
  updateCharsetError();
  highlightPreset();
}

function updateRangeFill() {
  const value = Number(dom.lengthRange.value);
  const percent = ((value - LENGTH_MIN) / (LENGTH_MAX - LENGTH_MIN)) * 100;
  dom.lengthRange.style.setProperty('--fill', `${Math.max(0, Math.min(100, percent))}%`);
}

function updateLengthError() {
  const message = dom.lengthNumber.dataset.error || '';
  dom.lengthError.textContent = message;
  dom.lengthError.hidden = message === '';
  dom.lengthNumber.classList.toggle('is-invalid', message !== '');
}

function updateCharsetError() {
  const noneSelected =
    !state.options.uppercase &&
    !state.options.lowercase &&
    !state.options.numbers &&
    !state.options.symbols;
  dom.charsetError.hidden = !noneSelected;
}

function renderPassword() {
  const display = dom.passwordDisplay;
  display.classList.remove('is-error', 'is-masked', 'is-placeholder');
  if (!state.password) {
    if (state.placeholder) {
      display.textContent = state.placeholder;
      display.classList.add('is-placeholder');
    } else {
      display.textContent = '生成失败';
      display.classList.add('is-error');
    }
  } else if (state.visible) {
    display.textContent = state.password;
  } else {
    display.textContent = '•'.repeat(state.password.length);
    display.classList.add('is-masked');
  }
  dom.toggleVisibility.setAttribute('aria-pressed', String(!state.visible));
  dom.toggleVisibility.setAttribute('aria-label', state.visible ? '隐藏密码' : '显示密码');
  dom.toggleVisibility.title = state.visible ? '隐藏密码' : '显示密码';
  const eyeOpen = dom.toggleVisibility.querySelector('.eye-open');
  const eyeOff = dom.toggleVisibility.querySelector('.eye-off');
  if (eyeOpen && eyeOff) {
    eyeOpen.hidden = !state.visible;
    eyeOff.hidden = state.visible;
  }
}

function selectPasswordText() {
  if (!state.password || !state.visible || typeof window.getSelection !== 'function') {
    return;
  }
  try {
    const range = document.createRange();
    range.selectNodeContents(dom.passwordDisplay);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  } catch (error) {
    // 选中失败不影响复制按钮
  }
}

function renderStrength() {
  const strength = state.strength;
  if (!strength) {
    dom.strengthLabel.textContent = '—';
    dom.strengthLabel.removeAttribute('data-level');
    dom.strengthFill.style.width = '0%';
    dom.strengthFill.className = 'strength-fill level-weak';
    dom.strengthBar.setAttribute('aria-valuenow', '0');
    dom.strengthBits.textContent = '熵值 — bit';
    dom.strengthCrack.textContent = '离线破解约 —';
    return;
  }
  dom.strengthLabel.textContent = `${strength.label}（${strength.score}%）`;
  dom.strengthLabel.dataset.level = strength.level;
  dom.strengthFill.style.width = `${strength.score}%`;
  dom.strengthFill.className = `strength-fill level-${strength.level}`;
  dom.strengthBar.setAttribute('aria-valuenow', String(strength.score));
  dom.strengthBits.textContent = `熵值 ${strength.bits} bit · 字符池 ${strength.poolSize}`;
  dom.strengthCrack.textContent = `离线破解约 ${strength.crackTime.text}`;
}

function buildHistoryItem(entry) {
  const li = document.createElement('li');
  li.className = 'history-item';
  li.dataset.id = entry.id;

  const dot = document.createElement('span');
  dot.className = `history-dot level-${entry.strength.level}`;
  dot.title = `强度：${entry.strength.label}（${entry.strength.bits} bit）`;

  const code = document.createElement('code');
  code.className = 'history-password';
  code.textContent = entry.password;
  code.title = entry.password;

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'history-copy';
  copy.textContent = '复制';
  copy.setAttribute('aria-label', `复制历史密码（${entry.password.length} 位）`);
  copy.addEventListener('click', () => {
    void copyText(entry.password, { button: copy, defaultLabel: '复制' });
  });

  li.append(dot, code, copy);
  return li;
}

function renderHistory() {
  dom.historyCount.textContent = `(${state.history.length})`;
  dom.historyClear.hidden = state.history.length === 0;
  dom.historyList.textContent = '';
  for (const entry of state.history) {
    dom.historyList.appendChild(buildHistoryItem(entry));
  }
  dom.historyEmpty.hidden = state.history.length > 0;
  dom.historyBody.hidden = !state.historyExpanded;
  dom.historyToggle.textContent = state.historyExpanded ? '收起' : '展开';
  dom.historyToggle.setAttribute('aria-expanded', String(state.historyExpanded));
}

function toggleHistory() {
  state.historyExpanded = !state.historyExpanded;
  renderHistory();
}

/* ---------------- 核心动作 ---------------- */

// 连续拖动滑块 / 快速切换选项时，用防抖避免历史记录被中间状态刷屏
let historyRecordTimer = null;

function recordHistoryDebounced() {
  clearTimeout(historyRecordTimer);
  historyRecordTimer = setTimeout(() => {
    recordCurrentToHistory();
    scheduleSave();
  }, 450);
}

function recordCurrentToHistory() {
  if (!state.password || !state.strength) {
    return;
  }
  const latest = state.history[0];
  if (latest && latest.password === state.password) {
    return;
  }
  state.history = pushHistory(
    state.history,
    state.password,
    state.options,
    state.strength,
  );
  renderHistory();
}

function commitOptions(nextOptions, { regenerate = true } = {}) {
  state.options = normalizeOptions(nextOptions);
  syncControlsFromState();
  if (regenerate && state.autoGenerate) {
    regeneratePassword({ record: 'deferred' });
  }
  scheduleSave();
}

function regeneratePassword({ record = true } = {}) {
  const result = generatePassword(state.options);
  if (!result.ok) {
    state.password = '';
    state.poolSize = 0;
    state.strength = null;
    state.placeholder = '';
    showErrorBanner(result.message);
    renderPassword();
    renderStrength();
    return;
  }

  state.password = result.password;
  state.poolSize = result.poolSize;
  state.strength = analyzeStrength(result.password, result.poolSize);
  state.placeholder = '';

  if (record === true) {
    clearTimeout(historyRecordTimer);
    recordCurrentToHistory();
    scheduleSave();
  } else if (record === 'deferred') {
    recordHistoryDebounced();
  }

  renderPassword();
  renderStrength();
}

function applyPreset(presetId) {
  const preset = PRESETS.find((item) => item.id === presetId);
  if (!preset) {
    return;
  }
  commitOptions({ ...preset.options });
}

function handleManualGenerate() {
  dom.generateBtn.classList.add('is-busy');
  setTimeout(() => dom.generateBtn.classList.remove('is-busy'), 520);
  // 当“自动生成”关闭时，手动点击依然要生成并记录
  regeneratePassword({ record: true });
}

/* ---------------- 复制 ---------------- */

async function copyText(text, { button, defaultLabel } = {}) {
  if (!text) {
    showToast('没有可复制的内容', 'error');
    return false;
  }

  let copied = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch (error) {
    copied = false;
  }

  if (!copied) {
    // 降级方案：隐藏 textarea + execCommand('copy')
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-1000px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      copied = document.execCommand('copy');
      document.body.removeChild(textarea);
    } catch (error) {
      copied = false;
    }
  }

  if (!copied) {
    showToast('复制失败，请手动选中密码后复制', 'error');
    return false;
  }

  if (button) {
    button.textContent = '已复制';
    setTimeout(() => {
      if (button.isConnected) {
        button.textContent = defaultLabel || '复制';
      }
    }, 1400);
  }
  showToast('已复制到剪贴板', 'success');
  return true;
}

async function handleCopyCurrent() {
  const shownText = state.password;
  const ok = await copyText(shownText);
  if (!ok) {
    return;
  }
  if (state.copied) {
    return;
  }
  state.copied = true;
  dom.copyBtn.classList.add('is-copied');
  dom.copyBtnLabel.textContent = '已复制';
  setTimeout(() => {
    state.copied = false;
    dom.copyBtn.classList.remove('is-copied');
    dom.copyBtnLabel.textContent = '复制密码';
  }, 1400);
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  dom.autoGenerate.addEventListener('change', () => {
    state.autoGenerate = dom.autoGenerate.checked;
    if (state.autoGenerate) {
      // 重新开启自动生成时，立即按当前选项生成一个新密码
      regeneratePassword({ record: true });
    }
    scheduleSave();
  });

  dom.generateBtn.addEventListener('click', handleManualGenerate);
  dom.copyBtn.addEventListener('click', () => {
    void handleCopyCurrent();
  });

  dom.toggleVisibility.addEventListener('click', () => {
    state.visible = !state.visible;
    renderPassword();
  });

  // 点击密码文本时自动全选，方便手动复制
  dom.passwordDisplay.addEventListener('click', () => {
    selectPasswordText();
  });

  dom.lengthRange.addEventListener('input', () => {
    const value = Number(dom.lengthRange.value);
    dom.lengthNumber.value = String(value);
    dom.lengthNumber.dataset.error = '';
    updateLengthError();
    commitOptions({ ...state.options, length: value });
  });

  // 输入长度：允许中间态（空/越界）不立刻纠正，失焦或回车时钳制并提示
  dom.lengthNumber.addEventListener('input', () => {
    const raw = dom.lengthNumber.value.trim();
    const parsed = Number(raw);
    let error = '';
    if (raw === '' || !Number.isFinite(parsed) || !Number.isInteger(parsed)) {
      error = `请输入 ${LENGTH_MIN}–${LENGTH_MAX} 的整数`;
    } else if (parsed < LENGTH_MIN || parsed > LENGTH_MAX) {
      error = `长度需在 ${LENGTH_MIN}–${LENGTH_MAX} 之间`;
    }
    dom.lengthNumber.dataset.error = error;
    updateLengthError();
    if (error) {
      return;
    }
    dom.lengthRange.value = String(parsed);
    updateRangeFill();
    commitOptions({ ...state.options, length: parsed });
  });

  const finalizeLengthInput = () => {
    const raw = dom.lengthNumber.value.trim();
    const parsed = Number(raw);
    const outlier = raw === '' || !Number.isFinite(parsed) || parsed < LENGTH_MIN || parsed > LENGTH_MAX;
    if (outlier) {
      // 越界值钳制回合法范围，并给出提示
      const clamped = Number.isFinite(parsed)
        ? Math.min(LENGTH_MAX, Math.max(LENGTH_MIN, Math.round(parsed)))
        : state.options.length;
      showToast(`长度已调整为 ${clamped}`, 'info');
      dom.lengthNumber.value = String(clamped);
      dom.lengthNumber.dataset.error = '';
      updateLengthError();
      dom.lengthRange.value = String(clamped);
      updateRangeFill();
      commitOptions({ ...state.options, length: clamped });
    } else if (Math.round(parsed) !== parsed) {
      const clamped = Math.min(LENGTH_MAX, Math.max(LENGTH_MIN, Math.round(parsed)));
      dom.lengthNumber.value = String(clamped);
      dom.lengthRange.value = String(clamped);
      updateRangeFill();
      commitOptions({ ...state.options, length: clamped });
    }
  };

  dom.lengthNumber.addEventListener('blur', finalizeLengthInput);
  dom.lengthNumber.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      dom.lengthNumber.blur();
    }
  });

  const charsetBindings = [
    [dom.optUppercase, 'uppercase'],
    [dom.optLowercase, 'lowercase'],
    [dom.optNumbers, 'numbers'],
    [dom.optSymbols, 'symbols'],
  ];

  for (const [input, key] of charsetBindings) {
    input.addEventListener('change', () => {
      const next = { ...state.options, [key]: input.checked };
      const anySelected =
        next.uppercase || next.lowercase || next.numbers || next.symbols;

      if (!anySelected) {
        // 不允许全部关闭：回退本次操作并提示
        input.checked = true;
        updateCharsetError();
        showToast('至少需要保留一种字符类型', 'error');
        return;
      }
      updateCharsetError();
      commitOptions(next);
    });
  }

  dom.optAmbiguous.addEventListener('change', () => {
    commitOptions({ ...state.options, excludeAmbiguous: dom.optAmbiguous.checked });
  });

  dom.historyClear.addEventListener('click', () => {
    if (state.history.length === 0) {
      return;
    }
    // 二次确认：第一次点击将按钮变为“再点一次确认清空”，避免阻塞式 confirm
    if (!dom.historyClear.dataset.armed) {
      dom.historyClear.dataset.armed = '1';
      dom.historyClear.textContent = '再点一次确认清空';
      setTimeout(() => {
        if (!dom.historyClear.isConnected) {
          return;
        }
        delete dom.historyClear.dataset.armed;
        dom.historyClear.textContent = '清空';
      }, 2600);
      return;
    }
    delete dom.historyClear.dataset.armed;
    dom.historyClear.textContent = '清空';
    state.history = [];
    renderHistory();
    scheduleSave();
    showToast('已清空最近生成的密码', 'success');
  });

  dom.errorBannerClose.addEventListener('click', hideErrorBanner);
  dom.historyToggle.addEventListener('click', toggleHistory);

  document.addEventListener('keydown', (event) => {
    // 仅当焦点不在输入框内时才启用全局快捷键
    const target = event.target;
    const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (event.key === 'Escape') {
      if (inInput && target.blur) {
        target.blur();
      }
      return;
    }
    if (inInput) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
      // 不拦截浏览器复制行为，只在用户未选中文本时复制当前密码
      const selection = typeof window.getSelection === 'function' ? String(window.getSelection()) : '';
      if (!selection) {
        event.preventDefault();
        void handleCopyCurrent();
      }
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g') {
      event.preventDefault();
      handleManualGenerate();
    }
  });
}

/* ---------------- 初始化 ---------------- */

async function init() {
  renderPresets();
  bindEvents();

  let loadResult;
  try {
    loadResult = await adapter.load();
  } catch (error) {
    loadResult = {
      ok: false,
      code: 'STORAGE_READ',
      message: error && error.message ? error.message : String(error),
      state: sanitizeState(undefined),
    };
  }

  if (!loadResult.ok) {
    showErrorBanner(`读取本地设置失败，已使用默认配置：${loadResult.message || loadResult.code}`);
  }
  const loaded = loadResult.state || sanitizeState(undefined);

  state.options = loaded.options;
  state.autoGenerate = loaded.autoGenerate;
  state.history = loaded.history;

  renderHistory();
  if (state.autoGenerate) {
    regeneratePassword({ record: true });
  } else {
    // 自动生成关闭时：显示上次的密码（若历史里有），不重新生成也不记录
    const last = state.history[0];
    if (last) {
      state.password = last.password;
      state.poolSize = 0;
      state.placeholder = '';
      state.strength = analyzeStrength(last.password);
      renderPassword();
      renderStrength();
    } else {
      state.password = '';
      state.strength = null;
      state.placeholder = '自动生成已关闭，点击“重新生成”';
      renderPassword();
      renderStrength();
    }
  }
  syncControlsFromState();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      void init();
    });
  } else {
    void init();
  }
}

// 供自动化测试调用的最小调试出口（仅网页预览环境会暴露到 window）
export { state, init };
