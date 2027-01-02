# Notch for Windows

A small notch at the top of the screen that helps you work: your day, one task at a time, the plan of Claude Code, Claude usage and alerts, quick notes and Ask Claude.

## Install
1. Download `Notch-Setup` from the [newest release](https://github.com/HavinduLiyanage/windows-notch-app/releases/latest) and double-click it.
2. Windows can show "Windows protected your PC", because the app is not signed. Click **More info**, then **Run anyway**.
3. Move the mouse to the notch and click **Connect Claude Code**.
4. Close Claude Code and open it again. It works in the terminal and in the Code tab of the Claude app.

## Updates
Notch looks for a new version when it starts and every 4 hours. It downloads it and shows **Update ready**. Click **Restart**. To look immediately, right-click the open notch and choose **Check for updates**.

## Your data
Your settings, tasks, usage numbers, Claude Code activity and notes stay on your computer. Notch uses the internet to read the calendars that you connect, and to get new versions from this GitHub page. When you use **Ask Claude** or **I am stuck**, your question and your plan for today go to Claude through Claude Code. The calendar links are encrypted.

## Claude alerts
- **Claude needs you** (yellow): Claude waits for your permission or your answer. A permission alert comes about 6 seconds after the question.
- **Claude has finished** (green): only for tasks longer than 20 seconds.
- **Limit is low** (red): once for each 5-hour limit, when 20% or less is left.
- A yellow or green dot stays next to the clock until you look.

Alerts add hooks (small commands that Claude Code runs) to `.claude\settings.json`. Your own hooks stay. The hooks save the event type, the session id, the folder name and the place of the session file. They do not save your messages. They work for Claude Code on this computer: in the terminal and in the Code tab of the Claude app. Notch cannot see normal chats or cloud sessions.

## What Claude works on
While Claude Code works, the notch shows your request and the last action of Claude, for example "Editing menu.js". Notch reads this from the session file of Claude Code on your computer. It keeps it only in memory and does not save it.

## The plan of Claude Code
In the settings of the notch, turn on **Show the plan of Claude Code**, then close Claude Code and open it again. The notch shows the steps of Claude, the step that it does now, and how long it takes. Claude makes a plan only for bigger work.

This adds two more hooks and the setting `CLAUDE_CODE_ENABLE_TODO_TOOLS` to `.claude\settings.json`. The hooks save the steps and the first 300 characters of your messages, only on this computer. When you turn it off, Notch removes them.

## Tasks with steps
Write the steps in the description of a calendar event. The event becomes a task in the notch:

```
Goal: Send the proposal to the client by 16:00
- Collect facts (20 min): Find the prices and the client email
- Write draft (45 min)
- Check numbers (20 min)
```

- `Goal:` is the finish line. You can leave it out.
- Each step has a name, the minutes, and a short instruction after the colon. A task can have 12 steps.
- You can also add a small task in the notch. Notch never changes your calendar.

Click **Start** to see the map of the task. Click **Step done** after each step. **End the day** shows what you did, and **Copy my week** copies the week as text, for your next plan with Claude.

## Quick note
Press **Ctrl + Alt + N**, type, press Enter. The note goes to the end of `Inbox.md` in your Obsidian vault, with the date and time. Notch only adds lines to this file. You can change the folder and the shortcut in the settings.

## Calendars
Open the notch and click **Connect your calendars**. Later, open the settings of the notch and click **Calendars**.

- **Google:** on a computer, open Google Calendar > Settings > your calendar > Integrate calendar. Copy the **Secret address in iCal format**.
- **Outlook:** in Outlook on the web, open Settings > Calendar > Shared calendars > Publish a calendar. Choose the details that you want, click Publish, and copy the **ICS** link. If you do not see this, your organization does not allow it. For a work calendar, check that your company permits it: anyone who has the link can see the calendar.

Notch reads the calendars every 5 minutes. Cancelled and declined meetings do not show. An event gives an alert before it starts, but not an all-day event or free time. A task gives an alert at its start time.

## Ask Claude
Press **Ctrl + Alt + A**. Notch gives your question to Claude Code on this computer, so it uses your Claude plan. Claude sees your plan for today and can search the web, but it cannot open or change your files. **Open in terminal** continues the talk in Claude Code.

## Spotify
Open the Spotify app on this computer and play a song. The notch shows the song, the artist and the cover, with back, play, pause and next. Click the song to open Spotify.

When a new song starts, the small notch gets wider for 4 seconds and shows its name. Then only the small cover stays. During your task, or when Claude works, only the cover changes.

Notch asks Windows for the song, so you do not sign in, and a free account works too. Nothing goes to the internet. It works only for the Spotify app on this computer, not for the Spotify website or your phone. You can turn it off in the settings of the notch.

## Settings
Open the notch and click the gear. There you can choose the size of the open notch, from 80% to 100%. **More settings** has the rest: shortcuts, position, notes folder and start with Windows. You can also right-click the Notch icon near the Windows clock.

## Usage numbers
Notch asks the Claude Code on your computer every 5 minutes, and when you open the notch. Claude Code asks no model for this, so it uses nothing from your plan. The numbers are for your whole plan: terminal, Claude app, website and phone. The open notch shows how old they are.

Claude Code must be installed and signed in with your plan. Notch never reads your sign-in. In a terminal, a status line also sends the numbers after each answer. If you already have a status line, Notch does not change it.

## Files
Settings and the log are in `%APPDATA%\Notch`. The log is `notch.log`. It can contain folder paths, so read it before you share it. Uninstalling removes everything that Notch added to Claude Code. Your notes stay.

Icons: [Lucide](https://lucide.dev) (ISC licence, in `src/assets`).

## For developers
`npm install`, then `npm start` to run it, `npm test` for the tests, `npm run dist` to make the installer.

Each push is tested on Windows. To publish a version: change the version in `package.json`, write `CHANGES.md`, and push. Then open **Actions > Notch > Run workflow**. GitHub publishes it only if all tests pass.
