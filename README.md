# Sock Monitor

面向 Windows 10/11 x64 的股票异动监控桌面客户端（Electron + Vue 3 + TDesign）。监控行情来自雪球，预警默认交由本机 **Codex CLI** 调研原因，客户端发送 Windows 原生通知。

## 运行前提

默认模式优先使用 PATH 中 npm 全局安装的 Codex CLI，通过 Node.js 直接运行 `@openai/codex/bin/codex.js`。未找到可用入口时，依次查找 PATH 中的 `codex.exe` 和 `%LOCALAPPDATA%\OpenAI\Codex\bin` 下的桌面版。请先登录 Codex，账号需能使用 `gpt-6.3-astra`。

如选择 **Antigravity CLI（`agy`）**，可按以下步骤安装。

```powershell
# Windows PowerShell 安装官方 Antigravity CLI
irm https://antigravity.google/cli/install.ps1 | iex
```

- 默认安装路径：`%LOCALAPPDATA%\agy\bin\agy.exe`（客户端会自动识别该路径，即使尚未刷新 `PATH` 也可直接调用）。
- 验证安装：
  ```powershell
  agy --version
  ```
- 登录认证：若本机已安装并登录 Antigravity App，`agy` 会自动复用本地登录凭据；否则在终端运行一次 `agy` 按提示完成登录即可。

## 构建和运行

使用 Node.js 22.12 或更新的 LTS 版本，在项目目录执行以下命令：

```powershell
npm install
npm run dev        # 开发模式（前端 Vite HMR 热更新 + 主进程自动重启）
```

生产构建与运行：

```powershell
npm run typecheck
npm test
npm run build
npm start
```

`npm run package:win` 在 `release/` 生成 NSIS 安装包和便携版。Windows 原生通知依赖系统通知设置，NSIS 安装版会注册开始菜单快捷方式。[Electron 的 Windows 通知说明](https://www.electronjs.org/docs/latest/tutorial/notifications)

## 行情和预警

- 在自选股页输入 `601138`、`000001`、`300750`、`00700`、`AAPL`，或 `SH601138`、`SZ000001` 等完整代码。行情刷新默认每 10 秒执行。
- 昨收上涨和下跌分别触发，每个方向每日一次。续涨、续跌以首次观察的现价为初始锚点，每次自动预警后，双侧锚点同步更新为本次触发价。六项预警默认均为 2%。日内反弹和回落各在同一低点或高点触发一次，创新低或新高后重新布防。
- 同一只股票的同方向预警共用冷却时间，上涨与下跌方向分别计算。日内状态随行情时间进入下一个市场交易日而重置，以沪深京、香港和纽约市场的本地日期为准。每份预警保留触发价和当时的趋势。
- 「调研」使用当前行情快照发起手动调研。多条调研按触发顺序执行，行情刷新继续运行。
- 有自选股时默认启动到系统托盘，可在 **系统设置 → 托盘与快捷盯盘** 修改。单击打开或收起迷你行情，双击打开主界面，右键可刷新、暂停或恢复监控。面板按 Esc 或失焦收起，闲置 5 分钟后释放。
- 托盘面板仅列出本地当天最近两条实盘异动，历史报告保留在主界面。托盘默认显示新实盘异动的未读数量，超过 9 条显示 9+，悬停可查看实际数量。查看对应报告后清除该条未读。升级前的历史记录保留并视为已读。无未读时显示状态，蓝色行情图标表示运行、橙色暂停、红色感叹号表示异常。
- 可选择关注股并切换为涨跌幅图标。红涨绿跌，小于 10% 时保留一位小数，较大数值取整，超过两位显示 99+。悬停查看前三只行情，点击面板中的股票可定位到自选列表并发起调研。
- 点击原生通知可打开对应调研。关闭窗口默认隐藏到托盘，可从托盘打开、暂停、刷新或退出。设置、自选股、趋势和历史储存在 Electron `userData` 目录的 `monitor.json`。

## AI 调研连接

在「系统设置 → AI 调研连接」选择模式。沪深标的调研按快照北京时间从腾讯财经读取五日分时，比较沪深 300 和最多四个历史交易日的同分钟累计量。沪深 A 股另向东方财富查询行业营收对比名单，选取最多三只同行。请求仅传证券代码，不携带雪球 Cookie。数据缺失时跳过对应比较，模拟记录不查询。快照和可用对比数据会随提示词交给所选调研服务。

### 1. Codex CLI（默认）

调用 Codex CLI，使用 GPT-6.3-Astra 中等推理、实时搜索、只读沙箱和临时会话，跳过用户配置文件，通过标准输入传入提示词。默认超时 300 秒。点击「测试连接」会发出真实请求。旧版使用 `agy --mode auto --model gemini-helium-medium --print {prompt}` 且超时 120 秒的默认连接会升级为此模式。

### 2. agy CLI

- 需先在目标机器安装 `agy`（见上方「运行前提」），可执行文件默认填写 `agy`（会自动回退探测 `%LOCALAPPDATA%\agy\bin\agy.exe`）。
- 默认参数模板为 `["--model","gemini-helium-medium","--print","{prompt}"]`。含 `{prompt}` 的参数会替换为完整调研提示词；省略 `{prompt}` 时通过 stdin 传入。
- 在「系统设置」点击 **测试连接** 会发送一条真实测试提示验证链路。[CLI 无交互模式](https://antigravity.google/docs/cli/headless/)

### 3. 会话 API（可选）

选择 **会话 API** 后，填写已知本地语言服务地址和 CSRF Token，或设置 `ANTIGRAVITY_LS_ADDRESS`、`ANTIGRAVITY_CSRF_TOKEN` 并重新启动客户端。设置页的非空值优先，支持 `localhost`、`127.0.0.1` 和 `[::1]`。模型和可选项目 ID 使用本地服务接受的值。

客户端按项目提供的 Connect HTTP+JSON 协议调用 `CreateConversation`，并可调用一次 `GetConversation`。预警中会保留会话 ID 和服务已返回的状态或摘要。测试连接会创建一条名为 `Sock Monitor 连接测试` 的会话。
