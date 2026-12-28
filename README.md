# bark-push

通过 Bark 在 iPhone 上接收 Cindy 的待处理、异常和 AI 风险提醒，轻点通知返回对话。你也可以在聊天里发送自定义通知，在插件设置中查看发送记录。

[下载最新正式版](https://github.com/qsoyq/cindy-bark-plugin/releases/latest) · [所有版本](https://github.com/qsoyq/cindy-bark-plugin/releases) · [English guide](cindy-bark/README.md)

## 最近更新

- [v1.7.1](https://github.com/qsoyq/cindy-bark-plugin/releases/tag/v1.7.1) 手动推送 `bark_send` 传入 `cindy://` 或 `cindycn://` 链接时自动按「通知跳转」设置改写协议，工具回执新增实际使用的 `appScheme`，并优化工具参数说明以防提醒当前会话时误填链接。
- [v1.7.0](https://github.com/qsoyq/cindy-bark-plugin/releases/tag/v1.7.0) AI 主动提醒支持通过 `url` 指向待处理会话，保留设备 ID，并按目标会话和设备分别去重。
- [v1.6.1](https://github.com/qsoyq/cindy-bark-plugin/releases/tag/v1.6.1) 工具回执与排查 JSON 新增跳转模式 `navigation`，强化 `action` 参数说明防止误覆盖默认对话链接，并在发送记录详情页提示 `action` 覆盖原因。
- [v1.6.0](https://github.com/qsoyq/cindy-bark-plugin/releases/tag/v1.6.0) 新增「通知跳转」设置，默认使用国区 `cindycn://`，可切换为海外区 `cindy://`；自动提醒、测试通知和未指定 URL 的手动推送统一使用所选协议。
- [v1.5.1](https://github.com/qsoyq/cindy-bark-plugin/releases/tag/v1.5.1) 精简了中英文插件简介和详情页，方便快速找到配置步骤。推送行为和权限与 v1.5.0 相同。
- [v1.5.0](https://github.com/qsoyq/cindy-bark-plugin/releases/tag/v1.5.0) 新增本机[发送记录](#发送记录)和独立的 **AI 风险提示** 开关。升级时请核对新增的[只读会话历史权限](#数据与权限)。

## 使用

1. 在 iPhone 上安装 [Bark](https://bark.day.app/)，打开通知权限。在推送示例 `https://api.day.app/设备密钥/推送内容` 中复制设备密钥。
2. 在 Cindy 桌面版（0.1.176 或更高版本）中导入下载的 `.cindy` 文件，核对权限后启用。
3. 打开 **bark-push** 的插件设置，把密钥填入 **Bark Device Token**，点 **保存并测试**。这一操作会发一条真实通知。也可以只点 **保存**，之后点 **发送测试通知**。

只需配置这一个值。不要填写完整 URL 或原始 APNs Token。请勿把密钥发送到聊天、仓库或 Issue。

**从 v1.4.0 之前的版本升级**时，插件 ID 已由 `cindy-bark` 改为 `bark-push`，旧版无法原地升级。请先停用旧插件，再按上面的步骤配置新插件，重新设置提醒偏好，避免重复推送。已有自动化中的 `$cindy-bark` 也需要改为 `$bark-push`。

## 自动通知

安装或升级时请核对任务状态和消息订阅权限。保持执行任务的 Cindy 桌面端运行并启用插件，保存密钥后即可使用。在设置页的 **推送配置 → 自动通知** 中可以分别调整以下九类提醒和消息摘要，修改后自动保存。

| 提醒 | 何时发送 | 默认 |
| --- | --- | --- |
| 操作授权 | 一项操作需要你批准 | 开 |
| 计划确认 | 执行计划等你确认 | 开 |
| 等待回答 | Cindy 需要你选择或补充信息 | 开 |
| 插件配置 | 需要完成插件登录、授权或配置 | 开 |
| 人工接管 | 需要你亲自操作，例如完成验证 | 开 |
| 任务异常 | 任务进入错误状态且需要关注 | 开 |
| 任务完成 | 插件观察到当前一轮任务正常结束 | 关 |
| AI 重要提醒 | AI 报告已确认的构建失败、服务故障或阻塞 | 开 |
| AI 风险提示 | AI 报告数据、安全、破坏性操作或发布风险 | 开 |

前五项共用 **等待多久后提醒**，可以选立即、15 秒（默认）、30 秒、1 分钟或 3 分钟。等待期间已处理、取消或关闭对应开关，就不再发这条通知。同一次连续等待只提醒一次。任务结果和 AI 主动提醒不受此延迟影响。

普通工具失败或临时重试不会触发任务异常提醒。离线、重启或事件丢失后不保证补发。

AI 主动调用 `bark_alert` 时，`category=issue`（默认）对应 **AI 重要提醒**，`category=risk` 对应 **AI 风险提示**。两类开关互相独立。**风险提示时效送达** 默认开启，关闭后风险提示从 `timeSensitive` 改用普通级别 `active`。

这两类提醒依赖 AI 判断，不保证识别每条重要消息。目标会话、设备参数、类别和摘要都相同的提醒在 60 秒内只发送一次。关闭其中一类只会跳过该类提醒，手动推送和设置页测试仍可用。

### 通知包含消息摘要

**默认开启**。这个开关控制自动通知的正文，不改变哪些事件会发通知。关闭后所有自动通知改用固定文案，仍可轻点返回对话。手动推送和测试通知不受影响。

- **任务完成** 会摘取本轮最近一条 AI 回复的开头，例如「发布已完成，24 项测试全部通过。」
- **需要我处理** 会尝试摘取回复里的问题或请求，例如「是否要同步到其他电脑？」
- **任务异常** 会尝试摘取回复里的错误说明。只出现在系统弹窗或底层日志里的内容可能无法获取。
- **AI 重要提醒** 和 **AI 风险提示** 使用 AI 调用 `bark_alert` 时提供的摘要。

插件在本地提取最多 120 字，不额外调用模型。没有匹配的回复、回复过期或检测到疑似敏感内容时，状态通知使用固定提示。摘要将发送至 Bark，可能显示在手机锁屏上。过滤无法识别所有隐私信息，处理敏感任务时建议关闭。

## 发送记录

打开插件设置的 **发送记录**，可以查看本机最近 1,000 条记录。按状态、来源、Bark 分组、项目、对话或时间范围筛选，点开一条记录即可查看锁屏预览、跳转目标、请求结果和失败原因；若因传入 `action` 未附带默认对话链接，详情页也会直接提示原因。

- **没收到提醒**时，先看发送状态。「已送达」表示 Bark 已受理请求（HTTP 成功且返回 `code: 200`），手机是否显示仍取决于网络和 iOS 设置。结果为「未知」时，插件不会自动重发，请先查看手机。
- **找不到记录**时，可开启 **调试：记录已跳过**（默认关闭），再复现一次。之后因开关关闭、等待期取消或 60 秒内重复而跳过的提醒也会留下记录。
- **分享排查信息**时，可点 **复制排查 JSON** 获取脱敏信息（包含 `navigation` 跳转分类）。分享前请检查正文、任务链接和对话信息。

## 点通知会打开哪里

- **设置页测试**默认返回 **bark-push 的设置页**。没有对应的 iOS 深链时才打开 Cindy。当前 iOS 客户端尚无单个插件的设置页深链，所以此版本在 iPhone 上会打开 Cindy。发送后，设置页会提示本次通知的跳转目标。
- **任务状态提醒**返回触发状态变化的会话。
- **手动推送**（`bark_send`）优先打开指定的 `url`；若传入 `cindy://` 或 `cindycn://` 链接，插件也会按「通知跳转」设置自动改写客户端协议，并保留合法的会话链接参数（如 `device`）。只传 `action` 时，`alert` 显示操作菜单，`none` 只打开 Bark。两者都省略时返回发送会话，缺少有效会话 ID 时打开 Cindy 首页。
- **AI 主动提醒**（`bark_alert`）默认返回发送会话。可用 `url` 指定其他 Cindy 会话，插件按「通知跳转」设置选择客户端。仅接受 `cindy://session/<id>` 或 `cindycn://session/<id>`，可带 `?device=<64 位十六进制设备 ID>`。传入无效链接会拒绝发送。缺少有效调用会话时仍会跳过。

默认链接协议可在插件设置的 **推送配置 → 通知跳转** 中切换，默认使用国区 `cindycn://`，也可改为海外区 `cindy://`（修改后自动保存）。手机需要安装对应地区的 Cindy 客户端、登录同一账号且能访问该任务。

### 调度替其他会话发送提醒

例如巡检任务 A 发现发布任务 B 需要你介入，点击通知应打开 B。可以在调度指令中写明：

> 用 `list_sessions` 核对需要我处理的任务，把该任务完整的 `sessionUrl` 传给 `url`，保留已有的 `device` 参数。找不到目标时先查清楚，不要用巡检会话代替。AI 主动提醒用 `bark_alert`，链接不要放进摘要。

插件不会从摘要推断目标，也无法验证一个格式正确的链接是否指向待处理任务。省略 `url` 仍会返回 A。无论是 `bark_send` 还是 `bark_alert`，传入宿主返回的 `cindy://session/...` 都会按「通知跳转」设置自动改写为对应地区客户端协议。发送记录中的「对话」标识发送方 A，「跳转目标」显示实际链接。从 v1.6.1 及更早版本升级后，请同步更新代报任务的指令，明确传入目标 `url`。无需新增插件权限。

## 在对话中发送

> $bark-push 发一条提醒，告诉我备份已完成。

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
- 可选 `subtitle`、`image`、`sound`、`soundUrl`、`badge`、`volume`、`call`、`copy`、`action`、`isArchive`、`ttl`、`id`。未指定的选项沿用 Bark 或设备默认行为。图标和媒体使用 HTTP(S) 地址，点击链接也支持 App URL Scheme。`action` 默认应省略以保留对话跳转，仅在明确需要点击只打开 Bark 时使用。
- 支持 `active`、`passive`、`timeSensitive`、`critical`。重要警告需要在设备上授权。角标设为 0 会清除 Bark 通知，请按需使用。
- 调用成功后，工具回执会包含跳转模式 `navigation`（`session`、`app`、`custom` 或 `bark_action`）；打开 Cindy 链接时还会附带实际使用的协议 `appScheme`（`cindycn` 或 `cindy`），便于从对话记录核对跳转目标和客户端地区。

完整约束见 [工具定义](cindy-bark/ghost.json)、[Bark 请求参数](https://bark.day.app/#/params) 和 [官方 POST 示例](https://bark.day.app/#/tutorial)。

## 数据与权限

- 设备密钥由 Cindy 凭证库保存。设置页可替换或移除，不会回显明文。正式插件不读取 shell 变量，也不把密钥放进对话参数、普通设置或页面广播。
- **只读会话上下文**用于生成返回对话的链接。任务链接会把目标任务 ID 和链接中已有的设备 ID 发送给 Bark，测试通知不含任务 ID。
- **只读会话历史**用于查询本机会话列表，为发送记录补全对话标题和所属项目。插件不会为此读取历史消息正文，也不会把查到的标题、项目名或工作目录发给 Bark。未授权时仍可推送，记录只显示已有信息。
- Bark 需要在 JSON 正文接收 `device_key`。Cindy 仅在 `bark/push` 方法中将凭证提供给随包 Node 进程。该进程有本地代码执行权限，源码位于 [node/](cindy-bark/node/)。它经 Cindy 的网络接口请求固定的 `POST https://api.day.app/push`，没有第三方运行依赖。
- 消息与设备密钥会发送到 Bark 公共服务，通知经 Apple APNs 转发。插件没有端到端加密，请勿推送敏感信息。单次调用无法改写目标设备或服务器。
- 插件订阅 `task-state` 和 `message`。消息订阅会让 Cindy 向插件投递用户和 AI 的消息，关闭摘要后宿主仍会投递事件。插件只从当前任务本轮的 AI 回复提取摘要，忽略用户正文、附件和思考块。候选摘要暂存在内存中，关闭摘要后停止提取并清除待发摘要。
- 发送记录仅保存在本机，可能包含通知正文（含摘要）、跳转链接和对话信息，不保存设备密钥。关闭摘要不会删除已有记录。你可以删除单条记录，或在 **发送记录 → 清理** 中批量清理筛选结果。

## 自动发布

按[仓库协作规则](AGENTS.md)在独立 Git worktree 中开发，所有变更通过 PR 合并到 `main`。普通改动保持版本号不变。发版时在同一 PR 中递增 [ghost.json](cindy-bark/ghost.json) 的 `version`、更新 `releaseNotes`，并同步本页的[最近更新](#最近更新)和相关使用说明。单元测试会核对首条更新的版本及链接，并检查摘要是否为空。

更新说明用纯文本，每行写一项，JSON 字符串中用 `\n` 分隔。相关的几句话可以放在同一行。CI 会生成 Markdown 无序列表，把安装说明和 SHA-256 单独列在「安装与校验」下。只有一段文字时按句子拆分，未填写时使用 `description`。运行 `npm run package` 后可在 `dist/notes.md` 预览已提交版本的发布说明。

[GitHub Actions](https://github.com/qsoyq/cindy-bark-plugin/actions/workflows/release.yml) 会执行单元测试、离线浏览器测试和打包检查。新版本通过后，工作流在本次提交上创建 `v<version>` 标签和 GitHub Release，并附上 `bark-push-<version>.cindy`。版本含预发布标识时（如 `1.1.0-beta.1`），Release 会标记为预发布。

- PR 和未升版的推送只验证并保留 7 天构建产物。CI 不需要 `BARK_TOKEN`，也不会发送通知。
- 只有 `main` 收到新提交、插件版本高于本次推送前的版本且检查通过时才会发布。工作流没有手动发版入口。
- 发版失败时，在 Actions 中重跑原来的 `main` 推送工作流。已发布的同名附件会保留。如果遇到草稿、缺少附件或标签已指向其他提交，工作流会停止并提示检查。
- 本地可在 `npm ci` 后运行 `npm run package`，需要 Git、zip 和 unzip。命令只打包 `HEAD` 中已提交的插件文件，产物位于 `dist/`。

## 开发与验收

源码仍位于 [cindy-bark/](cindy-bark/)，以便 CI 跨版本读取同一路径下的清单。安装包按清单中的 ID 命名。也可以使用 Cindy Forge 对该目录校验并打包，无需编译。

开发测试使用 Node.js 20 或更新版本。常规测试不访问 Bark。

```sh
npm ci
npm test
npx playwright-core install chromium
npm run test:browser
```

也可用 `CHROMIUM_PATH` 指向已有的 Chromium。浏览器测试在两个同源页面运行实际设置页和主脚本，使用真实的广播通信和 JSON-RPC 工作进程，模拟 Cindy 任务事件、凭证库、偏好存储和网络。覆盖开关保存与回退、延迟取消、任务通知、AI 重要提醒与风险提示、手动推送和发送记录。

### 测试通知的设置页链接

Bark 的一次推送只带一个 `url`，插件在发送前选择目标。设备密钥无法提供接收端的路由信息，桌面端能打开的插件地址也未必适用于 iOS。插件从当前设置页读取 `al:ios:url` 或 `al:iphone:url` 元数据，后台只接受与当前「通知跳转」所选协议（默认 `cindycn://`）匹配且精确指向 `plugins/bark-push` 的地址。未声明、协议不匹配或链接无效时选用所选协议对应的 Cindy 首页。整个过程只发一次，不发送 WebView 的内部地址。

这是插件包维护的声明。当前 [iOS 路由](https://github.com/makecindy/cindy/blob/ad94fa7c5bef0409db137056b2bf73416ab06024/apps/mobile/app/%2Bnative-intent.ts) 和 [插件页面](https://github.com/makecindy/cindy/blob/ad94fa7c5bef0409db137056b2bf73416ab06024/apps/mobile/src/plugins/PluginsScreen.tsx#L492-L508) 尚不支持按插件 ID 直达设置，随包的 `settings.html` 因此没有声明这条链接。待 iOS 支持并验证后，可在设置页的 `<head>` 中为已验证的版本声明对应地址，例如 `<meta property="al:ios:url" content="cindy://plugins/bark-push">`。浏览器测试用模拟声明覆盖直达路径，也使用原始页面验证回退。

### 真实推送验收

**真实验收会发送一条通知。** 从设置了 `BARK_TOKEN` 的交互式 shell 运行以下命令。测试模拟已保存的密钥，点击设置页的测试按钮，经实际工作进程向 Bark 发出一次 HTTPS 请求。它不会安装插件或修改 Cindy 中的凭证。

```sh
BARK_TOKEN="$BARK_TOKEN" npm run test:live
```

## 致谢与声明

感谢 [Finb](https://github.com/Finb) 开发并开源 [Bark](https://github.com/Finb/Bark)，也感谢所有参与维护 Bark 的贡献者。

插件列表和设置页使用 [Bark 官网图标](https://bark.day.app/_media/Icon.png)，图片及[许可声明](cindy-bark/THIRD-PARTY-NOTICES.txt)随插件打包。

bark-push 是 qsoyq 独立开发的第三方插件，与 Bark 官方无隶属或合作关系。
