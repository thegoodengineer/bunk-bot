// WhatsApp group bot (Baileys v7). Run: npm start, then scan the QR with the bot's phone.
import 'dotenv/config';
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  isJidGroup,
  jidNormalizedUser,
  Browsers,
} from 'baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import Anthropic from '@anthropic-ai/sdk';

const PREFIX = process.env.PREFIX || '!';
const BOT_NAME = process.env.BOT_NAME || 'GroupBot';
const ALLOW_DMS = process.env.ALLOW_DMS === 'true';
const WELCOME = process.env.WELCOME !== 'false';
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });
const ai = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;

// Short per-chat memory so the AI can follow a conversation.
const history = new Map(); // chatId -> [{role, content}]
const remember = (chat, role, content) => {
  const h = history.get(chat) || [];
  h.push({ role, content });
  while (h.length > 12) h.shift();
  history.set(chat, h);
};

// Simple per-user cooldown so nobody can spam the bot.
const lastUse = new Map();
const onCooldown = (user, ms = 3000) => {
  const now = Date.now();
  if (now - (lastUse.get(user) || 0) < ms) return true;
  lastUse.set(user, now);
  return false;
};

// ---------- helpers ----------
const textOf = (m) =>
  m.message?.conversation ||
  m.message?.extendedTextMessage?.text ||
  m.message?.imageMessage?.caption ||
  m.message?.videoMessage?.caption ||
  '';

const contextOf = (m) =>
  m.message?.extendedTextMessage?.contextInfo ||
  m.message?.imageMessage?.contextInfo ||
  m.message?.videoMessage?.contextInfo;

const idOf = (p) => (typeof p === 'string' ? p : p?.id);

async function isAdmin(sock, group, user) {
  const meta = await sock.groupMetadata(group);
  const u = jidNormalizedUser(user);
  const p = meta.participants.find(
    (x) => jidNormalizedUser(x.id) === u || (x.phoneNumber && jidNormalizedUser(x.phoneNumber) === u) || (x.lid && jidNormalizedUser(x.lid) === u),
  );
  return !!p?.admin;
}

async function askClaude(chat, sender, question) {
  if (!ai) return 'AI is off. Add ANTHROPIC_API_KEY to .env to turn it on.';
  remember(chat, 'user', `${sender}: ${question}`);
  const res = await ai.messages.create({
    model: MODEL,
    max_tokens: 600,
    system: `You are ${BOT_NAME}, a helpful bot in a WhatsApp group chat. Keep replies short and casual (a few sentences), use plain text with WhatsApp formatting (*bold*, _italic_) only when useful. Messages are prefixed with the sender's name.`,
    messages: history.get(chat),
  });
  const reply = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  remember(chat, 'assistant', reply);
  return reply || '🤔';
}

