# cindy-bark

在 Cindy 对话里给自己的 iPhone 发一条 Bark 通知。

1. 在 iPhone 打开 Bark 并允许通知。找到形如 `https://api.day.app/设备密钥/推送内容` 的示例，复制中间的设备密钥。
2. 在本插件设置中填入 **Bark Device Token**。只需要这一项。请勿填写完整 URL 或 Apple APNs 原始令牌，也不要把密钥发到聊天里。
3. 点 **保存并测试**，在手机上查看「Cindy · Bark 测试」。已保存时，点 **发送测试通知** 即可再次测试。只想保存可点 **保存**。

## 在对话里试试

- `$cindy-bark 发一条通知，告诉我备份完成了。`
- `通过 Bark 静默推送“报告已生成”，点击打开 https://example.com/report 。`

点击测试通知优先返回 **cindy-bark 设置页**。没有对应的 iOS 深链时打开 Cindy。当前 iOS 客户端尚无单个插件的设置页深链。测试发送后，页面会提示本次通知的跳转目标。

点击对话通知默认回到发出通知的对话，缺少有效任务 ID 时打开 Cindy。手机需安装与电脑对应的国内版或国际版，并能访问该对话。指定 `url` 会优先打开该链接，只指定 `action` 时按 Bark 的操作处理。

标题和分组默认都是 `Cindy`，提醒级别默认 `active`。通知默认使用 [Cindy 官方虚拟形象头像](https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png)，可通过 `icon` 替换。铃声和归档方式默认沿用 Bark 的行为。支持单次覆盖，详见 [Bark 参数说明](https://bark.day.app/#/params)。

## 隐私与送达

插件使用只读会话上下文生成对话链接。默认链接包含任务 ID，不包含工作目录、对话历史或其他上下文。Cindy 加密保存密钥。仅发送时，随包 Node 进程用它组装 JSON，由 Cindy 向 `https://api.day.app/push` 发起 POST。通知内容和链接会经过 Bark 公共服务和 Apple APNs，请勿推送敏感信息。

Bark 受理后，手机仍可能受网络、通知权限或专注模式影响。结果未知时先检查手机，以免重复发送。要停止使用，请在设置中移除密钥。

## 致谢与声明

感谢 [Finb](https://github.com/Finb) 开发并开源 [Bark](https://github.com/Finb/Bark)，也感谢所有参与维护 Bark 的贡献者。

cindy-bark 是 qsoyq 独立开发的第三方插件，与 Bark 官方无隶属或合作关系。
