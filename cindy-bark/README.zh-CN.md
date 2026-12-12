# cindy-bark

在 Cindy 对话里给自己的 iPhone 发一条 Bark 通知。

1. 在 iPhone 打开 Bark 并允许通知。找到形如 `https://api.day.app/设备密钥/推送内容` 的示例，复制中间的设备密钥。
2. 在本插件设置中填入 **Bark Device Token**。只需要这一项。请勿填写完整 URL 或 Apple APNs 原始令牌，也不要把密钥发到聊天里。
3. 点 **保存并测试**，在手机上查看「Cindy · Bark 测试」。已保存时，点 **发送测试通知** 即可再次测试。只想保存可点 **保存**。

## 在对话里试试

- `$cindy-bark 发一条通知，告诉我备份完成了。`
- `通过 Bark 静默推送“报告已生成”，点击打开 https://example.com/report 。`

标题和分组默认都是 `Cindy`，提醒级别默认 `active`。未指定图标、链接、铃声或归档方式时沿用 Bark 的行为。支持单次覆盖，详见 [Bark 参数说明](https://bark.day.app/#/params)。

## 隐私与送达

Cindy 加密保存密钥。仅发送时，随包 Node 进程用它组装 JSON，由 Cindy 向 `https://api.day.app/push` 发起 POST。通知内容会经过 Bark 公共服务和 Apple APNs，请勿推送敏感信息。

Bark 受理后，手机仍可能受网络、通知权限或专注模式影响。结果未知时先检查手机，以免重复发送。要停止使用，请在设置中移除密钥。