// ---------- commands ----------
const commands = {
  help: {
    desc: 'show this list',
    run: async ({ reply }) =>
      reply(
        `*${BOT_NAME} commands*\n` +
          Object.entries(commands).map(([n, c]) => `${PREFIX}${n} — ${c.desc}`).join('\n') +
          `\n\nYou can also @mention me or reply to my message to chat.`,
      ),
  },
  ping: { desc: 'check the bot is alive', run: async ({ reply }) => reply('pong 🏓') },
  ai: {
    desc: 'ask the AI anything  (e.g. !ai explain TCP in 2 lines)',
    run: async ({ args, reply, chat, name }) => {
      if (!args) return reply(`Usage: ${PREFIX}ai <question>`);
      reply(await askClaude(chat, name, args));
    },
  },
  tagall: {
    desc: 'mention everyone (admins only)',
    group: true,
    admin: true,
    run: async ({ sock, chat, args, msg }) => {
      const meta = await sock.groupMetadata(chat);
      const ids = meta.participants.map((p) => p.id);
      const lines = ids.map((id) => `@${id.split('@')[0]}`).join(' ');
      await sock.sendMessage(chat, { text: `📢 ${args || 'Attention everyone!'}\n\n${lines}`, mentions: ids }, { quoted: msg });
    },
  },
  poll: {
    desc: 'make a poll  (e.g. !poll Lunch? | Pizza | Biryani | Dosa)',
    group: true,
    run: async ({ sock, chat, args, reply }) => {
      const [name, ...values] = args.split('|').map((s) => s.trim()).filter(Boolean);
      if (!name || values.length < 2) return reply(`Usage: ${PREFIX}poll Question | Option 1 | Option 2 ...`);
      await sock.sendMessage(chat, { poll: { name, values: values.slice(0, 12), selectableCount: 1 } });
    },
  },
  groupinfo: {
    desc: 'group name, size and admins',
    group: true,
    run: async ({ sock, chat, reply }) => {
      const m = await sock.groupMetadata(chat);
      const admins = m.participants.filter((p) => p.admin).length;
      reply(`*${m.subject}*\n👥 ${m.participants.length} members · 🛡️ ${admins} admins\n${m.desc ? `\n${m.desc}` : ''}`);
    },
  },
  clear: {
    desc: "reset the AI's memory of this chat",
    run: async ({ chat, reply }) => {
      history.delete(chat);
      reply('🧹 Memory cleared.');
    },
  },
};

// ---------- main ----------
async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: Browsers.ubuntu(BOT_NAME),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nScan this QR in WhatsApp → Settings → Linked devices → Link a device:\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') console.log(`✅ ${BOT_NAME} is online as ${sock.user?.id}`);
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.log('❌ Logged out. Delete the "auth" folder and run again to re-link.');
        process.exit(1);
      }
      console.log(`Connection closed (${code}), reconnecting...`);
      setTimeout(start, 2000);
    }
  });

  // Welcome new members
  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (!WELCOME || action !== 'add') return;
    const ids = participants.map(idOf).filter(Boolean);
    const tags = ids.map((j) => `@${j.split('@')[0]}`).join(' ');
    await sock.sendMessage(id, { text: `👋 Welcome ${tags}! Type ${PREFIX}help to see what I can do.`, mentions: ids });
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        await handle(sock, msg);
      } catch (err) {
        console.error('Error handling message:', err);
      }
    }
  });
}

async function handle(sock, msg) {
  if (!msg.message || msg.key.fromMe) return;
  const chat = msg.key.remoteJid;
  const inGroup = isJidGroup(chat);
  if (!inGroup && !ALLOW_DMS) return;

  const text = textOf(msg).trim();
  if (!text) return;

  const sender = msg.key.participant || chat;
  const name = msg.pushName || sender.split('@')[0];
  const reply = (t) => sock.sendMessage(chat, { text: t }, { quoted: msg });

  // Commands
  if (text.startsWith(PREFIX)) {
    const [cmdName, ...rest] = text.slice(PREFIX.length).split(/\s+/);
    const cmd = commands[cmdName?.toLowerCase()];
    if (!cmd) return;
    if (onCooldown(sender)) return;
    if (cmd.group && !inGroup) return reply('That command only works in groups.');
    if (cmd.admin && !(await isAdmin(sock, chat, sender))) return reply('Only group admins can use that.');
    await sock.sendPresenceUpdate('composing', chat);
    return cmd.run({ sock, msg, chat, sender, name, args: rest.join(' ').trim(), reply });
  }

  // @mention or reply-to-bot → AI chat
  const ctx = contextOf(msg);
  const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map(jidNormalizedUser);
  const mentioned = (ctx?.mentionedJid || []).some((j) => me.includes(jidNormalizedUser(j)));
  const repliedToMe = ctx?.participant && me.includes(jidNormalizedUser(ctx.participant));
  if (mentioned || repliedToMe || !inGroup) {
    if (onCooldown(sender)) return;
    await sock.sendPresenceUpdate('composing', chat);
    const clean = text.replace(/@\d+/g, '').trim() || 'hi';
    await reply(await askClaude(chat, name, clean));
  }
}

start();
