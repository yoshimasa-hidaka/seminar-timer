# At a venue without internet (server version)

[Back to the README](../README.en.md) | [日本語](server.md)

This version runs a small server on a PC and shows the timer on an iPad connected to the same Wi-Fi network. No internet connection is needed. The PC can run Mac, Windows, or Linux and must have Node.js installed; no other packages are required.

## First-time preparation

- All platforms: install Node.js. If it isn't installed, the start script shows a notice (and warns if the version is too old). Install the LTS version from [nodejs.org](https://nodejs.org/) and start again. To quit, press `Ctrl + C` in the black terminal window or close it.
- Mac:
  1. If macOS says "cannot verify the developer" (a protection on files received via download, email, or AirDrop), close the warning with **Done** (not **Move to Trash**), open System Settings → Privacy & Security, scroll down, and click **Open Anyway** (first time only; needs an administrator password). On macOS 14 or earlier, right-clicking `start.command` and choosing **Open** also works.
     - If **Open Anyway** does not appear, type `bash ` (with a trailing space) in a terminal, drag `start.command` into the window, and press Enter.
  2. If double-clicking opens a text editor (the executable bit was lost when unzipping), run `chmod +x start.command` in a terminal, or use the `bash` method above.
- Windows:
  1. Double-click `start.cmd`. If SmartScreen says "Windows protected your PC", click "More info" → "Run anyway" (first time only; this protection is attached to downloaded zips).
  2. In the Windows Firewall alert that follows, check both Private and Public and allow access (see step 2 below).
- Linux: run `bash start.sh` in a terminal (to launch from a file manager, `chmod +x start.sh` and choose "Run in Terminal").

Zipping the whole folder is the easiest way to share it (macOS Archive Utility preserves the executable bit).

## How to use it

1. Start it: double-click `start.command` on a Mac or `start.cmd` on Windows, or run `start.sh` on Linux (on any OS, `node server.js` in a terminal also works).
2. The control screen opens in the PC's browser (if it doesn't, open the `http://localhost:8080/control` URL printed in the startup log). The iPad URL and a QR code appear at the top.
   - On Windows, a "Windows Security Alert" appears the first time. **Check both "Private networks" and "Public networks"** and click "Allow access". Venue Wi-Fi is usually classified as public, and with only one box checked the iPad cannot connect.
3. On the iPad, scan the QR (or type the URL) to open the display page. Tap the screen once to enable sound and go full screen.
4. Put the PC and iPad on the same Wi-Fi. If there's no venue Wi-Fi, use the PC's or the iPad's hotspot (see "Without usable venue Wi-Fi" below).

To operate from another PC or phone as well, open the QR under "Control from another PC" in the control screen's details (or `http://<IP>:8080/control`). Any number of control screens stay in sync.

If the iPad cannot connect, try one of the other IPs listed under the QR on the control screen. PCs with virtual networks (WSL, Hyper-V, VirtualBox, VPNs, and so on) have several candidates; the server ranks them by likelihood, but it can guess wrong.

If port 8080 is in use, it falls back to 8081, and so on. The actual port is shown in the startup log and the control screen.

## Without usable venue Wi-Fi

The control and display screens of the server version make no external requests (no CDN, web fonts, or APIs; the QR is generated locally), so they work with no internet. All it needs is a local network path between the PC and the iPad.

If there's no usable venue Wi-Fi, make a closed two-device Wi-Fi with no internet:

- Option 1 (Mac): Make the Mac the hotspot (recommended)
  1. Open System Settings (Apple menu → System Settings…).
  2. In the sidebar, go to General → Sharing.
  3. Click the ⓘ button on the Internet Sharing row, and set "Share your connection to computers using" to Wi-Fi. Use "Wi-Fi Options…" to set a network name and password (WPA2), then click OK.
  4. Turn the Internet Sharing switch On (confirm with "Start").
  5. On the iPad, go to Settings → Wi-Fi and join the Mac's Wi-Fi you just created.
  - This works even with no internet connection (the server auto-detects the Mac's IP even when it lands on `bridge100`, and puts it in the URL/QR).
- Option 1 (Windows): Make the Windows PC the hotspot
  1. Open Settings → Network & internet → Mobile hotspot, check (or edit) the network name and password, and turn it on.
  2. On the iPad, go to Settings → Wi-Fi and join that network.
  - Windows may refuse to turn the hotspot on when the PC itself has no internet connection. In that case use Option 2 (iPad as hotspot).
  - The hotspot side gets the IP `192.168.137.1`. If the PC is also on the venue Wi-Fi, the control screen lists that IP first, so switch to `192.168.137.1` under the QR.
- Option 1 (Linux): Make the Linux PC the hotspot
  - On GNOME: Settings → Wi-Fi → menu in the top-right → "Turn On Wi-Fi Hotspot". Other desktops: use NetworkManager's hotspot feature (`nmcli device wifi hotspot` also works).
- Option 2: Make the iPad the hotspot (cellular iPads only; Wi-Fi-only models don't have this)
  1. On the iPad, open Settings → Personal Hotspot (or Settings → Cellular → Personal Hotspot).
  2. Turn "Allow Others to Join" on and note the Wi-Fi password shown.
  3. On the PC, pick the iPad from the Wi-Fi list.
- Even with venue Wi-Fi, AP isolation (which blocks device-to-device traffic) can prevent the connection. Use Option 1 or 2 in that case.
- On Windows, if the iPad cannot connect, check that Node.js is allowed through the firewall (Windows Security → Firewall & network protection → Allow an app through firewall → Node.js, both Private and Public).

Item names vary slightly by OS version (older macOS: System Preferences → Sharing → Internet Sharing). If you can't find it, type "Internet Sharing" or "Mobile hotspot" in the settings search box.

After opening the display page on the iPad, tap the screen once (this enables sound). If there's no sound, also check the device volume and mute (the bell icon in Control Center).

## Connection check

- The top of the control screen shows how many displays are connected. If the iPad sleeps or switches to another app, it turns into a warning within about 10 seconds.
- If the connection drops, both the iPad and the control screen say so and reconnect on their own.
- If you switch Wi-Fi or a hotspot after starting, the URL and QR on the control screen follow (scan the QR again on the iPad).

## Keeping the PC awake

If the PC sleeps, the server freezes and the timer stops.
- Mac: `start.command` wraps the server in `caffeinate` (released automatically on exit).
- Linux: `start.sh` uses `systemd-inhibit` to block idle and sleep (systemd systems; whether the screen also stays on depends on the desktop environment).
- Windows: the start script cannot block sleep. Keeping the control screen open in Chrome or Edge keeps the display on (Wake Lock). To be sure, set Settings → System → Power → Sleep to "Never" while in use.

## Saved settings

Durations, warnings, bell sound/volume/pitch, iPad sound, presets, language, and display scope are saved to `config.json` and restored on restart; the running clock is saved to `session.json`, so if the server dies and you restart it within 10 minutes it carries on (counting the downtime). Both files are per-device local state and are not committed to the repo.
