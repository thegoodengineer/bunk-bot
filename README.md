# WhatsApp Group Bot

A bot you can add to any WhatsApp group. It runs on a normal WhatsApp number (use a spare SIM, not your main one) linked like WhatsApp Web.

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
| `!tagall [msg]` | mention everyone (admins only) |
| `!groupinfo` | name, member and admin count |
| `!clear` | reset the AI's chat memory |

- **@mention the bot or reply to it** and it answers with AI, keeping the last few messages as context.
- **Welcomes new members** (turn off with `WELCOME=false`).
- 3-second per-user cooldown against spam.

## Adding a command

Add an entry to the `commands` object in `bot.js`:

```js
dice: { desc: 'roll a dice', run: async ({ reply }) => reply(`🎲 ${1 + Math.floor(Math.random() * 6)}`) },
```

Options: `group: true` (groups only), `admin: true` (admins only). `run` gets `{ sock, msg, chat, sender, name, args, reply }`.

## Keeping it running 24/7

Your laptop has to stay on, or you can run it on a small VPS / Railway / Render with a persistent disk for `auth/`. With pm2: `npm i -g pm2 && pm2 start bot.js --name wa-bot`.

## Heads-up

This uses [Baileys](https://github.com/WhiskeySockets/Baileys), an unofficial WhatsApp Web library. It's the usual way to get a bot into normal groups, but it breaks WhatsApp's terms of service, so the number can get banned. Keep it to groups that want it and don't mass-message.
