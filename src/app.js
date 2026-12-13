import { Engine, newState } from './engine.js';
import { handleMessage, tokenize } from './commands.js';
import { tick } from './reminders.js';
import { mention, toHtml } from './telegram.js';

/**
 * Glue between the engine, storage and Telegram.
 * Every action runs one at a time: load state -> change it -> save -> send messages.
 *
 * Telegram-only state kept here:
 *   state.links   { memberId: telegramUserId }   set by "/iam <name>"
 *   state.groupId the group chat id              set by "/setgroup" (admin, inside the group)
 */
export function createApp({ cfg, store, bot, clock = () => Date.now(), log = console }) {
  let chain = Promise.resolve();
  const serial = (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };

  function run(fn, replyChat = null) {
    return serial(async () => {
      const state = (await store.load()) ?? newState();
      state.links ??= {};
      const e = new Engine(cfg, state, clock());
      fn(e);
      await store.save(state);
      await deliver(e, state, replyChat);
      return e.out;
    });
  }

  async function deliver(e, state, replyChat) {
    const group = state.groupId ?? null;
    // Merge everything for the same destination into one message.
    const byTarget = new Map();
    const add = (target, text) => byTarget.set(target, byTarget.has(target) ? `${byTarget.get(target)}\n\n${text}` : text);
    for (const { to, text } of e.out) {
      if (to === 'reply') add(replyChat ? `chat:${replyChat}` : 'group', text);
      else if (to === 'group') {
        if (group) add(`chat:${group}`, text);
        else for (const m of cfg.members) add(`member:${m.id}`, text); // no group yet: DM everyone
      } else add(`member:${to}`, text);
    }
    // A reply in the group already shows the info; don't also post it twice there.
    for (const [target, text] of byTarget) {
      try {
        if (target.startsWith('chat:')) {
          await bot.sendHtml(Number(target.slice(5)), toHtml(text), target === `chat:${group}` ? 'group' : 'chat');
          continue;
        }
        const id = target.slice(7);
        const member = cfg.members.find((m) => m.id === id);
        const userId = state.links[id];
        try {
          if (!userId) throw Object.assign(new Error('not linked'), { code: 'NOLINK' });
          await bot.sendHtml(userId, toHtml(text), member.name);
        } catch (err) {
          // Can't DM (not linked yet, or never pressed Start in a private chat): post in the group with a mention.
          if (!group) { log.warn(`Can't reach ${member.name} (${err.message}) and no group is set.`); continue; }
          await bot.sendHtml(group, `${mention(userId, member.name)} 👇\n${toHtml(text)}`, 'group');
        }
      } catch (err) {
        log.error(`Failed to send to ${target}: ${err.message}`);
      }
    }
  }

  /** One incoming Telegram message. */
  function inbound({ userId, chatId, isPrivate, text }) {
    return run((e) => {
      const links = e.s.links;
      const memberId = Object.keys(links).find((k) => links[k] === userId) ?? null;
      const [cmd, ...args] = tokenize(text);
      const names = cfg.members.map((m) => m.name).join(', ');

      if (cmd === 'iam') {
        const target = cfg.members.find((m) => m.id === args[0] || m.name.toLowerCase() === args[0]);
        if (!target) return e.reply(`Who are you? Send /iam followed by your name, one of: ${names}`);
        if (memberId === target.id) return e.reply(`You're already linked as ${target.name} 👍`);
        if (memberId) return e.reply(`This Telegram account is already linked as ${e.name(memberId)}. Ask the admin to /unlink you first.`);
        if (links[target.id]) return e.reply(`${target.name} is already linked to another Telegram account. Ask the admin to /unlink ${target.id}.`);
        links[target.id] = userId;
        e.reply(`✅ Hi ${target.name}! You're linked.` +
          (isPrivate ? ' I\'ll send your personal reminders here.' : ' Also open a private chat with me and press *Start*, so I can DM your reminders.') +
          '\nSend /status to see this week.');
        return;
      }

      if (!memberId) {
        // Only nag strangers in private chats; in the group stay quiet unless they're clearly talking to the bot.
        if (isPrivate || text.trim().startsWith('/')) e.reply(`👋 Hi! First tell me who you are: /iam <name>\nNames: ${names}`);
        return;
      }
      const me = e.member(memberId);

      if (cmd === 'setgroup') {
        if (!me.admin) return e.reply('Only the admin can set the group.');
        if (isPrivate) return e.reply('Send /setgroup *inside the group chat* where I should post.');
        e.s.groupId = chatId;
        e.reply('✅ This group is set. I\'ll post the weekly chart, covers and the Sunday report here.');
        return;
      }

      if (cmd === 'unlink') {
        if (!me.admin) return e.reply('Only the admin can unlink people.');
        const target = cfg.members.find((m) => m.id === args[0] || m.name.toLowerCase() === args[0]);
        if (!target || !links[target.id]) return e.reply('Send /unlink <name> for someone who is linked.');
        delete links[target.id];
        e.reply(`🔓 ${target.name} is unlinked. They can /iam again from their own account.`);
        return;
      }

      handleMessage(e, memberId, text, { quiet: !isPrivate });
    }, chatId);
  }

  return {
    inbound,
    tick() {
      return run((e) => {
        // Nobody reachable yet (no /iam, no group): don't mark reminders as sent.
        if (!e.s.groupId && !Object.keys(e.s.links).length) return;
        tick(e);
      });
    },
  };
}
