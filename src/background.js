/**
 * Manifest V3 后台 Service Worker：
 * 仅负责首次安装时写入默认状态，不参与密码生成（密码只在弹窗页面本地生成）。
 */

const STORAGE_KEY = 'spg_state_v1';

const DEFAULT_STATE = {
  options: {
    length: 16,
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    excludeAmbiguous: false,
  },
  autoGenerate: true,
  history: [],
};

const api = typeof chrome !== 'undefined' ? chrome : globalThis.browser;

if (api && api.runtime && api.runtime.onInstalled) {
  api.runtime.onInstalled.addListener(async () => {
    try {
      const area = api.storage && api.storage.local;
      if (!area) {
        return;
      }
      const result = await area.get(STORAGE_KEY);
      if (!result || !result[STORAGE_KEY]) {
        await area.set({ [STORAGE_KEY]: DEFAULT_STATE });
      }
    } catch (error) {
      // 初始化失败不影响使用：弹窗打开时会以默认配置兜底
      console.warn('[安全密码生成器] 初始化本地设置失败：', error);
    }
  });
}
