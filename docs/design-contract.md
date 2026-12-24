# Sock Monitor 设计契约

## 主题来源

主窗口和托盘迷你面板都从 `tdesign-vue-next/es/style/index.css` 加载主题。亮暗模式由根元素的 `theme-mode` 控制，主窗口保存选择，面板跟随。主窗口在首屏绘制后显示，页面背景使用 `--td-bg-color-page`。

- 项目只读取 `--td-*` 变量。颜色、字号、字重、行高、字体族和圆角均沿用当前安装版本，避免在项目中复制主题值。
- 组件保留默认外观，包括卡片边框和圆角、表头、描述项标签及按钮禁用态。布局需要调整时，将选择器限定在对应业务区域。
- 自绘区域直接使用 TDesign 的语义颜色、字体、间距和圆角变量。需要窄滚动条的容器使用组件库提供的 `narrow-scrollbar` 类。
- 价格、涨跌幅、时间和统计数字使用 `font-variant-numeric: tabular-nums`。代码块沿用浏览器的等宽字体。

## 行情与托盘

`src/renderer/tokens.css` 仅定义业务别名、窗口布局和浏览器明暗模式。行情方向以对应的变化值为准。

| 含义 | 前景 | 浅色背景 |
| --- | --- | --- |
| 上涨 | `--td-error-color` | `--td-error-color-light` |
| 下跌 | `--td-success-color` | `--td-success-color-light` |
| 持平 | `--td-text-color-secondary` | `--td-bg-color-secondarycontainer` |

系统托盘可在没有窗口时运行。应用图标沿用原始资源，角标位图固定使用 TDesign 亮色板。主进程通过 `src/main/trayColors.ts` 从随包引入的样式表读取颜色。上涨、异常和未读使用错误色，下跌使用成功色，持平使用灰阶 9，暂停使用警告色，文字使用反色。升级组件库时运行托盘测试并核对位图。

## 布局

常规间距优先使用 `--td-size-*`。时间线从初始位置吸顶，高度等于工作区内容区高度，滚动时保持工作区上下留白不变。列表独立滚动，隐藏时间线后报告占满工作区宽度。

- 时间线侧栏保持 `24px` 左右内容对齐线：`header` 左右 `24px` = `body` 左右 `8px`（`--td-size-4`，右侧同时承接 `8px` 窄滚动条）+ 筛选栏左右 `margin` / 列表项左右 `padding` `16px`（`--td-size-6`）。列表项未读点使用 `--td-brand-color` 置于左侧槽位，与行情红涨绿跌解耦。

### 主窗口布局几何 Token（`--sm-*`）

| Token | 桌面端（`> 1100px`） | 紧凑端（`≤ 1100px`） |
| --- | --- | --- |
| `--sm-content-max-width` | `var(--td-screen-xl)` (`1400px`) | `var(--td-screen-xl)` |
| `--sm-topbar-height` | `var(--td-size-15)` (`64px`) | `var(--td-size-14)` (`56px`) |
| `--sm-workspace-inset` | `max(var(--td-size-8), (100vw - var(--sm-content-max-width)) / 2)` | `var(--td-size-6)` (`16px`) |
| `--sm-workspace-top` | `var(--td-size-8)` (`24px`) | `var(--td-size-6)` (`16px`) |
| `--sm-workspace-bottom` | `var(--td-size-6)` (`16px`) | `var(--td-size-6)` (`16px`) |
| `--sm-timeline-width` | `minmax(260px, 312px)` | `minmax(232px, 260px)` |

### 托盘迷你面板几何契约（与 `src/main/tray.ts` 联动）

修改以下任一值必须同步更新 `src/main/tray.ts` 的高度公式（`192 + rows * 56 + alerts * 36 + (error ? 28 : 0)`）：

- `--sm-panel-inset`: `var(--td-size-4)`（`8px`，上下共 `16px`）
- `--sm-panel-header-h`: `var(--td-size-13)`（`48px`）
- `--sm-panel-summary-h`: `var(--td-size-11)`（`36px`）
- `--sm-panel-issue-h`: `var(--td-size-9)`（`28px`）
- `--sm-panel-section-gap`: `var(--td-size-2)`（`4px`，行情和异动区上下共 `16px`）
- `--sm-panel-row-h`: `var(--td-size-14)`（`56px`）
- `--sm-panel-headline-h`: `var(--td-size-10)`（`32px`）
- `--sm-panel-alert-h`: `var(--td-size-11)`（`36px`）
- `--sm-panel-footer-h`: `44px`
