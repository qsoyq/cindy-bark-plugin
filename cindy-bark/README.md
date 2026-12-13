# cindy-bark

Get a Bark notification on your iPhone when Cindy needs your input, a task fails or AI flags an important risk. Tap to return to the conversation.

1. Open Bark on your iPhone and allow notifications. Copy the key from the sample URL `https://api.day.app/DEVICE_KEY/message`.
2. Paste only the key into **Bark Device Token** in the plugin settings. This is the only required setting. Keep the key out of chat. A raw Apple APNs token or the full URL will not work.
3. Select **Save & send test**. Look for “Cindy · Bark test” on your phone. Later, use **Send test** to check again. To store a key without sending, choose **Save**.

## Automatic notifications

Review the task state subscription when installing or upgrading. Keep the Cindy desktop app running with this plugin enabled on the computer doing the work. Seven of the eight switches are on by default once a device key is saved, including after you upgrade with an existing key. Changes save automatically.

- **Needs your input** has five separate switches for action approval, plan review, questions, plugin setup and manual takeover. All five are on by default. The delay is 15 seconds. You can also choose immediate delivery, 30 seconds, 1 minute or 3 minutes. Responding, cancelling or turning off that category during the delay clears the pending reminder. Each continuous wait triggers at most one alert.
- **Task errors** is on by default for failed tasks that need attention. **Task completion** is off by default. Enable it to hear when the plugin sees a turn finish normally.
- **Important AI alerts** is on by default. AI can call `bark_alert` to report a confirmed deployment failure, outage, data risk or blocker in up to 120 characters. This depends on the agent's judgment and tool use. It can miss important events. Identical summaries in the same task are suppressed for 60 seconds. Turning it off leaves manual notifications available.

Task results and AI alerts skip the delay. Events missed during downtime, restarts or delivery gaps might never arrive.

## Try it

- `$cindy-bark Send me a notification saying the backup finished.`
- `Send a quiet Bark alert that opens https://example.com/report when tapped.`

Test notifications prefer the iOS link back to **cindy-bark settings**. When that link is unavailable, as on the current iOS client, they open Cindy. The confirmation shows which destination was used.

Chat notifications open the originating conversation by default, falling back to Cindy when the task ID is unavailable. Use the same regional edition on your phone and computer, with access to the conversation. An explicit `url` takes priority. Setting only `action` keeps Bark’s tap behavior.

Title and group default to `Cindy`, with `active` alerts. Notifications use the [official Cindy character avatar](https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png) unless you specify `icon`. Sound and history follow Bark defaults. See the [Bark parameters](https://bark.day.app/#/en-us/params).

## Privacy and delivery

The plugin subscribes only to task state and does not read chat history. The seven state notifications use fixed text and omit questions, logs and commands. Chat tools use read-only session context for links. Default links include the task ID and omit the working directory. AI alerts send the agent's summary to Bark and it may appear on the lock screen.

Cindy stores the key encrypted. At send time the bundled Node worker adds it to the JSON body and Cindy posts to `https://api.day.app/push`. Notification content and links go through Bark’s public service and Apple APNs. Avoid sending sensitive information.

Bark acceptance does not guarantee that iOS displayed an alert. Check connectivity, notification permissions and Focus settings. Check your phone before repeating a request with an uncertain outcome. To disconnect, remove your key in the plugin settings.

## Acknowledgments

Thanks to [Finb](https://github.com/Finb) for creating [Bark](https://github.com/Finb/Bark) and making it open source, and to everyone who helps maintain it.

cindy-bark is an independent third-party plugin by qsoyq and has no affiliation with the Bark team.
