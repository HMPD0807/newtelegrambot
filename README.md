# 🧹 Roommate Duty Bot (Telegram)

A Telegram bot for 4 roommates. It rotates chores every week, gives DMart duty to a pair each month,
handles absences with fair **turn-swaps**, posts the chart and a weekly report **in your group**,
and DMs each person their own reminders.

It runs free: **Telegram bot** (no phone verification needed) + **Render free plan** + **Neon free Postgres**.

---

## How the duties work

**Daily (different person every day):**
- 🍳 Kitchen: Harsh → Me → Yash → Harshal → repeat
- 🛋️ Hall: same order shifted by two (Yash → Harshal → Harsh → Me), so nobody gets both on one day

**Weekly (rotates every Monday):**

| Week | 🗑️ Dustbin | 🚿 Bathroom + 🥦 Veg | 🧹 Hall mop (Sun) | 🥦 Veg + 🧽 Kitchen mop (Sun) |
|---|---|---|---|---|
| 1 (14 Dec) | Me | Harsh | Harshal | Yash |
| 2 (21 Dec) | Yash | Me | Harsh | Harshal |
| 3 (28 Dec) | Harshal | Yash | Me | Harsh |
| 4 (4 Jan) | Harsh | Harshal | Yash | Me |

Over every 4 weeks each person does exactly: 7 kitchen days, 7 hall days, dustbin, bathroom,
kitchen mop and hall mop once each, and veg twice. That's equal.
**DMart:** January Yash + Harsh, then the pairs rotate (all 6 pairs every 6 months).

**Can't do it or away?** The bot picks a cover (never someone with the other daily duty that day if avoidable).
On the **cover's next turn of that same duty, you do it instead**, so the tally goes back to equal.
For daily duties that is usually within the same week.

### What goes where
| When (India time) | 👥 Group | 💬 Private DM |
|---|---|---|
| Mon 09:00 | Full chart for the week + last week's misses | Your own duties |
| Every day 08:00 / 21:00 | | Today's Kitchen & Hall people: reminder, then a nudge if not /done |
| Thu 19:00 | | Anything you haven't marked done |
| Sat 19:00 | | Kitchen-mop & hall-mop people: heads-up |
| Sun 20:00 | | Last call; not done = **missed** |
| Sun 21:30 | 📋 **Weekly report**: done / pending / covered / swaps owed / next week | |
| 1st of month | DMart pair | The pair gets a DM |
| 20th + 3 days before month end | | DMart reminder if not done |
| Any time | Covers and swaps announced | Both people involved get a DM |

If someone hasn't opened a private chat with the bot, their DMs go to the group with an @mention instead.

### Commands
Work in the group or in a private chat with the bot. In the group, use the `/` form.
| Command | Does |
|---|---|
| `/iam harsh` | **First time only:** link your Telegram to your name |
| `/status` | This week's chart + your duties |
| `/next` | Next week's chart |
| `/done` · `/done kitchen` · `/done hall mop` | Mark everything due today / one duty done |
| `/cant kitchen` · `/cant kitchen fri` | Bot finds a cover; you do their next kitchen day |
| `/cant bathroom harsh` | Ask Harsh specifically |
| `/away 20-12 to 27-12` | Also `/away today`, `/away 25dec`, `/away next week`, `/away 3 days` |
| `/back` | Cancel upcoming away dates |
| `/report` | Weekly report right now |
| `/tally` | Done / missed / covered counts + pending swaps |
| **Admin:** `/setgroup` | Send inside the group so the bot posts there |
| **Admin:** `/holiday 24-12 to 31-12` | Nobody home: no duties those days. Kitchen/hall continue where they stopped; a week with 4+ holiday days carries its weekly duties to the next week |
| **Admin:** `/cancelholiday 24-12` · `/holidays` | Cancel one / list planned holidays |
| **Admin:** `/void 3` · `/unlink harsh` | Cancel swap #3 · un-link someone's Telegram |
| **Admin:** `/done for harsh`, `/away harsh 20-12` | Act for someone else |

---

## Setup

### 1. Create the bot (2 minutes, in the Telegram app)
1. Open Telegram, search for **@BotFather**, and send `/newbot`.
2. Pick a name (e.g. *Room Duty Bot*) and a username ending in `bot` (e.g. `ourroom_duty_bot`).
3. BotFather replies with a **token** like `123456:ABC...`. That's `TELEGRAM_BOT_TOKEN`. Keep it secret.
4. Still in BotFather: `/setprivacy` → pick your bot → **Enable**. The bot then only sees `/commands` in the group, not your chats.

### 2. Try it on your PC (optional)
Put the token in `.env` (copy `.env.example`), then:
```powershell
npm install
npm run dev
```
It runs in polling mode, so no server is needed. Message your bot on Telegram to try it.
To test without Telegram: `npm run sim -- --fresh`.

### 3. Database (Neon, free)
Create a project at neon.tech and copy the connection string. That's `DATABASE_URL`.

### 4. Deploy on Render (free)
1. Go to **render.com**, sign in with GitHub, then **New → Blueprint**, and pick this repo (it reads `render.yaml`).
2. Fill in: `MEMBERS` (your 4 names in rotation order), `ADMIN` (your name), `TELEGRAM_BOT_TOKEN`, `DATABASE_URL`.
   `TELEGRAM_SECRET` and `TICK_KEY` are generated for you.
3. Deploy. On startup the bot connects itself to Telegram (webhook). You don't need to configure anything on Telegram's side.

### 5. Reminders + keep-awake (cron-job.org, free)
Render's free plan sleeps after 15 minutes idle. On **cron-job.org**, create a job that calls
`https://<your-app>.onrender.com/tick?key=<TICK_KEY>` **every 10 minutes**.

### 6. Everyone joins (the bot is private to your flat)
1. **Admin first:** open the bot in Telegram, press **Start**, and send `/iam <your name>`. Only the admin can link in a private chat.
2. Add the bot to your flat's group, and send `/setgroup` **in the group**.
3. In BotFather: `/setjoingroups` → your bot → **Disable**, so nobody can add it to other groups.
   (It also leaves any other group by itself.)
4. Each roommate sends `/iam <their name>` **in the group** (linking only works there), then opens the bot privately and presses **Start** so it can DM them.

Strangers who find the bot get "🔒 private bot" and nothing else.

Done. The first chart arrives on Monday at 09:00, or send `/status` any time.

---

## Files
| File | What |
|---|---|
| [src/engine.js](src/engine.js) | Rotation, covers, turn-swaps, absences, pause, closing weeks |
| [src/commands.js](src/commands.js) | Understands messages |
| [src/reminders.js](src/reminders.js) | What gets sent when |
| [src/format.js](src/format.js) | Chart / report / tally / help text |
| [src/app.js](src/app.js) | Telegram linking (/iam, /setgroup) and delivery (group vs DM) |
| [src/telegram.js](src/telegram.js) | Telegram API client |
| [src/server.js](src/server.js) | Web server (webhook + /tick) or polling on your PC |
| [config.json](config.json) | Roles, times, DMart pairs |
| [scripts/sim.js](scripts/sim.js) | Local simulator |
