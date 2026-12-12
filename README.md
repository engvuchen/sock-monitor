# Sock Monitor

面向 Windows 10/11 x64 的股票异动监控桌面客户端（Electron + Vue 3 + TDesign）。行情来自雪球，预警默认交由本机 **Antigravity CLI（`agy`）** 自动调研原因并发送 Windows 原生通知。

## 运行前提（目标机器需安装 `agy`）

客户端默认使用 **Antigravity CLI（`agy`）** 进行股价异动调研，**使用本客户端的 Windows 机器需要先安装 `agy`**：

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

- 在自选股页输入 `601138`、`000001`、`300750`、`00700`、`AAPL`，或 `SH601138`、`SZ000001` 等完整代码。行情刷新默认每 30 秒执行。
- 默认较昨收下跌 2% 时触发预警。此后每次从当前锚点再跌 2% 可再次触发。尚未触及昨收阈值时，续跌可以从首次记录的阶段低点触发。日内高点回落默认关闭，启用后同一高点仅触发一次，创新高后重新布防。
- 冷却时间按股票计算。日内状态随行情时间进入下一个市场交易日而重置，以沪深京、香港和纽约市场的本地日期为准。每份预警保留触发价和当时的趋势。
- 「模拟」使用可用昨收或 100 作为基准生成测试行情，运行预警和调研流程。模拟使用独立状态，每条记录带有模拟标记。多条调研按触发顺序执行，行情刷新继续运行。
- 点击原生通知可打开对应调研。关闭窗口默认隐藏到托盘，可从托盘打开、暂停、刷新或退出。设置、自选股、趋势和历史储存在 Electron `userData` 目录的 `monitor.json`。

## Antigravity 连接模式

### 1. agy CLI（默认，推荐）

客户端默认使用本机 **Antigravity CLI（`agy`）**，无需 Python 环境。

- 需先在目标机器安装 `agy`（见上方「运行前提」），可执行文件默认填写 `agy`（会自动回退探测 `%LOCALAPPDATA%\agy\bin\agy.exe`）。
- 默认参数模板为 `["--mode","auto","--model","gemini-4-hydrogen-low","--print","{prompt}"]`。含 `{prompt}` 的参数会替换为完整调研提示词；省略 `{prompt}` 时通过 stdin 传入。
- 在「系统设置」点击 **测试连接** 会发送一条真实测试提示验证链路。[CLI 无交互模式](https://antigravity.google/docs/cli/headless/)

### 2. Python SDK（可选）

如需改用 Python SDK，在「系统设置 → 执行后端」切换为 **Python SDK**，填写 Python 解释器路径并安装官方包：

```powershell
python -m pip install -U google-antigravity
```

按 SDK 文档配置 `GEMINI_API_KEY` 或 Gemini Enterprise 认证，然后从可继承环境变量的会话启动客户端。[SDK 快速入门](https://antigravity.google/docs/sdk/quickstart/) · [认证配置](https://antigravity.google/docs/sdk/authentication/)

### 3. 会话 API（可选）

选择 **会话 API** 后，填写已知本地语言服务地址和 CSRF Token，或设置 `ANTIGRAVITY_LS_ADDRESS`、`ANTIGRAVITY_CSRF_TOKEN` 并重新启动客户端。设置页的非空值优先，支持 `localhost`、`127.0.0.1` 和 `[::1]`。模型和可选项目 ID 使用本地服务接受的值。

客户端按项目提供的 Connect HTTP+JSON 协议调用 `CreateConversation`，并可调用一次 `GetConversation`。预警中会保留会话 ID 和服务已返回的状态或摘要。测试连接会创建一条名为 `Sock Monitor 连接测试` 的会话。
