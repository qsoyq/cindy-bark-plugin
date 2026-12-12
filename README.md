# cindy-bark

把 Cindy 对话里的消息推送到 iPhone。支持 Bark v2 JSON POST、可点击的测试通知和单次推送参数，无需自行搭建服务。

[下载 v1.0.0 安装包](https://github.com/qsoyq/cindy-bark-plugin/releases/download/v1.0.0/cindy-bark-1.0.0.cindy) · [所有版本](https://github.com/qsoyq/cindy-bark-plugin/releases) · [English guide](cindy-bark/README.md)

## 使用

1. 在 iPhone 上安装 [Bark](https://bark.day.app/)，打开通知权限。在推送示例 `https://api.day.app/设备密钥/推送内容` 中复制设备密钥。
2. 在 Cindy 桌面版（0.1.176 或更高版本）中导入下载的 `.cindy` 文件，核对权限后启用。
3. 打开 **cindy-bark** 的插件设置，把密钥填入 **Bark Device Token**，点 **保存并测试**。这一操作会发一条真实通知。也可以只点 **保存**，之后点 **发送测试通知**。

只需配置这一个值。不要填写完整 URL 或原始 APNs Token。请勿把密钥发送到聊天、仓库或 Issue。

## 在对话中发送

> $cindy-bark 发一条提醒，告诉我备份已完成。

> 用 Bark 给 iPhone 发条静默通知，标题为“周报”，正文为“可以查看了”，点击打开 https://example.org/report 。

> 用 Bark 推送构建结果，按 CI 分组，级别用 timeSensitive，图标用 https://example.org/icon.png 。

Cindy 调用 `bark_send` 时可以只传正文。例如下面这组参数会发送一条带链接和图标的静默通知。

```json
{
  "title": "构建完成",
  "body": "iOS 测试包已就绪",
  "group": "CI",
  "icon": "https://example.org/icon.png",
  "url": "https://example.org/build/42",
  "level": "passive"
}
```

- 标题和分组默认为 `Cindy`，提醒级别默认为 `active`。正文和 `markdown` 二选一，都省略时使用简短通知。
- 可选 `subtitle`、`image`、`sound`、`soundUrl`、`badge`、`volume`、`call`、`copy`、`action`、`isArchive`、`ttl`、`id`。未指定的选项沿用 Bark 或设备默认行为。图标和媒体使用 HTTP(S) 地址，点击链接也支持 App URL Scheme。
- 支持 `active`、`passive`、`timeSensitive`、`critical`。重要警告需要在设备上授权。角标设为 0 会清除 Bark 通知，请按需使用。

完整约束见 [工具定义](cindy-bark/ghost.json)、[Bark 请求参数](https://bark.day.app/#/params) 和 [官方 POST 示例](https://bark.day.app/#/tutorial)。

## 数据与权限

- 设备密钥由 Cindy 凭证库保存。设置页可替换或移除，不会回显明文。正式插件不读取 shell 变量，也不把密钥放进对话参数、普通设置或页面广播。
- Bark 需要在 JSON 正文接收 `device_key`。Cindy 仅在 `bark/push` 方法中将凭证提供给随包 Node 进程。该进程有本地代码执行权限，源码位于 [node/](cindy-bark/node/)。它经 Cindy 的网络接口请求固定的 `POST https://api.day.app/push`，没有第三方运行依赖。
- 消息与设备密钥会发送到 Bark 公共服务，通知经 Apple APNs 转发。插件没有端到端加密，请勿推送敏感信息。单次调用无法改写目标设备或服务器。
- 仅手动测试和工具调用触发发送。插件不监听聊天或任务事件。HTTP 成功且 Bark 返回 `code: 200` 表示请求已受理，手机是否显示仍取决于 iOS 设置和网络。结果未知时请先查看手机，插件不会自动重发。

## 开发与验收

插件目录为 [cindy-bark/](cindy-bark/)。用 Cindy Forge 对该目录校验并打包即可，无需编译。GitHub Release 标签、文件名和清单版本应保持一致，例如 `v1.0.0` 与 `cindy-bark-1.0.0.cindy`。

开发测试使用 Node.js 20 或更新版本。常规测试不访问 Bark。

```sh
npm test
npm ci
npx playwright-core install chromium
npm run test:browser
```

也可用 `CHROMIUM_PATH` 指向已有的 Chromium。浏览器测试在两个同源页面运行实际设置页和主脚本，用模拟的 Cindy 凭证库、广播通信与 JSON-RPC 工作进程验证从点击到发送的流程。浏览器和 Node 工作进程运行的是插件源码，宿主 API 由测试替身提供。

**真实验收会发送一条通知。** 从设置了 `BARK_TOKEN` 的交互式 shell 运行以下命令。测试模拟已保存的密钥，点击设置页的测试按钮，经实际工作进程向 Bark 发出一次 HTTPS 请求。它不会安装插件或修改 Cindy 中的凭证。

```sh
BARK_TOKEN="$BARK_TOKEN" npm run test:live
```
