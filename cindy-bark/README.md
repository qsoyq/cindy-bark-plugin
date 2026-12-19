# bark-push

Get a Bark notification on your iPhone when Cindy needs your input, a task fails or AI flags an important risk. Tap to return to the conversation.

**Switching from cindy-bark?** Cindy installs bark-push separately. Disable the old plugin to avoid duplicate alerts, then enter your device key and set your alert preferences again. Use `$bark-push` in chat.

1. Open Bark on your iPhone and allow notifications. Copy the key from the sample URL `https://api.day.app/DEVICE_KEY/message`.
2. Paste only the key into **Bark Device Token** in the plugin settings. This is the only required setting. Keep the key out of chat. A raw Apple APNs token or the full URL will not work.
3. Select **Save & send test**. Look for “Cindy · Bark test” on your phone. Later, use **Send test** to check again. To store a key without sending, choose **Save**.

## Automatic notifications

Review the task state and message subscriptions when installing or upgrading. Keep the Cindy desktop app running with this plugin enabled on the computer doing the work. Seven of the eight alert types are on by default once a device key is saved. Changes save automatically.

- **Needs your input** has five separate switches for action approval, plan review, questions, plugin setup and manual takeover. All five are on by default. The delay is 15 seconds. You can also choose immediate delivery, 30 seconds, 1 minute or 3 minutes. Responding, cancelling or turning off that category during the delay clears the pending reminder. Each continuous wait triggers at most one alert.
- **Task errors** is on by default for failed tasks that need attention. **Task completion** is off by default. Enable it to hear when the plugin sees a turn finish normally.
- **Important AI alerts** and **AI risk alerts** are on by default. AI can call `bark_alert` to report a confirmed build failure, outage or blocker in up to 120 characters, or set `category="risk"` for verified data, security, destructive or release risks (sent with `timeSensitive` priority when **Time-sensitive risk alerts** is enabled). Identical summaries in the same task and category are suppressed for 60 seconds. This depends on the agent's judgment and tool use. Turning either off leaves manual notifications available.

## Local notification history

The plugin settings page includes a **History** tab backed by local IndexedDB (up to 1,000 recent records on this computer) to help troubleshoot delivery issues:

- **Fast multi-facet filtering**: filter by delivery status, trigger source (including risk alerts), Bark group, project, cascading conversation, time range (Today, Last 3 days, Last 7 days, Last 30 days, or custom date-time range), and instant keyword search.
- **Debug skipped logging**: turn on **Debug: log skipped** to also record triggers skipped by local rules (switch off, handled within delay window, 60s duplicate, or missing key).
- **Preview & cleanup**: expand any entry to see an iPhone lock screen preview, HTTP/Bark receipt, fallback reason, and sanitized diagnostic JSON; delete single items or clear by scope with undo. History stays local and never stores your device key.

Task results and AI alerts skip the input delay. Events missed during downtime, restarts or delivery gaps might never arrive.

### Include message summaries in notifications

This option is on by default. For completed tasks, the plugin takes a short excerpt from the latest AI reply in the current turn. For input requests and errors, it looks for a question, request or error description in the reply. Important AI alerts use the summary provided by the agent. Up to 120 characters go to Bark and may appear on the lock screen.

State notifications use generic text if a suitable excerpt is unavailable or looks sensitive. Filtering cannot catch every private detail. Turn this option off to use generic text for all eight automatic alert types. Conversation links, manual pushes and test notifications still work.

## Try it

- `$bark-push Send me a notification saying the backup finished.`
- `Send a quiet Bark alert that opens https://example.com/report when tapped.`

Test notifications prefer the iOS link back to **bark-push settings**. When that link is unavailable, as on the current iOS client, they open Cindy. The confirmation shows which destination was used.

Chat notifications open the originating conversation by default, falling back to Cindy when the task ID is unavailable. Use the same regional edition on your phone and computer, with access to the conversation. An explicit `url` takes priority. Setting only `action` keeps Bark’s tap behavior.

Title and group default to `Cindy`, with `active` alerts. Notifications use the [official Cindy character avatar](https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png) unless you specify `icon`. Sound and history follow Bark defaults. See the [Bark parameters](https://bark.day.app/#/en-us/params).

## Privacy and delivery

The plugin subscribes to task state and message events and declares the read-only `history` host tool group to resolve local conversation titles and project names for local history filtering only. It does not read chat message history, and titles or working directories are never sent to Bark. Cindy delivers both user and assistant messages; the plugin ignores user text, attachments and thinking blocks. Turning off summaries clears pending excerpts and stops extraction. Conversation links include the task ID and omit the working directory.

Cindy stores the key encrypted. At send time the bundled Node worker adds it to the JSON body and Cindy posts to `https://api.day.app/push`. Notification content and links go through Bark’s public service and Apple APNs. Avoid sending sensitive information.

Bark acceptance does not guarantee that iOS displayed an alert. Check connectivity, notification permissions and Focus settings. Check your phone before repeating a request with an uncertain outcome. To disconnect, remove your key in the plugin settings.

## Acknowledgments

Thanks to [Finb](https://github.com/Finb) for creating [Bark](https://github.com/Finb/Bark) and making it open source, and to everyone who helps maintain it.

bark-push is an independent third-party plugin by qsoyq and has no affiliation with the Bark team.
