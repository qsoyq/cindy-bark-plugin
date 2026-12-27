Requires the [Bark](https://bark.day.app/) iOS app on your iPhone and the Cindy desktop app running on the computer doing the work.

## Quick start

1. Open Bark and copy the device key from the sample URL `https://api.day.app/DEVICE_KEY/message`.
2. Paste only the key into **Bark Device Token** in plugin settings, then click **Save & send test**.

## Features

- **Automatic alerts**: Toggle switches for input requests, task errors, task completion, and AI risk alerts. Short message summaries are on by default and can be turned off for generic text.
- **Scheduled checks** can link directly to the conversation that needs your input. Bark receives the device ID if the link includes one.
- **Manual pushes**: Send custom reminders, links, or images from chat—try `$bark-push Remind me that the backup finished.`
- **History**: Inspect delivery status, lock-screen previews, and failure reasons in the **History** tab. Records stay local on this computer.

## Privacy & notes

- Notification text and task links are sent via `api.day.app` and Apple APNs—avoid sensitive information. Conversation titles and project names are used only for local filtering and never sent to Bark.
- Tapping a notification opens China Cindy (`cindycn://`) by default; switch to Global (`cindy://`) under **Notification link** in plugin settings.
- Independent third-party plugin, unaffiliated with Bark. Thanks to [Finb/Bark](https://github.com/Finb/Bark).
