# cindy-bark

Send a notification to your iPhone from a Cindy conversation.

1. Open Bark on your iPhone and allow notifications. Copy the key from the sample URL `https://api.day.app/DEVICE_KEY/message`.
2. Paste only the key into **Bark Device Token** in the plugin settings. This is the only required setting. Keep the key out of chat. A raw Apple APNs token or the full URL will not work.
3. Select **Save & send test**. Look for “Cindy · Bark test” on your phone. Later, use **Send test** to check again. To store a key without sending, choose **Save**.

## Try it

- `$cindy-bark Send me a notification saying the backup finished.`
- `Send a quiet Bark alert that opens https://example.com/report when tapped.`

Test notifications prefer the iOS link back to **cindy-bark settings**. When that link is unavailable, as on the current iOS client, they open Cindy. The confirmation shows which destination was used.

Chat notifications open the originating conversation by default, falling back to Cindy when the task ID is unavailable. Use the same regional edition on your phone and computer, with access to the conversation. An explicit `url` takes priority. Setting only `action` keeps Bark’s tap behavior.

Title and group default to `Cindy`, with `active` alerts. Notifications use the [official Cindy character avatar](https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png) unless you specify `icon`. Sound and history follow Bark defaults. See the [Bark parameters](https://bark.day.app/#/en-us/params).

## Privacy and delivery

The plugin requests read-only session context. Default conversation links include the task ID. The plugin omits the working directory and other context, and does not read your chat history. Cindy stores the key encrypted. At send time the bundled Node worker adds it to the JSON body and Cindy posts to `https://api.day.app/push`. Notification content and links go through Bark’s public service and Apple APNs. Avoid sending sensitive information.

Bark acceptance does not guarantee that iOS displayed an alert. Check connectivity, notification permissions and Focus settings. Check your phone before repeating a request with an uncertain outcome. To disconnect, remove your key in the plugin settings.

## Acknowledgments

Thanks to [Finb](https://github.com/Finb) for creating [Bark](https://github.com/Finb/Bark) and making it open source, and to everyone who helps maintain it.

cindy-bark is an independent third-party plugin by qsoyq and has no affiliation with the Bark team.
