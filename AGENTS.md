# 开发与合并

- 在独立的 Git worktree 中开发。每项新工作从最新的 `origin/main` 创建分支。复用已有 worktree 前先确认工作区干净，保留用户的本地改动。
- 所有变更都通过 PR 合并到 `main`，包括文档和 CI 配置。不要直接向 `main` 推送。
- PR 只运行单元测试、离线浏览器测试和打包检查。合并前确认 `Test and package` 通过。测试使用模拟凭证，不发送真实通知。

# 发布

- 仅在准备发版时递增 `cindy-bark/ghost.json` 的 `version` 并更新 `releaseNotes`。普通改动保持版本号不变。
- 只有 `main` 收到新提交、插件版本相对本次推送前严格升高且测试和打包通过时，CI 才会自动创建标签和 GitHub Release。
- 工作流不提供手动发版入口。发版失败时，在 GitHub Actions 重跑原来的 `main` 推送工作流。不要手动创建标签、覆盖已发布的安装包或为重试而升版。
