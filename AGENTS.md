# bark-push 仓库指南

## 开发与合并

- 在独立的 Git worktree 中开发。每项新工作从最新的 `origin/main` 创建分支。复用 worktree 前确认工作区干净，保留用户的本地改动。
- 所有变更（包括文档和 CI 配置）都通过 PR 合并到 `main`，禁止直接推送到 `main`。普通改动和补写已发布版本的文档时，保持 `version` 和 `releaseNotes` 不变。
- PR 只运行单元测试（`npm test`）、离线浏览器测试（`npm run test:browser`）和打包检查（`npm run package`）。使用模拟凭证，不发送真实通知。打包只读取已提交的插件文件。
- 合并前确认 `Test and package` 通过。

## 发版前同步文档

在同一个发版 PR 中完成以下步骤。预发布和仅改文案的版本也要同步。

1. 递增 [插件清单](cindy-bark/ghost.json) 的 `version`，按用户可见的变化更新 `releaseNotes`，每行一项。
2. 在[根目录 README 的「最近更新」](README.md#最近更新)顶部添加该版本的 Release 链接和一句摘要。区分本版改动和从早期版本升级时累积的变化。
3. 对照实际改动核对根目录 README 的用法、默认值、权限、隐私和升级步骤，修正过时说明。若影响插件详情页，同步更新随包的[中文介绍](cindy-bark/README.zh-CN.md)和[英文介绍](cindy-bark/README.md)，保持简短。
4. 运行 `npm test`，检查首条更新的版本和链接是否与清单一致、摘要是否非空。提交前逐项核对正文是否覆盖本次变化。

## 自动发布与重试

- 只有 `main` 收到新提交、插件版本相对本次推送前严格升高且测试和打包通过时，CI 才会自动创建标签和 GitHub Release。发布后核对标签、更新说明和 `.cindy` 附件。
- 工作流没有手动发版入口。发版失败时，在 GitHub Actions 重跑原来的 `main` 推送工作流。不要手动创建标签、覆盖已发布的安装包或为重试而升版。
