# Features

[Back to the README](../README.en.md) | [日本語](features.md)

"⋯" is the menu of the public page. In the server version the same settings are in the details of the control screen.

## Talk and Q&A

- Manage the talk and the Q&A separately (e.g. a 20-min talk + 10-min Q&A).
- When the talk time is up, two bells ring and the timer moves on to the Q&A by itself. In practice mode it stays on the talk and counts the overtime.
- If the talk ends early, use "Go to Q&A" under "⋯". It is not among the main buttons, nor on the Q key, so that it is not pressed by accident. Pressed it by mistake? "Back to talk", in the same place, resumes where the talk would have been.
- To wait until the talk really ends, set "When the talk time is up" under "⋯" to "Show overtime (go to Q&A manually)". The timer then counts the overtime in red (e.g. +01:23) until you press "Go to Q&A". The overtime is deducted from the Q&A, so the overall end time does not move.
- "Reset" returns to standby with the same durations and clears the message. While time remains it takes two presses, to prevent accidents. With a program loaded the button reads "Next talk".
- The iPad shows the current phase (Talk / Q&A) and a large remaining time.
- Press the big number to switch between the remaining time in the current phase and the total remaining (including Q&A) — synced between the iPad and the control screen.
- The projected end time is shown while running (e.g. "Ends ~ 14:35").

## Colors and bells

- A warning bell can sound a few minutes before the talk ends. You can set two (warning 1 and warning 2, e.g. 5 min and 1 min before); warning 2 is off by default (0 disables it).
- Two bells at talk end, three bells at Q&A end (the whole session). With the manual setting, an overrunning talk blinks red.
- On moving to the Q&A the screen turns purple, with a large "Q&A" and a small "The talk time is over"; nothing flashes. When the whole time including the Q&A is used up, "TIME UP" fills the screen and flashes red and yellow until you reset. Without a Q&A this happens at the end of the talk.
- The color goes green (talk) or purple (Q&A) → amber, and "TIME UP" when the time is used up. It turns amber within the warning time during the talk, and in the last 60 seconds during Q&A (Q&A is color-only, no bell).
- You can ring the manual bells 🔔1 / 🔔2 / 🔔3 anytime.

## Bell sounds

