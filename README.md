# Study Log for Obsidian

**A study-time tracker that lives inside your Obsidian vault.** Press play when you start studying, press stop when you finish. Study Log turns those sessions into a colorful dashboard with a daily goal, streak, graphs, a breakdown by subject and activity, a full history, and a study to-do list, all inside a normal note.

- **One plugin, nothing else to install.** No Dataview, no templates, no accounts.
- **Works everywhere Obsidian does:** desktop, tablet and phone, light and dark themes.
- **As many dashboards as you like.** One per exam, course or project (CFA, CA Finals, Languages...). Each keeps its own sessions, subjects, tasks and goal.
- **Your data stays yours.** Every session is a plain Markdown note in your vault. The plugin makes no network requests.
- **Updates improve all-in-one dashboards automatically.** If you use separate blocks, run **Update custom study log (add missing blocks)** to add new cards. Updates do not rewrite your session notes.

Jump to [Installation](#installation) (BRAT is the recommended way) or read on for a tour.

For a concrete setup, see [how to track study hours by subject](https://tools.tanish.digital/blog/obsidian/study-dashboard/track-study-hours-by-subject/), with examples for weekly revision, daily goals, and reviewing your activity heatmap.

---

## Latest release

**Study Dashboard is now Study Log.** Existing users should point their BRAT entry to `tanishdt/study-log`, the renamed repository. Keep the same plugin ID and installation folder; do not uninstall or delete `data.json`. Old Markdown blocks continue to render.

[1.10.6](https://github.com/tanishdt/study-log/releases/tag/1.10.6)

The old default Study Dashboard title now displays as **Study Log** inside Obsidian. Custom log titles are kept. Click the pencil next to the timer greeting to set or edit your name; the name is stored locally in this vault.

Each dashboard remembers its **Group by** selection (Subject, Activity, or Subject + activity) across refreshes and restarts.

**Subject + activity** shows only named activities under each subject. Untagged time still counts toward the subject total.

**Study tasks** adds a small to-do list directly below the timer. Add tasks with Enter, tick them off, or open **Details** to assign a subject, due date, or notes. Each dashboard has its own list.

### Rename legacy vault data

Old default Study Dashboard filenames and session folders are migrated to Study Log without overwriting an existing file or folder. New full dashboard blocks use `study-log`; the legacy fence stays readable. Run **Study Log: Rename legacy Study Log files** to retry or migrate the active log note’s exact old block. Existing study sessions, task data, and custom titles are preserved. The Obsidian plugin ID and the `.obsidian/plugins/study-dashboard` installation folder intentionally remain unchanged for compatibility.

## A tour of the dashboard

### Start a session and see where you stand today

![Header card with goal ring, session clock and start button, followed by the four stat tiles](docs/shot-header.png)

The top card is where you log time.

- Press the round **play** button to start a session and **stop** to finish it. The clock counts up live. Sessions are named *Session 1, 2, 3...* and the numbering starts again every day.
- Pick a **subject** and optionally add a **note** before you start. The subject box is searchable: type to filter your subjects, press Enter to pick one, or choose *Add “your text”* to create a new subject on the spot.
- The **ring on the left shows today's progress towards your daily goal**: time studied today divided by the goal. With a goal of 2 hours, 1 hour studied reads 50%. It turns green at 100%, and it starts again from 0% every morning, which is why it reads 0% in the screenshot (nothing logged yet today, even though yesterday was a long day). Click the ring or **Goal** to choose **Today’s goal** or **Default goal**. Enter hours (e.g. `7.5` is 7 hours 30 minutes).
- Under the card, four **stat tiles** show **Today**, **This week** and **This month** (the last two compared with the same stretch of the previous period, so Wednesday is compared with last Wednesday) and your **Streak**: consecutive days that reached your minimum. The small pencil on the Streak tile changes that minimum for this dashboard.

> The screenshots were taken with version 1.1. Since then the subject picker became a searchable box and the goal can be edited from the ring.

### Keep a study to-do list

- Type a task and press **Enter** or **Add**. Use **Details** to include an optional subject from this dashboard, a due date, or notes.
- Check tasks off and switch between **Open**, **Done**, and **All**. On **Done**, uncheck a task to reopen it. Open tasks with due dates sort first, earliest first.
- Select a task’s title to edit it. The trash action asks before deleting it.
- Tasks and their notes are saved per dashboard in the plugin’s `data.json`, not as individual Markdown notes. Completing a task never logs time. Include this file when backing up or moving your task list.
- Existing all-in-one dashboards get the card automatically. For separate blocks, run **Update custom study log (add missing blocks)** or add a `study-tasks` block with the matching dashboard ID.

### See your trend and what you spent time on

![Stacked study-time graph with a dashed goal line, next to the by-subject breakdown](docs/shot-graph.png)

- The **Study time** graph shows the last 7, 14 or 30 days. Each bar is **stacked by subject** in that subject's color, and each dashed green mark shows the goal for that date, if recorded. The Y-axis shows hours and the 7- and 14-day views label every date. The dotted **Average** line shows the average across the selected range, including days with no study time. Click **Goal** or **Average** in the legend to show or hide each line independently. Each dashboard remembers both choices. Use **Chart height** to make the plot taller or shorter; each dashboard remembers its setting. Hover (or tap) a bar for that day's details.
- **Study breakdown** shows time by **Subject**, **Activity**, or **Subject + activity** (activities listed under each subject). Use the **Subject** and **Activity** filters separately or together to narrow the total. Switch between **Today** (the default), **Yesterday**, **Week**, **Month** and **All**. The gear opens subject management.
- Both are interactive: click a bar or a subject and the session list below narrows to it (see [Filtering](#clicking-to-filter)).

### Spot your consistency

![Activity heatmap with one square per day for the last 26 weeks](docs/shot-heatmap.png)

The **Activity** heatmap has one square per day for the last 26 weeks, like a contribution calendar. It uses the same dark red, red, yellow, green and dark green palette as Productivity Dashboard. Color shows progress toward **that date’s goal**, not today’s. Hover, focus, or tap for the exact date, time studied, goal, and percentage achieved. Click or tap to list that day’s sessions and, if needed, use **Edit selected day’s goal** to set or correct only that date. Older days from before 1.6.0 don’t have a known goal until you enter one; their logged hours are kept and shown as unscored. Days with no study are neutral; studied days with no goal are striped. Today has an outline.

Use the **gear** in Activity to edit all five percentage bands and colors in one dialog. Enter the starting percentage for each band (the first begins at zero), pick a color or paste a hex code, then **Save**. **Reset to defaults** restores the original palette and the 25%, 50%, 75%, and 100% cutoffs when saved. The legend updates immediately. Colors apply to this dashboard’s past and present dates, but their recorded goals and study sessions don’t change.

The **This week** and **This month** overview tiles show how many distinct days have study time and the average per logged day. For example, 6 hours across 3 logged days is 2 hours per logged day; days without study time aren’t included in the average.


### Review, edit and fix any session

![Session list grouped by day with subject chips, edited badges and edit and delete buttons](docs/shot-sessions.png)

Every session is listed newest first, grouped by day with each day's total. Use the **pencil** to change the date, start, end, subject or note (for example when you forgot to press stop), and the **bin** to delete. Edited sessions get an *edited* badge, and each edit is recorded in the session's note (see [Editing](#editing-and-deleting-sessions)).

### And more

- **View all data:** a **Data** card at the end opens a searchable, sortable table of every session, with **Copy CSV** and **Save CSV to vault**.
- **Make it yours:** **Customize layout** lets you drag sections around with a smooth animation, hide them, and resize each one (⅓, ½, ⅔ or full width). The **Width** box next to it sets how much of a wide monitor the dashboard uses (75% by default).
- **Several dashboards:** each with its own sessions, subjects, goal and streak minimum.

---

## Using it in detail

### Logging your study time

**Start.** Choose a subject and optionally write a note, then press the green play button. A note for the session is created immediately, so even if Obsidian closes, the start time is safe.

**Stop.** Press the red button. The end time and duration are saved.

**Session numbers.** Sessions are called *Session 1, Session 2, Session 3...* for each day. The next day starts again at Session 1. Old days are kept until you delete them.

**Midnight.** A session that runs past midnight counts towards the day it started.

**Only one at a time.** A dashboard can have one running session at a time. Different dashboards can each have their own.

**Status bar (desktop).** While a session runs, the status bar at the bottom of Obsidian shows a live timer, so you can see it from any note.

**Forgot to stop?** If a session has been running for 12 hours or more, the dashboard warns you. When you press stop, you are asked to enter when it really ended instead of recording a huge session.

---

### Subjects

Subjects work like tags. Each one has its own color, used everywhere: the subject box dot, the graph, the subject bars, the session cards.

- **Add one:** type a new name in the subject box and start the session. It is added to your list automatically. The same happens when you type a new subject while editing a session.
- **Remove one:** press the gear icon in the *Study breakdown* card and use the bin next to it.
- Removing a subject only removes it from your subject list. Past sessions keep their subject, and the stats still count them.
- Names are matched ignoring upper/lower case, so *Ethics* and *ethics* are the same subject and get the same color.
- Leaving the subject empty files the session under **No subject**.

---

### Editing and deleting sessions

Press the **pencil** on any session. You can change:

- date,
- start time and end time,
- subject,
- note.

This works for finished sessions and for a running one (for example to correct a late start). To turn a finished session back into a running one, clear the end time.

**Automatic history.** Whenever you change something, the plugin writes a line at the bottom of that session's note, for example:

```

---

### Clicking to filter

The dashboard is interactive. Click any of these and the **Sessions** list narrows down:

- a **bar** in the study time graph (that day),
- a **square** in the activity heatmap (that day),
- a **subject** in the Study breakdown card.

Active filters appear as blue chips at the top of the Sessions card. Click a chip to remove that filter. You can combine a day and a subject.

---

### Width on big screens

On a wide monitor the dashboard uses **75%** of the window and sits in the middle, so it is not stretched edge to edge. The **Width** box at the top left sets it per dashboard: type a percentage (50 to 100) and press Enter, or use the **−** and **+** buttons to move in steps of 5. Nothing changes while you type, so it never jumps around. The default for new dashboards is in the settings. On phones and narrow panes the full width is used and the box is hidden. This applies to the all-in-one `study-log` block.

### Customize layout

Press **Customize layout** at the top right of the dashboard. Every block gets a bar and a dashed frame:

- **Move:** drag the grip on the left of a block's bar onto another block, or use the up and down arrows. Blocks glide to their new places and the one you moved pulses briefly.
- **Resize:** drag the handle on the right edge of a block, or press **⅓**, **½**, **⅔** or **Full** in its bar. Sizes snap to those widths, a small badge shows the percentage while you drag, and blocks that fit side by side sit on the same row. Resizing only applies on wide screens. On phones every block is full width.
- **Hide:** the eye button hides a block you do not need. Show it again the same way.
- **Reset layout** puts everything back, and **Done** leaves edit mode. Changes save automatically per dashboard, and new sections added by future updates appear on their own.

Animations are skipped if your system is set to reduce motion.

### View all data

The **Data** card at the bottom has a **View all data** button. It opens a table of every session you have logged: date, session number, start, end, duration, subject and note, plus totals. Search it, click a column heading to sort, click a row to open that session's note, **Copy CSV** to paste into a spreadsheet, or **Save CSV to vault** to write `<sessions folder>/<dashboard id>-export.csv`.

---

### Using several dashboards

Create as many dashboards as you want, for example *CFA*, *CA Finals* and *Languages*. Each dashboard has:

- its own note and block,
- its own folder of sessions (`Study Logs/<dashboard id>/`),
- its own subject list, colors and statistics.

They never mix. To add another, open a new note and run **Create study log** again.

You can see all dashboards, manage their subjects, or make the plugin forget one under **Settings → Study Log**. Forgetting a dashboard does **not** delete its session notes.

---

### Settings

Open **Settings → Community plugins → Study Log**.

| Setting | What it does | Default |
| --- | --- | --- |
| **Sessions folder** | Where session notes are stored. Each dashboard gets a subfolder. Changing it does not move existing notes. | `Study Logs` |
| **Week starts on** | Monday or Sunday. Affects "This week", comparisons and the heatmap columns. | Monday |
| **Daily goal (default)** | Recurring goal, effective from the day it changes. Per-dashboard defaults and one-day overrides take priority. The dashboard’s **Goal** menu lets you choose today’s goal or that dashboard’s recurring default. Enter hours. `0` means no goal. | 120 |
| **Dashboard width (default)** | How much of the window the dashboard uses on wide screens (50 to 100%). Each dashboard also has its own slider at the top. Narrow windows and phones always use the full width. | 75% |
| **Streak minimum (default)** | Minutes you need in a day for it to count towards your streak. Every dashboard starts with this value, and each one can override it with the pencil on its Streak tile (for example 30 minutes for studying, 4 hours for work). | 30 |

The same page lists your dashboards, with buttons to manage subjects or forget a dashboard.

---

### Commands

Open the command palette (Ctrl/Cmd + P) and search for the command name.

| Command | What it does |
| --- | --- |
| **Create study log** | Asks for a name and inserts a dashboard into the current note (or creates a note if none is open). |
| **Start or stop study session** | Starts or stops a session without opening the dashboard. If you have several dashboards, you pick one. Starting this way reuses the last subject. Great for a hotkey or the mobile toolbar. |
| **Convert study log to custom blocks** | Replaces the all-in-one dashboard in the current note with separate blocks you can rearrange. See below. |
| **Update custom study log (add missing blocks)** | After an update adds a new block type, adds the missing ones at the end of your custom layout. |

---

### Build your own layout

By default your note contains **one** block:

````
```study-log
id: cfa
```
````

The plugin draws the whole dashboard from it. That is why **every plugin update improves your existing dashboards automatically**: new charts and tweaks just appear.

If you want full control of the layout, run **Convert study log to custom blocks**. The single block is replaced with separate ones, each under its own heading, which you can reorder, delete, or surround with your own text and other notes:

| Block | Shows |
| --- | --- |
| `study-timer` | The header card with ring, clock, play button, subject and note |
| `study-stats` | The four stat tiles |
| `study-graph` | The stacked study time graph |
| `study-subjects` | The study breakdown by subject and activity |
| `study-heatmap` | The activity heatmap |
| `study-tasks` | The study to-do list |
| `study-sessions` | The session list |
| `study-data` | The "View all data" card |

Each block just needs the dashboard id:

````
```study-graph
id: cfa
```
````

You can also put the same block in several notes, for example just the timer on your daily note. All blocks of one dashboard stay in sync, including the click-to-filter behaviour.

**Trade-off:** a custom layout is yours, so new block types introduced by future updates are not added automatically. Run **Update custom study log (add missing blocks)** whenever you want them, and delete any you do not need.

---

### Where your data lives

Every session is an ordinary note named like `2026-12-09 Session 1.md` inside `Study Logs/<dashboard id>/`. At the top of each note is its data:

```yaml
---
dashboard: "cfa"
session: 1
date: 2026-12-09
start: "2026-12-09T18:00:00"
end: "2026-12-09T19:10:00"
duration: 70
subject: "Ethics"
note: "Chapter 3"
edited: false
---
```

| Field | Meaning |
| --- | --- |
| `dashboard` | Which dashboard the session belongs to. |
| `session` | The number for that day. |
| `date` | The day the session started. |
| `start`, `end` | Local date and time. `end` is empty while the session is running. |
| `duration` | Length in minutes (empty while running). |
| `subject`, `note` | What you studied and your note. |
| `edited` | `true` once you have edited the session. |

Because they are plain notes you can:

- write anything you like below the data (what you learned, links, questions),
- search them, link to them and sync them like any note,
- query them with Dataview or Bases, for example:

````
```dataview
TABLE subject, duration AS "min", note
FROM "Study Logs/cfa"
WHERE dashboard = "cfa"
SORT start DESC
```
````

- edit the data by hand. The dashboard reads it again as soon as you save.

The study-session records are Markdown notes. Study tasks (including their notes and completion status), reusable subject and activity options, and dashboard settings are stored separately in the plugin’s `data.json` (`.obsidian/plugins/study-dashboard/data.json` with the default configuration folder). To back up or move your task lists, include that file as well as your session notes.

---

### Updates

The dashboard is drawn by the plugin, not stored in your note. When the plugin updates, every dashboard picks up the changes the next time it is shown. Updating only replaces plugin code. **Your session notes are never rewritten by an update.** If a future version needs a different note format, it will migrate your data safely rather than discard it.

- **BRAT** checks for updates automatically.
- **Community store** shows an *Update* button under Settings → Community plugins.
- **Manual installs:** replace the three files and reload Obsidian.

---

### Phone and tablet tips

- The layout adapts to the width of the note, so it also works in a narrow side pane, a split view or a very wide monitor.
- Buttons and inputs get larger tap targets on touch devices.
- Tap a bar in the graph to see its details in the line above it (there is no hover on touch screens).
- For one-tap logging from anywhere, add **Start or stop study session** to your mobile toolbar (Settings → Mobile → Configure).
- Obsidian may pause timers in the background on a phone. That is fine: the start time is saved in the note, so the elapsed time is always correct when you come back.
- Sync your vault as you normally do. A session started on your phone shows as running on your laptop.

---

### FAQ and troubleshooting

**The dashboard shows "no dashboard id in this block".**
The block needs a line `id: something`. Run **Create study log** to generate a valid one.

**I pressed Start but nothing happened.**
A session may already be running on this dashboard (possibly started on another device). Look for the green *running* badge in the session list, stop it, then start again.

**My sessions are missing after I moved my vault or renamed the folder.**
The plugin looks in the **Sessions folder** from settings. Point the setting at the folder that holds your session notes, or move the notes back. They are identified by the `dashboard` field in their data.

**Two devices both show a running session.**
This can happen if you start at the same moment on two devices before they sync. Stop or delete one of them.

**The week or streak numbers look off by a day.**
Check **Week starts on** in settings. Remember that a session counts for the day it *started*, and that the streak needs at least the streak minimum in a day. You can see it on the Streak tile ("... /day to count") and change it with the pencil.

**Can I log time I forgot about?**
Yes: start a session, then press the pencil and set the real date and start/end times. Or create a note by hand using the format above.

**Can I change the colors?**
Subject colors are chosen automatically and consistently from their names. Theme colors follow your Obsidian theme. If you want to customize further, every element has a class starting with `sd-`, so you can target it with a CSS snippet.

**Will deleting the plugin delete my data?**
Your session notes stay in your vault. Before uninstalling or removing the plugin folder, back up its `data.json` if you want to keep tasks and dashboard settings.

---

### What each part of the dashboard does

#### Header card: goal ring, greeting, timer and play button

**Avg session today** shows the average length of completed sessions that started today. A running session does not enter the average until you stop it.

- The **ring** (top left) shows **today's studied time as a percentage of your daily goal**. With a goal of 2 hours, 1 hour studied reads 50%, and 2 hours or more reads 100% and turns green. It only counts today, so it starts again at 0% every morning (a session counts for the day it started). It shows 0% when nothing is logged yet today, even if you studied a lot yesterday. Hover it to see the exact time, for example "1h 05m of 2h studied today".
- **Click the ring or Goal** to pick **Today’s goal** (one day only) or **Default goal** (recurring, starting today). Both take hours; `7.5` means 7 hours 30 minutes, and `0` turns the selected goal off. Changing the default preserves earlier days and date-specific goals.
- The line under the dashboard name tells you where you stand: how much is left to reach your goal, that you reached it, that you are currently studying, or a nudge to keep your streak going.
- The **clock** and the round **play/stop button** sit at the top right. The clock shows the session number (Session 1, 2, 3...) and counts up live while you study. A red dot pulses while a session is running, and the card turns green.
- Below them: when idle, the **subject box** (with a colored dot) and an optional **note** field. Click the subject box (or its arrow) to see all your subjects, and keep typing to narrow the list; use the arrow keys and Enter (or tap) to pick one. If what you typed is new, choose *Add “your text”* and it is saved to your list when you start the session. While running, you see the subject, the note, and an **Edit start time** link.

#### Stat tiles

| Tile | What it shows |
| --- | --- |
| **Today** | Time studied today and how many sessions. |
| **This week** | Time since the start of the week, with a ▲/▼ percentage compared with the *same stretch* of last week (so Wednesday is compared with last Wednesday, not with a full week). |
| **This month** | Month to date, compared in the same way with last month. |
| **Streak** | Consecutive days you reached the daily minimum, plus your best streak ever. The streak does not break just because you have not studied *yet* today. Press the small pencil on this tile to change the minimum for this dashboard. |

#### Study time graph

- Bars show the last 7, 14 or 30 days (switch with the buttons at the top right of the card).
- Each bar is **stacked by subject**, using each subject's color, so you can see at a glance what you worked on.
- Each **dashed green mark** is the recorded goal for that date.
- Hover over a bar (or tap it on a phone) to see that day's total and top subjects in the line above the graph. Click or tap to filter the session list to that day.

#### Study breakdown

- Choose **Subject** to see total time per subject or **Activity** to see total time per activity across all subjects.
- Choose **Subject + activity** to see how each subject’s time splits across activities. For example, **Quant · 1h 30m** can show **Watched lectures · 1h** and **Solved questions · 30m** underneath. Each nested percentage is a share of that subject’s displayed time.
- Narrow the card to a specific **Subject**, **Activity**, or both. The filtered total counts each matching session once. Untagged sessions still count toward subject totals. **Subject + activity** does not show a separate row for them; the **Activity** view and the **No activity** filter still help you find untagged time.
- Switch between **Today**, **Yesterday**, **Week**, **Month** and **All**. Daily views show session counts, and longer ranges show days studied. Existing session notes are unchanged.
- Click a subject row to filter the separate session list; click again to clear. The gear opens subject management.

#### Activity heatmap

- One square per day for the last 26 weeks, like a contribution calendar.
- Dark red through dark green shows daily goal progress: under 25%, 25% to under 50%, 50% to under 75%, 75% to under 100%, and 100% or more. No study time is neutral. Study time without a recorded or enabled goal is striped and has no percentage.
- Today has an outline. Hover for the date and time studied, click to filter the session list to that day.

#### Sessions

- Every session, newest first, **grouped by day** with each day's total.
- Each session shows its number, start and end time, duration, subject, and note. A green **running** badge marks the active one, and an **edited** badge marks sessions you changed by hand.
- The pencil edits a session, the bin deletes it.
- By default the 10 most recent are shown. **Show all** reveals the rest.

---

## Installation

The plugin works on Obsidian 1.4.0 or newer, on desktop and mobile.

### Recommended: install with BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) installs plugins straight from GitHub and **keeps them updated automatically**, so you always get the latest Study Log.

1. In Obsidian open **Settings → Community plugins**, turn off Restricted mode if asked, choose **Browse**, search for **BRAT** (*Obsidian42 - BRAT*), then **Install** and **Enable** it.
2. Open the command palette (Ctrl/Cmd + P) and run **BRAT: Plugins: Add a beta plugin for testing**.
3. Paste this repository address and press **Add Plugin**:

   ```
   https://github.com/tanishdt/study-log
   ```

4. Go to **Settings → Community plugins** and switch **Study Log** on.
5. To get updates: BRAT checks on start-up. You can also run **BRAT: Check for updates to all beta plugins and UPDATE**.

### Manual install

1. Download `main.js`, `manifest.json` and `styles.css` from the latest [release](../../releases).
2. In your vault create the folder `.obsidian/plugins/study-dashboard/` and put the three files in it.
3. Reload Obsidian, then enable **Study Log** under **Settings → Community plugins**.

### Community store

Once the plugin is approved, you can also search for *Study Log* under **Settings → Community plugins → Browse**.

### Your first session

1. Create a new note, for example `CFA Dashboard`.
2. Open the command palette and run **Study Log: Create study log**.
3. Type a name and press **Create**. The dashboard appears in the note.
4. Pick or type a subject, optionally add a note, and press the green **play** button. Press the red button when you are done.

---

## Privacy

Everything stays in your vault. The plugin makes no network requests, collects no analytics and has no accounts.

---

## Roadmap

Planned next:

- A **Productivity dashboard** for the whole day: wake and sleep time, hours awake, screen time, productive time, and a good-day / bad-day verdict.
- A **Work dashboard** with its own fields.

Ideas and bug reports are welcome as GitHub issues.

---

## Development and releasing

```
npm install
npm test        # logic tests: stats, streaks, comparisons, edit history, layout helpers
npm run build   # type-check and produce main.js
npm run dev     # rebuild on change
```

To release a new version:

1. Update `version` in `manifest.json` and `package.json`, and add the version (with the minimum Obsidian version) to `versions.json`.
2. Tag the commit with **exactly** the version number, with no `v` (for example `1.0.1`) and push the tag. The included GitHub Action builds the plugin and attaches `main.js`, `manifest.json` and `styles.css` to a release. If you create the release by hand, attach those three files yourself.
3. First time only: submit a pull request that adds the plugin to `community-plugins.json` in `obsidianmd/obsidian-releases`. After approval, every release shows up as an update for users.

The tag, the `version` in `manifest.json` and the release must all match, otherwise BRAT and the store will complain.

---

MIT licensed. Made by Tanish Vijay.

---

MIT licensed. Made by [Tanish Vijay](https://www.tanish.digital/).

### Log what you studied

The optional **Activity** dropdown sits directly below **Subject** in the timer. Type an activity such as “Watched lectures” or “Solved questions” and choose **Add**, then start the timer. Your activities are reused across subjects on that dashboard. The last activity used stays selected for the next session, even after reopening the note or Obsidian. Switch activities in the dropdown or choose **No activity** to clear it. You can also add or remove the choices under **Settings → Study Log → Activities** for the dashboard. Removing a choice does not edit old sessions.

Activity is shown with the saved session and can be changed in **Edit session**. It is available in the Data view and CSV export. Old sessions remain unchanged and show no activity unless you add one.

## Reuse and attribution

This plugin was created by [Tanish Vijay](https://tanish.digital/). Under the [MIT License](LICENSE), you must retain the original copyright and license notices in all copies or substantial portions of the software. If you publish a fork or build on this plugin, a credit in your README such as “Based on work by Tanish Vijay” is appreciated.
