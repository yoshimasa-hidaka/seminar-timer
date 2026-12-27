# Seminar Talk Timer / 講演タイマー

[日本語](README.md) | **English**

A timer for seminars and workshops. It shows the speaker the time left for the talk and the Q&A in large digits and rings bells. Control it from your Mac or PC, with an iPad facing the speaker.

**▶ Use it now: [https://yoshimasa-hidaka.github.io/seminar-timer/](https://yoshimasa-hidaka.github.io/seminar-timer/)** (free, nothing to install, opens in the browser)

![Left: the controls in your hands. Right: what the speaker sees](docs/img/pair.en.png)

## Three ways to use it

| Way | Needs | Start |
|---|---|---|
| **Two devices** (you control, the speaker sees) | Internet on both; they need not share a Wi-Fi | "With two devices" on the public page |
| **One device** | Internet only the first time | "On this device only" on the public page |
| **Two devices without internet** | Node.js on the PC; PC and iPad on the same Wi-Fi | [Server version](docs/server.en.md) |

## Two devices

1. **On your Mac or PC**, open the [public page](https://yoshimasa-hidaka.github.io/seminar-timer/) and choose "With two devices", then "Controlling". A QR and an 8-character code appear.
2. **On the iPad (or other device) facing the speaker**, scan the QR with the camera. Without a camera, open the same page, choose "With two devices", then "Showing the speaker", and enter the code.
3. **Tap the iPad once.** This lets it play sound.
4. On your device, choose the times (`25+5` is a 25-minute talk and 5 minutes of Q&A) and press Start.

Next time, press "Same as last time" on both.

### Check before the session

- Your screen shows "📡 1" (the number of connected displays).
- "🔔1" rings on the iPad. If not, tap the iPad again and check its volume and mute.
- A message you send appears on the iPad.
- If they do not connect: use a phone hotspot, or run the iPad alone with "On this device only".

> **Note**: The two devices are linked through public relays that come with no guarantee, so always try it at the venue first. The content is encrypted, but anyone who knows the code can watch. Keep the controlling page open. The newest version has been checked in Chrome, not yet on a physical iPad.

## One device

Open the public page, choose "On this device only", choose the times, and press Start. On an iPad, "Add to Home Screen" in Safari's Share menu makes it available offline from then on.

## What the screen shows

![From left: five minutes left, Q&A, time up](docs/img/screens.en.png)

| When | Screen | Bells |
|---|---|---|
| During the talk | Green; amber from the warning on | One at the warning |
| The talk time is up | Moves to the Q&A by itself and turns purple | Two |
| Last minute of the Q&A | Amber | None |
| The whole time is used up | "TIME UP" flashes red and yellow | Three |

While running, the main buttons are Pause and Reset. If a talk ends early, use "Go to Q&A" under "⋯".

## What it can do

- **[Import a program](docs/features.en.md#importing-a-program-public-page)**: speakers, titles, and times from an Indico URL or an Excel table.
- **[Chair view and messages](docs/features.en.md#chair-view-and-messages)**: show the speaker "5 minutes left" and the like in large letters.
- **[Practice](docs/features.en.md#links-and-practice-public-page)**: time each part of your talk and compare it with the last run.
- **[Links with the times](docs/features.en.md#links-and-practice-public-page)**: send a chair or a speaker a link with the times set. It starts a separate timer on their device; the screens are not linked.
- **Sounds and colors**: 14 bell sounds and 4 color schemes, including a dark one and a color-blind-friendly one. Japanese and English.

## More

- [Features](docs/features.en.md): bells, messages, programs, keyboard
- [Without internet (server version)](docs/server.en.md): starting it, security warnings, hotspots
- [Developer notes](docs/development.en.md): hosting it yourself, tests, layout

## License

MIT License ([LICENSE](LICENSE))