- Choose from 14 timbres (each previews when selected): Clear bell (a lower core that rings longer; the default), Desk bell (the timekeeper's call bell; three versions, computed from an analysis of three real bells), Timer (kitchen-timer beeps), Alarm (two-tone warble), School bell (Westminster chimes), Doorbell, Chime, Bell, Gong, Xylophone, Beep, and Buzzer. For 1, 2, and 3 bells, Clear bell / Desk bell / Timer / Alarm / Gong / Buzzer strike one, two, or three times, and School bell plays one, two, or three phrases.
- Adjust volume and pitch with sliders. Pitch moves in semitones from −12 to +12 (one octave down or up; desk bells stop at +3), shows the current value, and double-click (double-tap on iPad) resets it.
- The gap between strikes for 2 and 3 bells is adjustable too (0.5× to 3× the voice's natural spacing; the readout shows seconds for the selected voice, and releasing previews two bells).
- With two devices, the sound of the controlling device and that of the speaker's display can be switched separately (useful when the PC is connected to the room speakers).

## How two devices are linked

- Keep the control page open. If you reload it by accident, it resumes in the same tab (tap once to get the controls back).
- If the connection drops, the display's clock keeps running and shows a warning. Pauses and messages made meanwhile apply once it reconnects.
- Traffic goes through two public MQTT relays at once (EMQX and HiveMQ), encrypted with a key derived from the code. Anyone who knows the code can watch and can switch the large number between the current part and the total, and can answer messages with "Got it", so do not leave it on a screen the audience can see.
- Public relays come with no guarantee, and a venue network that blocks ports 8084 and 8884 will not work. Try it at the venue beforehand; if it fails, use a phone hotspot, the [server version](server.en.md), or a single device.

## Chair view and messages

- **Chair view**: "👤 Use the chair view", under "⋯", leaves only large buttons for start, reset, bells, messages (quick ones and your own text) and ±1 min. The clock is kept small enough to leave room for the buttons, as it is while the timer is shown on another device, and before the start on a single device. "🔗 Copy a link for the chair" opens in this view. To show the timer on another device, press "📡 Show on another device".
- A quick-phrase button turns yellow while its message is showing; press it again to clear.
- From the PC, flash a message such as "5 minutes left" large across the top of the iPad (quick phrases and free text).
- The message currently showing also appears on the control screen, so you don't forget to clear it.

## Importing a program (public page)

- **Indico**: enter the event URL (`https://…/event/77/`) and press "Load from Indico" to read its public timetable, then choose the day and, for parallel sessions, the room. Indico slots include the discussion, so the common Q&A time is taken out of each slot. For events that need a login, open the page shown in the dialog, copy all of its text, and paste it.
- Open "📋 Import a program" under "⋯" and paste a table copied from Excel or Google Sheets. CSV files work too (UTF-8 and Shift_JIS), and so do lines such as `10:00-10:40 Jane Doe`.
- Headers: Start, End, Speaker, Title, Talk, Q&A, Warning 1, Warning 2, in any order; any of them may be missing. Blank Q&A and warnings use the common values.
- Bell times can be written two ways: "Warning 1 / Warning 2" are minutes before the end of the talk; "Bell 1 / Bell 2 / Bell 3" are minutes from the start (bell 2 = end of the talk, bell 3 = end of Q&A).
- Check and edit the result in a table before using it. Rows with a guessed time or unreadable cells are marked.
- "Next talk" moves to the next row: speaker, title, durations, and warnings. In standby, ◀ ▶ step back and forth. The list can be edited during a talk without touching the running clock.
- A break shows a blue countdown with the next speaker and ends with one bell. If the next row has a start time, "Resume at 14:00" aligns the countdown to it.
- The list is kept in that browser. With two devices, only the current entry (during a break, the next speaker) is sent to the display. A link such as "For the chair", however, contains the names and titles of the list, so mind who receives it (titles are left out of long lists).
- **Ready-made link**: "🔗 Copy a ready-made link" next to the Indico day gives a link for the chair or the room staff. It opens with that day's program loaded, including the room, Q&A and warning settings. If a row needs a look, or another program is already loaded, the list is shown first.
- **Behind or ahead of schedule**: with start times in the program, the controlling device (never the display) shows e.g. "7 min behind schedule" and who is next, assuming the current talk uses its planned time.

## Links and practice (public page)

- **Links**: "Copy a link for someone", under "⋯", puts the talk, Q&A and warning times in a link. If a program is loaded, it goes into the link too (except "For practice"). "For the chair" opens in the chair view, "For practice" in the practice view.
- **Warnings counted from the start**: under "Change times", the field below each warning shows it as minutes from the start, and can be typed in (25 in a 30-min talk = 5 min before the end).
- **Practice**: "🎤 Practice a talk", under "⋯", shows the elapsed time without pauses. Press "Lap" (L key) at each change of section; the next run shows the difference from the last one. Only the last run is kept, on the device.

## Times and keyboard

- Apply a preset (e.g. 10+5 / 15+5 / 20+5 / 25+5 / 30+10 / 45+15) with one tap. In "Edit presets" under the details section you can type the talk, Q&A, warning 1, and warning 2 minutes directly, and add or delete rows.
- Time settings apply instantly (input fields and −/+ steppers).
- Keyboard: Space = start/pause, R = reset, Q = to Q&A and T = to Talk (when set to manual), N = next talk, ←/→ = ±10 s, ↑/↓ = ±1 min.
- To prevent mistakes, time settings and presets are disabled during a talk (also while paused), reset takes two presses while time remains, and deleting a preset asks for confirmation.
- Switch between 日本語 / English (the control screen, iPad display, and messages all follow).

## On an iPad or a projector

- It keeps the screen awake via the Screen Wake Lock API (iPadOS 16.4+). To be sure, set the device's Auto-Lock to "Never".
- Adding it to the Home Screen hides Safari's UI and runs full screen.
- Once the public page is on the Home Screen, it also starts offline for use on one device. Before you go to the venue, check once that it opens in airplane mode.
- For a projector connected to the computer, choose "🖥 Open a display window" under "⋯", put that window full screen on the projector, and control from the main window (synced within the same browser; the sound comes from the main window).
- The public page keeps its settings in the browser of the device. For the server version, see [its page](server.en.md).
