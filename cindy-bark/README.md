# cindy-bark

Send a notification to your iPhone from a Cindy conversation.

1. Open Bark on your iPhone and allow notifications. Copy the key from the sample URL `https://api.day.app/DEVICE_KEY/message`.
2. Paste only the key into **Bark Device Token** in the plugin settings. This is the only required setting. Keep the key out of chat. A raw Apple APNs token or the full URL will not work.
3. Select **Save & send test**. Look for “Cindy · Bark test” on your phone. Later, use **Send test** to check again. To store a key without sending, choose **Save**.

## Try it

- `$cindy-bark Send me a notification saying the backup finished.`
- `Send a quiet Bark alert that opens https://example.com/report when tapped.`

Title and group default to `Cindy`, with `active` alerts. Unspecified icon, link, sound and history behavior follow Bark defaults. See the [Bark parameters](https://bark.day.app/#/en-us/params).

## Privacy and delivery

Cindy stores the key encrypted. At send time the bundled Node worker adds it to the JSON body and Cindy posts to `https://api.day.app/push`. Notification content goes through Bark’s public service and Apple APNs. Avoid sending sensitive information.

Bark acceptance does not guarantee that iOS displayed an alert. Check connectivity, notification permissions and Focus settings. Check your phone before repeating a request with an uncertain outcome. To disconnect, remove your key in the plugin settings.
