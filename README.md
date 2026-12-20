# dsh-ycr-optimize-request-feishureminder

DeepSeek Harness 的审批飞书提醒：审批一直未处理时，由飞书机器人最多给你发两条简短的单聊消息。

**中文** | [English](#english)

## 中文

### 做什么

- 请求出现后 **5 秒**仍未决定：发送第一次飞书提醒。
- 请求出现后 **60 秒**仍未决定：再发送一次；第二次不是从第一次消息起算。
- 收到任意最终结果（允许、拒绝、取消或不可用）：立即取消尚未发送的提醒。
- 每条提醒使用独立的幂等键；第一次发送失败只记日志，不会压掉 60 秒时的第二次尝试。

Host-only 插件只读监听已提交的审批审计事件（`approval/asked` / `approval/decided`），不进入 `approval/request` 应答链，也不改变审批策略、超时或结果。

### 提醒文案

第一次（第 5 秒时）：

```text
[DSH 待审批] 有操作等待你批准：

{动作摘要}；

会话：{会话名}。

请回到 DSH 批准或拒绝。
```

第二次（第 60 秒时）：

```text
[DSH 待审批] 仍未处理，已等待约 1 分钟：

{动作摘要}；

会话：{会话名}。

请回到 DSH 批准或拒绝。
```

`{动作摘要}` 由工具名和沙箱提权模式生成（例如“提权运行 PowerShell 命令（完全访问权限）”）；不发送命令正文、参数或审批理由。`{会话名}` 优先取会话标题，其次取工作区目录名，最后退回“未命名会话”。

### 安装与配置

要求 DSH `^0.3.0-rc.4`；DSH 的飞书插件已连接，且对应机器人能够给接收者发单聊。

1. 把这个仓库放在固定目录，例如 `~/.dsh/plugins/dsh-ycr-optimize-request-feishureminder`。本地目录安装会记录链接，装好后不要移动或删除该目录。
2. 打开 DSH 的 **插件 → 添加插件**，在“包名或地址”中粘贴这个目录的绝对路径并安装。
3. **必须手动配置本机yml**。本插件没有独立设置页。请在 **profile** 的 `cordis.patch.yml`（桌面版默认是 `~/.dsh/profiles/desktop/cordis.patch.yml`）中配置接收者；**不要改本仓库的** `cordis.patch.yml`：

```yaml
- id: ycr-request-feishureminder
  name: dsh-ycr-optimize-request-feishureminder
  config:
    recipientOpenId: ou_your_open_id
    # 可选；不写时使用当前 DSH profile 内的 lark-cli 标准路径
    larkCliPath: C:/Users/you/.dsh/profiles/desktop/node_modules/@larksuite/cli/bin/lark-cli.exe
```

`recipientOpenId` 必填，是**接收者本人的**飞书 `open_id`（`ou_...`），不是群聊 id。请勿把真实的值提交到公开仓库。`larkCliPath` 可选，必须是绝对路径；省略时从 DSH 启动器提供的 `profileContext.dir` 定位当前 profile 内的 `@larksuite/cli`。

插件通过 `lark-cli im +messages-send --as bot --user-id ... --text ...` 发送，由本机已登录的 lark-cli 管理凭据；插件自身不读取、保存或记录 app secret、token。

### 边界

- 只处理插件加载后新提交的实时审批，不回放历史；插件停用或重载时，尚未触发的定时提醒会被清除。
- 不调用审批应答者、不代你批准，也不暂停或延长审批；消息只是提醒，仍需回到 DSH 操作。
- DSH Host 需保持运行到截止时间；飞书机器人能否送达还取决于飞书侧权限和设置。
- 每次 lark-cli 调用 30 秒超时；投递失败写入 DSH 日志，不自动重试。

### 开发

```sh
npm test
```

零运行时依赖，使用 Node 内置测试运行器；CI 在 Node 20 与 22 上运行。`lib/message.js` 负责模板与摘要，`lib/reminder.js` 负责定时和取消，`lib/feishu.js` 封装 lark-cli，`cordis.patch.yml` 是 DSH bundle patch。

## English

- **+5 seconds from the request:** first reminder if still undecided.
- **+60 seconds from the request:** second reminder if still undecided.
- **Any final outcome** (allowed, rejected, cancelled, or unavailable) removes that request and cancels its remaining reminder.
- Each stage has its own idempotency key. A failed first delivery is logged and does not suppress the second attempt.

A Host-only DeepSeek Harness plugin that sends at most two plain-text Feishu bot direct messages when an approval remains unresolved. It only observes committed `approval/asked` and `approval/decided` audit events; it never answers a request and never changes policy, timing, or outcomes.

### Message layout

`{action}` is derived only from the tool name and, for sandbox escalation, the requested mode (for example “提权运行 PowerShell 命令（完全访问权限）”). Commands, arguments, and raw approval reasons are not sent. `{session}` uses the session title, then its workspace folder name, then “未命名会话”.

The exact Chinese wire text is shown in both stages in the Chinese section above. The first heading is `[DSH 待审批] 有操作等待你批准：`; the second is `[DSH 待审批] 仍未处理，已等待约 1 分钟：`. Both then contain the action, a blank line, the session line, and the link-free instruction to return to DSH.

### Install and configure

Requires DSH `^0.3.0-rc.4` and a connected DSH Feishu plugin whose bot can direct-message the recipient.

1. Keep this repository in a stable folder such as `~/.dsh/plugins/dsh-ycr-optimize-request-feishureminder`. A local DSH directory installation records a link, so moving or deleting the folder breaks the installed bundle.
2. Open **Plugins → Add plugin**, paste the absolute directory path into **Package name or address**, and install it. The bundle is Host-only.
3. **The local yml file must be configured manually.** The plugin has no settings page. Add this row to the **profile's** `cordis.patch.yml` (desktop default: `~/.dsh/profiles/desktop/cordis.patch.yml`), **not this repository's bundle patch**:

```yaml
- id: ycr-request-feishureminder
  name: dsh-ycr-optimize-request-feishureminder
  config:
    recipientOpenId: ou_your_open_id
    # Optional: defaults to lark-cli inside the current DSH profile
    larkCliPath: C:/Users/you/.dsh/profiles/desktop/node_modules/@larksuite/cli/bin/lark-cli.exe
```

`recipientOpenId` is required and must be the **recipient's user `open_id`** (`ou_...`), not a group chat id. Do not publish a real value. `larkCliPath`, when present, must be absolute; when omitted it is resolved from the launcher-provided `profileContext.dir`. Delivery uses `lark-cli im +messages-send --as bot --user-id ... --text ...` with the credentials already managed by lark-cli; this plugin does not read, store, or log app secrets or tokens.

### Limits

- Only live approvals arriving after the plugin loads are considered; history is not replayed. Disabling or reloading drops pending timers.
- It does not approve for you, pause, extend, or otherwise alter approval behavior.
- DSH Host must stay alive until the deadline, and delivery depends on Feishu bot availability and permissions.
- Each lark-cli call has a 30-second timeout; delivery failures are logged and not retried.

### Development

`npm test` runs the zero-dependency Node test suite. CI runs it on Node 20 and 22. `lib/message.js` owns templates and privacy-preserving summaries, `lib/reminder.js` owns scheduling and cancellation, and `lib/feishu.js` owns the lark-cli transport.

## License

[MIT](LICENSE) © dsh-ycr-optimize-request-feishureminder contributors
