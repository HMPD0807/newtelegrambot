/**
 * Minimal Telegram Bot API client (no extra packages).
 * Messages are written with *bold* (WhatsApp style) and converted to Telegram HTML here.
 */
export function makeTelegram(token, log = console) {
  const dry = !token || process.env.DRY_RUN === '1';
  const base = `https://api.telegram.org/bot${token}`;

  async function api(method, body = {}) {
    const res = await fetch(`${base}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!json.ok) {
      const err = new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
      err.code = json.error_code ?? res.status;
      throw err;
    }
    return json.result;
  }

  return {
    dry,
    api,
    async leaveChat(chatId) {
      if (dry) { log.log(`🚪 would leave chat ${chatId}`); return; }
      await api('leaveChat', { chat_id: chatId });
    },
    /** `html` must already be safe HTML (use toHtml). Long messages are split. */
    async sendHtml(chatId, html, label = chatId) {
      if (dry) {
        log.log(`\n📤 to ${label}:\n${html.replace(/<[^>]+>/g, '')}\n`);
        return;
      }
      for (const part of split(html, 4000)) {
        await api('sendMessage', {
          chat_id: chatId, text: part, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
        });
      }
    },
  };
}

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** "*bold*" -> <b>bold</b>, everything else escaped. */
export function toHtml(text) {
  return escapeHtml(text).replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
}

export function mention(userId, name) {
  return userId ? `<a href="tg://user?id=${userId}">${escapeHtml(name)}</a>` : `<b>${escapeHtml(name)}</b>`;
}

function split(text, max) {
  if (text.length <= max) return [text];
  const parts = [];
  let cur = '';
  for (const block of text.split('\n\n')) {
    if (cur && (cur + '\n\n' + block).length > max) { parts.push(cur); cur = block; } else cur = cur ? `${cur}\n\n${block}` : block;
  }
  if (cur) parts.push(cur);
  return parts;
}

export const BOT_COMMANDS = [
  ['status', "This week's chart + your duties"],
  ['done', 'Mark your duties done (e.g. /done kitchen)'],
  ['cant', "Can't do a duty: /cant kitchen"],
  ['away', 'Going away: /away 20-12 to 27-12'],
  ['back', 'Cancel upcoming away dates'],
  ['next', "Next week's chart"],
  ['report', 'Weekly report'],
  ['tally', 'Who did what + pending swaps'],
  ['holidays', 'Planned holidays (nobody home)'],
  ['iam', 'Link your Telegram: /iam harsh'],
  ['guide', 'How everything works (read this first)'],
  ['help', 'Short command list'],
].map(([command, description]) => ({ command, description }));
