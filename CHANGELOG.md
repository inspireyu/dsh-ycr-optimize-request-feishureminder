# 变更记录 / Changelog

重要变更记录于此，格式参考 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)，版本遵循 [Semantic Versioning](https://semver.org/)。

## [Unreleased]

## [0.1.0] - 2026-12-20

### 新增

- 首个版本：只读审批审计事件，在请求等待到 5 秒和 60 秒时通过飞书机器人单聊发送纯文本提醒；决定后取消剩余提醒。
- 基于工具名与沙箱提权模式的动作摘要、会话名回退、分阶段幂等键；缺配置时明确报错。
- 中英文插件元数据、原创图标、测试与 CI。

### Added

- Initial release: read-only approval audit events, with plain-text Feishu bot reminders at 5 and 60 seconds and cancellation after a final outcome.
- Safe action summaries from tool name and sandbox mode, session-name fallback, staged idempotency keys, and explicit missing-config errors.
- Chinese/English plugin metadata, original icon, tests, and CI.
