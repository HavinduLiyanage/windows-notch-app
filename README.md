# Notch for Windows

A small notch at the top of the screen: time, Claude usage and alerts, next meeting, battery, quick notes and Ask Claude.

## Install
1. Download `Notch-Setup` from the [newest release](https://github.com/HavinduLiyanage/windows-notch-app/releases/latest) and double-click it.
2. Windows can show "Windows protected your PC", because the app is not signed. Click **More info**, then **Run anyway**.
3. Open the notch and click **Connect Claude Code** (or **Turn on Claude alerts**).
4. Close Claude Code and open it again in the terminal.

## Updates
Notch looks for a new version when it starts and every 4 hours. It downloads it and shows **Update ready**. Click **Restart**. To look immediately, right-click the open notch and choose **Check for updates**.

## Your data
Your settings, usage numbers, Claude Code activity and notes stay on your computer. Notch uses the internet to read the calendars that you connect, and to get new versions from this GitHub page. Your questions go to Claude through Claude Code. The calendar links are encrypted.

## Claude alerts
- **Claude needs you** (yellow): Claude waits for your permission or your answer. A permission alert comes about 6 seconds after the question.
- **Claude has finished** (green): only for tasks longer than 20 seconds.
- **Limit is low** (red): once for each 5-hour limit, when 20% or less is left.
- A yellow or green dot stays next to the clock until you look.

Alerts add hooks (small commands that Claude Code runs) to `.claude\settings.json`. Your own hooks stay. The hooks save the event type, the session id and the folder name. They do not save your messages.

## Quick note
Press **Ctrl + Alt + N**, type, press Enter. The note goes to the end of `Inbox.md` in your Obsidian vault, with the date and time. Notch only adds lines to this file. You can change the folder and the shortcut in the settings.

## Next meeting
Open the notch and click **Connect your calendars**. Later, right-click the open notch and choose **Calendars**.

- **Google:** on a computer, open Google Calendar > Settings > your calendar > Integrate calendar. Copy the **Secret address in iCal format**.
- **Outlook:** in Outlook on the web, open Settings > Calendar > Shared calendars > Publish a calendar. Choose the details that you want, click Publish, and copy the **ICS** link. If you do not see this, your organization does not allow it. For a work calendar, check that your company permits it: anyone who has the link can see the calendar.

Notch reads the calendars every 5 minutes. All-day events, free time, and cancelled and declined meetings do not show.

## Ask Claude
Press **Ctrl + Alt + A**. Notch gives your question to Claude Code on this computer, so it uses your Claude plan. Here Claude can search the web, but it cannot open or change your files. **Open in terminal** continues the talk in Claude Code.

## Settings
Open the notch and right-click it, or right-click the Notch icon near the Windows clock.

## Usage numbers
They change only while Claude Code runs in a terminal. The open notch shows how old they are. If you already have a status line, Notch does not change it.

## Files
Settings and the log are in `%APPDATA%\Notch`. The log is `notch.log`. It can contain folder paths, so read it before you share it. Uninstalling removes everything that Notch added to Claude Code. Your notes stay.

## For developers
`npm install`, then `npm start` to run it, `npm test` for the tests, `npm run dist` to make the installer.

Each push is tested on Windows. To publish a version: change the version in `package.json`, write `CHANGES.md`, and push. Then open **Actions > Notch > Run workflow**. GitHub publishes it only if all tests pass.
