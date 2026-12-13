# cindy-bark

把 Cindy 对话里的消息推送到 iPhone。支持 Bark v2 JSON POST、可点击的测试通知和单次推送参数，无需自行搭建服务。

[下载最新正式版](https://github.com/qsoyq/cindy-bark-plugin/releases/latest) · [所有版本](https://github.com/qsoyq/cindy-bark-plugin/releases) · [English guide](cindy-bark/README.md)

插件列表和设置页使用 [Bark 官网图标](https://bark.day.app/_media/Icon.png)，图片及[许可声明](cindy-bark/THIRD-PARTY-NOTICES.txt)随插件打包。推送通知默认使用 Cindy 虚拟形象头像。

## 使用

1. 在 iPhone 上安装 [Bark](https://bark.day.app/)，打开通知权限。在推送示例 `https://api.day.app/设备密钥/推送内容` 中复制设备密钥。
2. 在 Cindy 桌面版（0.1.176 或更高版本）中导入下载的 `.cindy` 文件，核对权限后启用。
3. 打开 **cindy-bark** 的插件设置，把密钥填入 **Bark Device Token**，点 **保存并测试**。这一操作会发一条真实通知。也可以只点 **保存**，之后点 **发送测试通知**。

只需配置这一个值。不要填写完整 URL 或原始 APNs Token。请勿把密钥发送到聊天、仓库或 Issue。

## 点通知会打开哪里

- **设置页测试**默认返回 **cindy-bark 的设置页**。没有对应的 iOS 深链时才打开 Cindy。当前 iOS 客户端尚无单个插件的设置页深链，所以此版本在 iPhone 上会打开 Cindy。发送后，设置页会提示本次通知的跳转目标。
- **对话推送**默认返回发出通知的 Cindy 对话。比如在对话 A 发出通知后切到对话 B，点击通知仍会回到 A。若宿主未提供有效的任务 ID，则打开 Cindy。
- 指定 `url` 时优先打开该链接。只传 `action` 时保留 Bark 的点击行为，`alert` 显示操作菜单，`none` 只打开 Bark。

链接按执行电脑上的 Cindy 版本选择，国内版用 `cindycn://`，国际版用 `cindy://`。手机需要安装对应版本、登录同一账号且能访问该任务。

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
- 对话推送和设置页测试通知默认使用 [Cindy 官方虚拟形象头像](https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png)。在对话中指定 `icon` 可替换本次通知的图标。
- 可选 `subtitle`、`image`、`sound`、`soundUrl`、`badge`、`volume`、`call`、`copy`、`action`、`isArchive`、`ttl`、`id`。未指定的选项沿用 Bark 或设备默认行为。图标和媒体使用 HTTP(S) 地址，点击链接也支持 App URL Scheme。
- 支持 `active`、`passive`、`timeSensitive`、`critical`。重要警告需要在设备上授权。角标设为 0 会清除 Bark 通知，请按需使用。

完整约束见 [工具定义](cindy-bark/ghost.json)、[Bark 请求参数](https://bark.day.app/#/params) 和 [官方 POST 示例](https://bark.day.app/#/tutorial)。

## 数据与权限

- 设备密钥由 Cindy 凭证库保存。设置页可替换或移除，不会回显明文。正式插件不读取 shell 变量，也不把密钥放进对话参数、普通设置或页面广播。
- 从 1.1.0 起，插件申请只读会话上下文权限。默认对话链接会把任务 ID 作为 URL 的一部分发送给 Bark。插件会先剔除工作目录和其他上下文信息，不读取对话历史。测试通知不含任务 ID。
- Bark 需要在 JSON 正文接收 `device_key`。Cindy 仅在 `bark/push` 方法中将凭证提供给随包 Node 进程。该进程有本地代码执行权限，源码位于 [node/](cindy-bark/node/)。它经 Cindy 的网络接口请求固定的 `POST https://api.day.app/push`，没有第三方运行依赖。
- 消息与设备密钥会发送到 Bark 公共服务，通知经 Apple APNs 转发。插件没有端到端加密，请勿推送敏感信息。单次调用无法改写目标设备或服务器。
- 仅手动测试和工具调用触发发送。插件不监听聊天或任务事件。HTTP 成功且 Bark 返回 `code: 200` 表示请求已受理，手机是否显示仍取决于 iOS 设置和网络。结果未知时请先查看手机，插件不会自动重发。

## 自动发布

按 [仓库协作规则](AGENTS.md) 在独立 Git worktree 中开发，所有变更通过 PR 合并到 `main`。普通改动保持版本号不变。准备发版时，在 PR 中递增 [cindy-bark/ghost.json](cindy-bark/ghost.json) 的 `version` 字段（例如从 `1.0.0` 改为 `1.0.1`），并在同一文件的 `releaseNotes` 中填写更新说明。

更新说明用纯文本，每行写一项，JSON 字符串中用 `\n` 分隔。相关的几句话可以放在同一行。CI 会生成 Markdown 无序列表，把安装说明和 SHA-256 单独列在「安装与校验」下。只有一段文字时按句子拆分，未填写时使用 `description`。运行 `npm run package` 后可在 `dist/notes.md` 预览已提交版本的发布说明。

[GitHub Actions](https://github.com/qsoyq/cindy-bark-plugin/actions/workflows/release.yml) 会执行单元测试、离线浏览器测试和打包检查。新版本通过后，工作流在本次提交上创建 `v1.0.1` 标签和 GitHub Release，并附上 `cindy-bark-1.0.1.cindy`。版本含预发布标识时（如 `1.1.0-beta.1`），Release 会标记为预发布。

- PR 和未升版的推送只验证并保留 7 天构建产物。CI 不需要 `BARK_TOKEN`，也不会发送通知。
- 只有 `main` 收到新提交、插件版本高于本次推送前的版本且检查通过时才会发布。工作流没有手动发版入口。
- 发版失败时，在 Actions 中重跑原来的 `main` 推送工作流。已发布的同名附件会保留。如果遇到草稿、缺少附件或标签已指向其他提交，工作流会停止并提示检查。
- 本地可在 `npm ci` 后运行 `npm run package`，需要 Git、zip 和 unzip。命令只打包 `HEAD` 中已提交的插件文件，产物位于 `dist/`。

## 开发与验收

插件目录为 [cindy-bark/](cindy-bark/)。也可以使用 Cindy Forge 对当前目录中的插件源码校验并打包，无需编译。

开发测试使用 Node.js 20 或更新版本。常规测试不访问 Bark。

```sh
npm ci
npm test
npx playwright-core install chromium
npm run test:browser
```

也可用 `CHROMIUM_PATH` 指向已有的 Chromium。浏览器测试在两个同源页面运行实际设置页和主脚本，用模拟的 Cindy 凭证库、广播通信与 JSON-RPC 工作进程验证从点击到发送的流程。浏览器和 Node 工作进程运行的是插件源码，宿主 API 由测试替身提供。

### 测试通知的设置页链接

Bark 的一次推送只带一个 `url`，插件在发送前选择目标。设备密钥无法提供接收端的路由信息，桌面端能打开的插件地址也未必适用于 iOS。插件从当前设置页读取 `al:ios:url` 或 `al:iphone:url` 元数据，后台只接受与当前地区版本匹配且精确指向 `plugins/cindy-bark` 的地址。未声明、版本不匹配或链接无效时选用 Cindy 首页。整个过程只发一次，不发送 WebView 的内部地址。

这是插件包维护的声明。当前 [iOS 路由](https://github.com/makecindy/cindy/blob/ad94fa7c5bef0409db137056b2bf73416ab06024/apps/mobile/app/%2Bnative-intent.ts) 和 [插件页面](https://github.com/makecindy/cindy/blob/ad94fa7c5bef0409db137056b2bf73416ab06024/apps/mobile/src/plugins/PluginsScreen.tsx#L492-L508) 尚不支持按插件 ID 直达设置，随包的 `settings.html` 因此没有声明这条链接。待 iOS 支持并验证后，可在设置页的 `<head>` 中为已验证的版本声明对应地址，例如 `<meta property="al:ios:url" content="cindy://plugins/cindy-bark">`。浏览器测试用模拟声明覆盖直达路径，也使用原始页面验证回退。

### 真实推送验收

**真实验收会发送一条通知。** 从设置了 `BARK_TOKEN` 的交互式 shell 运行以下命令。测试模拟已保存的密钥，点击设置页的测试按钮，经实际工作进程向 Bark 发出一次 HTTPS 请求。它不会安装插件或修改 Cindy 中的凭证。

```sh
BARK_TOKEN="$BARK_TOKEN" npm run test:live
```

## 致谢与声明

感谢 [Finb](https://github.com/Finb) 开发并开源 [Bark](https://github.com/Finb/Bark)，也感谢所有参与维护 Bark 的贡献者。

cindy-bark 是 qsoyq 独立开发的第三方插件，与 Bark 官方无隶属或合作关系。
