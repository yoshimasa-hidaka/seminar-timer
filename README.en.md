# Seminar Talk Timer / 講演タイマー

[日本語](README.md)

This is a timer for talks at seminars and workshops. It shows the time remaining for the talk and the Q&A in large digits, and rings a bell at the warning and at the end. You can control it from your own Mac or PC while an iPad or another screen faces the speaker.

It runs in the browser. There is nothing to install and no account to create.

https://yoshimasa-hidaka.github.io/seminar-timer/

![The controls on the left, and the speaker's screen on the right](docs/img/pair.en.png)

## Choosing a setup

To control the timer yourself while the speaker sees the time, open the page above on two devices and link them. Both need an internet connection, but they do not have to be on the same Wi-Fi network.

A single device can also serve as both the display and the controls. In that case the internet is needed only the first time you open the page.

If the venue has no internet and you still want two devices, you can run a small server on a PC. This requires Node.js; see [the server version](docs/server.en.md).

## Using two devices

1. On your Mac or PC, open the [timer page](https://yoshimasa-hidaka.github.io/seminar-timer/) and choose "With two devices", then "Controlling". A QR code and an eight-character code appear.
2. Scan the QR code with the camera of the iPad that will face the speaker. On a device without a camera, open the same page, choose "With two devices", then "Showing the speaker", and type the code.
3. Tap the iPad screen once. Browsers do not allow a page to play sound until it has been tapped.
4. On your own device, choose the talk and Q&A times and press "Start". For example, "25+5" means a 25-minute talk followed by 5 minutes of Q&A.

Both devices remember their role and the code, so next time you can press "Same as last time" on each.

The two devices communicate through public relay servers. These come with no guarantee, and some venue networks block them. Before the session, connect at the venue and check that your screen shows "📡 1", that "🔔1" rings on the iPad, and that a message appears there. If the devices do not connect, try a phone hotspot or use the iPad on its own.

The traffic is encrypted, but anyone who knows the code can see the display, so do not leave the code on a screen the audience can see. Keep the controlling page open while the timer is in use.

The current version has been tested in Chrome. It has not yet been tested on a physical iPad.

## Using one device

Open the page, choose "On this device only", set the times, and press "Start". On an iPad, choose "Add to Home Screen" from Safari's Share menu, and the timer will also start offline from then on.

## Display and bells

![From left: five minutes left in the talk, the Q&A, and time up](docs/img/screens.en.png)

The background color changes as time passes.

| State | Display | Bells |
|---|---|---|
| During the talk | Green, turning amber at the warning | One, at the warning |
| End of the talk time | Switches to the Q&A and turns purple | Two |
| Last minute of the Q&A | Amber | None |
| End of the Q&A | "TIME UP" flashes in red and yellow | Three |

The timer moves to the Q&A by itself when the talk time is over. If a talk ends early, choose "Go to Q&A" in the "⋯" menu.

## Other features

If you load the program of a workshop, the speaker's name, the title, and the times change with each talk. You can [import it](docs/features.en.md#importing-a-program-public-page) from the URL of an Indico event or paste a table from Excel or a similar application.

The chair can send the speaker [messages](docs/features.en.md#chair-view-and-messages) such as "5 minutes left", either from a list of set phrases or typed on the spot.

For rehearsals, a [practice view](docs/features.en.md#links-and-practice-public-page) records the time of each part of a talk and compares it with the previous run. You can also make a link with the times already set and give it to students or speakers.

There are 14 bell sounds and four color schemes, including a black background for dark rooms and one designed for color-blind viewers. The interface is available in Japanese and English.

## Further documentation

[Features](docs/features.en.md) describes each function in detail, including the keyboard shortcuts. [The server version](docs/server.en.md) covers preparation for venues without internet. [Developer notes](docs/development.en.md) explain how to host the page yourself and how the source code is organized.

## License

Released under the [MIT License](LICENSE).
