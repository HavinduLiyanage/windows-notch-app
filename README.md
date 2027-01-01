# Notch for Windows, version 2

A small notch at the top of the screen: time, Claude usage, Claude alerts, battery and quick notes.

## Install or update
1. Double-click `Notch-Setup-2.0.0.exe`. If you have version 1, it is replaced and your settings stay.
2. Windows can show "Windows protected your PC", because the app is not signed. Click **More info**, then **Run anyway**.
3. Open the notch and click **Turn on Claude alerts** (or **Connect Claude Code** on a new computer).
4. Close Claude Code and open it again in the terminal.

## Claude alerts
- **Claude needs you** (yellow): Claude waits for your permission or your answer. A permission alert comes about 6 seconds after the question.
- **Claude has finished** (green): only for tasks longer than 20 seconds.
- **Limit is low** (red): once for each 5-hour limit, when 20% or less is left.
- A yellow or green dot stays next to the clock until you look.

Alerts add hooks (small commands that Claude Code runs) to `.claude\settings.json`. Your own hooks stay. The hooks save the event type, the session id and the folder name. They do not save your messages.

## Quick note
Press **Ctrl + Alt + N**, type, press Enter. The note goes to the end of `Inbox.md` in your Obsidian vault, with the date and time. Notch only adds lines to this file. You can change the folder and the shortcut in the settings.

## Settings
Open the notch and right-click it, or right-click the Notch icon near the Windows clock.

## Usage numbers
They change only while Claude Code runs in a terminal. The open notch shows how old they are. If you already have a status line, Notch does not change it.

## Files
Settings and the log are in `%APPDATA%\Notch`. If something goes wrong, send `notch.log`. Uninstalling removes everything that Notch added to Claude Code. Your notes stay.

## For developers
`npm install`, then `npm start` to run it, `npm test` for the tests, `npm run dist` to make the installer.
