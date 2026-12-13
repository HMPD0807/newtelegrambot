/**
 * Sends messages through the official WhatsApp Cloud API.
 *
 * WhatsApp rule: the bot may send free text only within 24h of that person's last message.
 * Outside that window it must use an approved template. We use one template with two
 * variables: {{1}} = name, {{2}} = the message (flattened to one line, as templates require).
 */
export function makeSender(env = process.env, log = console) {
  const dry = env.DRY_RUN === '1' || !env.WHATSAPP_TOKEN || !env.PHONE_NUMBER_ID;
  const url = `https://graph.facebook.com/${env.GRAPH_VERSION || 'v21.0'}/${env.PHONE_NUMBER_ID}/messages`;

  async function post(body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${await res.text()}`);
  }

  return {
    dry,
    async send(member, text, { inWindow }) {
      if (dry) {
        log.log(`\n📤 [${inWindow ? 'text' : 'template'}] to ${member.name}:\n${text}\n`);
        return;
      }
      if (inWindow) {
        await post({ messaging_product: 'whatsapp', to: member.phone, type: 'text', text: { body: text, preview_url: false } });
        return;
      }
      await post({
        messaging_product: 'whatsapp',
        to: member.phone,
        type: 'template',
        template: {
          name: env.TEMPLATE_NAME || 'duty_update',
          language: { code: env.TEMPLATE_LANG || 'en' },
          components: [{
            type: 'body',
            parameters: [
              { type: 'text', text: member.name },
              { type: 'text', text: flatten(text) },
            ],
          }],
        },
      });
    },
  };
}

/** Template variables can't contain newlines/tabs or 4+ spaces in a row, and must stay short. */
export function flatten(text) {
  const one = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' | ')
    .replace(/\t/g, ' ')
    .replace(/ {4,}/g, '   ');
  return one.length > 900 ? `${one.slice(0, 880)}… (reply *status* for the rest)` : one;
}
