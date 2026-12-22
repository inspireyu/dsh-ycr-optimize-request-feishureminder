# 变更记录 / Changelog

重要变更记录于此，格式参考 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)，版本遵循 [Semantic Versioning](https://semver.org/)。

## [Unreleased]

## [0.2.1] - 2026-12-22

### 变更

- 自动电脑操作授权的第二次提醒由第 20 秒提前至第 15 秒；第一次仍为第 5 秒，普通工具审批仍为 5 秒和 60 秒。

### Changed

- Move the Computer Use second reminder from 20 seconds to 15 seconds; its first reminder stays at 5 seconds, and regular approvals remain at 5 and 60 seconds.

## [0.2.0] - 2026-12-21

### 新增

- 新增自动电脑操作授权提醒：识别 `cua-app-access` 和 `cua-system-input`，等待 5 秒和 20 秒时通过飞书机器人单聊提醒；以原样透传的 Host waterfall 观察者接入，不接管应答。
- 提醒调度支持为不同来源设置独立的第二阶段时间与标题；普通工具审批仍为 5 秒和 60 秒。
- 补充提醒文案、主题元数据、测试和文档。

### Added

- Computer Use approval reminders for `cua-app-access` and `cua-system-input` at 5 and 20 seconds, observed through a pass-through Host waterfall listener without answering requests.
- Per-source second-reminder timing and heading; regular tool approvals remain at 5 and 60 seconds.
- Updated copy, plugin metadata, tests, and documentation.

## [0.1.0] - 2026-12-20

### 新增

- 首个版本：只读审批审计事件，在请求等待到 5 秒和 60 秒时通过飞书机器人单聊发送纯文本提醒；决定后取消剩余提醒。
- 基于工具名与沙箱提权模式的动作摘要、会话名回退、分阶段幂等键；缺配置时明确报错。
- 中英文插件元数据、原创图标、测试与 CI。

### Added

- Initial release: read-only approval audit events, with plain-text Feishu bot reminders at 5 and 60 seconds and cancellation after a final outcome.
- Safe action summaries from tool name and sandbox mode, session-name fallback, staged idempotency keys, and explicit missing-config errors.
- Chinese/English plugin metadata, original icon, tests, and CI.
