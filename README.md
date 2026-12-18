# 安全密码生成器（浏览器扩展）

一个基于 Manifest V3 的浏览器扩展：弹出式界面，本地生成高强度随机密码。所有密码与设置仅保存在当前浏览器中，不会上传到任何服务器。

参考 [Boomlify 安全密码生成器](https://boomlify.com/zh/password-generator) 的功能与交互，并在此基础上改用 `crypto.getRandomValues` 生成、增加长度输入校验、易混淆字符过滤、熵值/破解耗时提示与可展开的最近生成记录。

## 功能

- **弹出式操作界面**：点击工具栏图标打开，380px 宽，内容高度约 590px，适配 Chrome 扩展弹窗高度上限。
- **生成的密码**：只读展示（支持自动换行）、显示/隐藏切换、点击全选。
- **一键复制**：优先 `navigator.clipboard.writeText`，失败时自动降级到 `execCommand('copy')` 并提示。
- **重新生成**：随时生成新密码。
- **自动生成开关**：开启时更改任何选项都会立刻重新生成；关闭时只改设置，由手动按钮触发生成（此时界面显示占位提示或上一条密码）。
- **密码长度**：滑块 + 数字输入（4–64）。越界输入给出内联错误与 Toast，失焦时自动钳制回合法范围。
- **字符类型**：大写字母 `A-Z`、小写字母 `a-z`、数字 `0-9`、特殊字符 `!@#$…`。至少保留一种，取消最后一种会被拒绝并提示。
- **排除易混淆字符**：移除 `0 O o 1 l I |`，四种字符类型过滤后仍非空。
- **快速预设**：简易（12 位）、标准（16 位）、高强度（24 位）、PIN（6 位纯数字）。
- **强度提示**：熵值 = 长度 × log2(字符池)，0–100% 进度条与四级标签（弱 / 一般 / 良好 / 强），并给出离线暴力破解耗时估算（假设 1e11 次/秒）。
- **设置自动保存**：选项、自动生成开关、最近 20 条生成记录（去重）持久化到 `chrome.storage.local`；普通网页预览时回退到 `localStorage` / 内存。
- **最近生成**：默认折叠，展开后可单独复制或两步确认清空。
- **错误处理**：存储读取/写入失败、随机数不可用、无字符类型、非法长度都有明确提示，不会抛未捕获异常。
- **深色模式**：跟随系统 `prefers-color-scheme`。

## 目录结构

```
password-generator/
├── manifest.json               # MV3 清单：popup、service worker、图标、storage 权限
├── package.json                # 仅用于 npm test / 本地预览脚本
├── icons/                      # 16/32/48/128 PNG 图标
├── src/
│   ├── background.js           # Service Worker：首次安装写入默认状态
│   ├── core/                   # 与 DOM 无关的纯逻辑（可在 Node 中直接测试）
│   │   ├── charset.js          # 字符集、易混淆字符、长度范围、预设
│   │   ├── random.js           # crypto.getRandomValues 封装、拒绝采样、洗牌
│   │   ├── generator.js        # 选项校验/清洗、密码生成
│   │   ├── strength.js         # 熵值、分级、破解耗时格式化
│   │   └── storage.js          # chrome.storage.local / localStorage / 内存适配器
│   └── popup/
│       ├── popup.html          # 弹窗结构
│       ├── popup.css           # 样式（浅色/深色）
│       └── popup.js            # 弹窗控制器
├── tests/
│   └── run-tests.mjs           # 30 条无依赖单元测试（Node 内置断言）
└── tools/
    └── make_icons.py           # 图标生成脚本（Pillow）
```

## 安装

### Chrome / Edge（开发者模式加载）

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
2. 打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本目录（含 `manifest.json` 的那一层）。
4. 工具栏出现盾牌图标，点击即打开弹窗。

### Firefox

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 「临时载入附加组件」→ 选择本目录的 `manifest.json`。
3. 需要 Firefox 121+（`background.service_worker` 支持）。

`manifest.json` 已包含 `browser_specific_settings.gecko.id`。Chrome 会忽略该字段（可能显示一条无害的“无法识别的清单键”提示）。

## 使用

- 打开弹窗即按当前设置生成一个密码并记入「最近生成」。
- 拖动长度滑块或修改数字：合法值立即生效；输入 `99` 会显示红色内联错误，失焦后钳制为 `64` 并提示。
- 点选预设一键套用；只要选项与某个预设完全一致，该预设会高亮。
- 「排除易混淆字符」勾选后，生成的密码中不再出现 `0 O o 1 l I |`。
- 点击密码文本自动全选；点击眼睛图标隐藏为圆点。
- 「最近生成」默认折叠，点「展开」查看；点条目右侧「复制」单独复制；「清空」需再点一次确认。
- 快捷键（焦点不在输入框时）：`Ctrl/Cmd + C` 复制当前密码，`Ctrl/Cmd + G` 重新生成，`Esc` 取消输入焦点。

## 安全设计

- 所有随机性来自 `crypto.getRandomValues`：`secureRandomInt` 用拒绝采样消除取模偏差，字符顺序用 Fisher–Yates 洗牌打乱。
- 没有使用 `Math.random`（单元测试会扫描核心目录，出现即失败）。
- 每种已启用字符类型至少出现一次，保证密码满足常见密码策略。
- 仅申请 `storage` 一项权限，没有 host 权限、没有网络请求、没有内容脚本。
- 历史列表用 `textContent` 构建，不拼接 HTML，避免存储型 XSS。
- 存储读取时做结构清洗（`sanitizeState`），损坏或伪造的存档回退默认值而不是崩溃。

## 开发与测试

```bash
npm test                         # 或 node tests/run-tests.mjs
npm run icons                    # 重新生成图标（需要 Pillow）
npm run preview                  # 在 http://127.0.0.1:8765 静态预览
# 打开 http://127.0.0.1:8765/src/popup/popup.html 即可在普通网页中调试弹窗
```

测试覆盖：生成器约束（字符集、长度边界、排除易混淆、预设）、错误码、选项清洗、随机数均匀性（卡方粗检）、强度分级与格式化、历史去重/截断、存储适配器正常与异常路径、manifest 完整性、popup.js 与 popup.html 的 DOM id 一致性。

## 已知边界

- 扩展弹窗最高约 600px，展开「最近生成」后内容会超过该高度，此时列表区域和页面可滚动。
- 网页预览模式使用 `localStorage`，与扩展环境的 `chrome.storage.local` 是两套独立数据。
- 强度估算基于熵值模型，不考虑字典命中、键盘序列等规则。
