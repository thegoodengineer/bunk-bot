# Bunk Bot

A WhatsApp bot that posts a **Bunk today?** Yes/No poll in your group every Wednesday, Thursday and Friday at 7:00 AM IST — plus a handful of useful group commands and optional Claude AI replies.

It runs on a normal WhatsApp number (use a spare SIM, not your main one) linked like WhatsApp Web.

## Setup

```bash
npm install
cp .env.example .env      # add ANTHROPIC_API_KEY if you want AI replies
npm start
```

1. A QR code shows up in the terminal.
2. On the bot's phone: WhatsApp → Settings → Linked devices → Link a device → scan it.
3. Add the bot's number to a group. Type `!help`.

The login is saved in `auth/`, so later runs don't need a new scan. Delete `auth/` to log out.

## What it does

| Command | |
|---|---|
| `!help` | list commands |
| `!ping` | check it's alive |
| `!ai <question>` | ask Claude |
| `!poll Q \| A \| B \| C` | native WhatsApp poll |
| `!bunk on\|off\|status\|now` | the automatic **Bunk today?** poll (see below) |

Don't want it running all week? `npm run bunk` posts the poll and exits — hand the timing to Task Scheduler or cron instead. See [below](#running-it-without-a-247-machine).
| `!tagall [msg]` | mention everyone (admins only) |
| `!groupinfo` | name, member and admin count |
| `!clear` | reset the AI's chat memory |

- **@mention the bot or reply to it** and it answers with AI, keeping the last few messages as context.
- **Welcomes new members** (turn off with `WELCOME=false`).
- 3-second per-user cooldown against spam.

## The "Bunk today?" poll

The bot posts a **Bunk today?** Yes/No poll automatically on **Wednesday, Thursday and Friday at 7:00 AM IST**.

It's off everywhere until you switch it on per group. In the group, as an admin:

```
!bunk on       # post the poll in this group from now on
!bunk status   # is it on here, and when's the next one
!bunk now      # post one immediately (handy for testing)
!bunk off      # stop posting here
```

`status` works for everyone; `on`, `off` and `now` are admins only.

Signed-up groups are stored in `groups.json` next to `bot.js` — created on the first `!bunk on`, and gitignored since it's just local state. It's a plain list of group IDs, safe to hand-edit while the bot is stopped:

```json
[
  "120363000000000000@g.us"
]
```

Change the timing in `.env`:

| | | |
|---|---|---|
| `BUNK_CRON` | `0 7 * * 3,4,5` | standard cron; `3,4,5` is Wed/Thu/Fri |
| `BUNK_TZ` | `Asia/Kolkata` | any IANA timezone |
| `BUNK_QUESTION` | `Bunk today?` | the poll question |

A couple of things worth knowing:

- The schedule only runs while the bot is running — it's a cron inside the process, not an OS-level job. If the laptop is asleep at 7 AM, that day's poll is missed rather than posted late. To avoid leaving it running all week, see *Running it without a 24/7 machine* below.
- The timer starts when the bot connects, and survives dropped connections without double-posting.

## Adding a command

Add an entry to the `commands` object in `bot.js`:

```js
dice: { desc: 'roll a dice', run: async ({ reply }) => reply(`🎲 ${1 + Math.floor(Math.random() * 6)}`) },
```

Options: `group: true` (groups only), `admin: true` (admins only). `run` gets `{ sock, msg, chat, sender, name, args, reply }`.

## Running it without a 24/7 machine

There are two ways to run this.

**Long-running** (`npm start`) — the bot stays connected and its own cron fires at 7 AM. All commands work. Needs a machine that's awake at 7 AM on Wed/Thu/Fri: a VPS, a spare phone under Termux, a Pi, or a laptop you leave on. With pm2: `npm i -g pm2 && pm2 start bot.js --name bunk-bot`.

**Post and exit** (`npm run bunk`) — connects, posts the poll to every registered group, exits. Takes a few seconds. Nothing idles in between, so let your OS do the scheduling and the laptop can stay asleep the rest of the week.

```bash
npm run bunk      # or: node bot.js --once
```

Link the bot once with `npm start` and run `!bunk on` in your group first — `--once` can't scan a QR or take commands. It exits non-zero if it isn't linked, has no groups registered, or can't connect within 90s (`BUNK_ONCE_TIMEOUT` to change that), so a failed run is visible in Task Scheduler's history rather than silent.

### Windows Task Scheduler

Run this once in PowerShell, from any directory. `-WakeToRun` wakes the laptop from sleep, so it only needs to be asleep — not switched on:

```powershell
$dir = "C:\path\to\bunk-bot"
$action = New-ScheduledTaskAction -Execute "C:\Program Files\nodejs\node.exe" -Argument "bot.js --once" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Wednesday,Thursday,Friday -At 7:00am
$settings = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName "BunkBot" -Action $action -Trigger $trigger -Settings $settings -Description "Posts the Bunk today? poll"
```

Test it without waiting for Wednesday:

```powershell
Start-ScheduledTask -TaskName "BunkBot"
```

Remove it with `Unregister-ScheduledTask -TaskName "BunkBot"`.

Caveats: the laptop must be **asleep, not shut down** — nothing can wake a powered-off machine. Wake timers also need to be allowed in *Power Options → Sleep → Allow wake timers*, and some laptops disable them on battery. Add `-StartWhenAvailable` if you'd rather a missed poll go out late than not at all.

### Linux / macOS cron

```
0 7 * * 3,4,5 cd /path/to/bunk-bot && /usr/bin/node bot.js --once >> bunk.log 2>&1
```

## Heads-up

This uses [Baileys](https://github.com/WhiskeySockets/Baileys), an unofficial WhatsApp Web library. It's the usual way to get a bot into normal groups, but it breaks WhatsApp's terms of service, so the number can get banned. Keep it to groups that want it and don't mass-message.
