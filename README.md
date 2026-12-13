# 🧹 Roommate Duty Bot (WhatsApp)

A WhatsApp bot for 4 roommates. It rotates chores every week, gives DMart duty to a pair each month,
handles absences with fair **turn-swaps**, and DMs everyone reminders.

It uses the **official WhatsApp Cloud API with Meta's free test number** (no extra SIM, no ban risk),
runs on **Render's free plan**, and stores its data in a **free Neon Postgres** database. Total cost: ₹0.

---

## How the duties work

| Role | Duties |
|---|---|
| A | 🍳 Kitchen (daily) |
| B | 🛋️ Hall (daily) + 🥦 Veg |
| C | 🚿 Bathroom + 🥦 Veg |
| D | 🗑️ Dustbin (whole week) + 🧽 Sunday deep clean (kitchen + hall mop) |

Everyone moves to the next role each Monday. Over 4 weeks **each person does exactly 7 duties**:
every duty once, plus Veg twice. Nobody ever gets Kitchen + Sunday mop together.
**DMart:** one pair per month, and all 6 pairs get a turn every 6 months.

**Can't do it or away?** The bot picks a cover. It prefers someone without a heavy combo, then the
lowest load, then whoever owes the most. On the **cover's next turn of that same duty, you do it instead**,
so the tally goes back to equal. If the cover also can't, it passes on and the swap follows.
If a cover doesn't actually do the job, the swap is cancelled.

### Reminders (India time)
| When | What |
|---|---|
| Mon 09:00 | Weekly chart + your duties, plus a summary of last week (misses) |
| Every day 20:00 | Kitchen & Hall people: "today's duty" |
| Thu 19:00 | Nudge for anything not marked done |
| Sat 19:00 | Heads-up for the Sunday mop person |
| Sun 20:00 | Last call; anything not done counts as **missed** |
| Sun 21:30 | 📋 **Weekly report** to everyone: done / pending / covered, turn-swaps owed, next week's chart |
| 1st, 10:00 | DMart pair for the month |
| 20th + 3 days before month end | DMart reminder if not done |

Change times in [config.json](config.json).

### Commands (send to the bot on WhatsApp)
| Command | Does |
|---|---|
| `status` | This week's chart + your duties |
| `next` | Next week's chart |
| `done` / `done kitchen` | Mark all / one duty done |
| `cant bathroom` | Bot finds a cover; you do their next bathroom turn |
| `cant bathroom harsh` | Ask Harsh specifically |
| `away 20-12 to 27-12` | Also `away today`, `away 25dec`, `away next week`, `away 3 days` |
| `back` | Cancel upcoming away dates |
| `tally` | Done / missed / covered counts + pending swaps |
| `report` | This week's report right now (same as the Sunday one) |
| `help` | All commands |
| **Admin:** `pause 28-12`, `unpause 28-12` | Holiday week: no duties, and the rotation doesn't move |
| **Admin:** `void 3` | Cancel turn-swap #3 |
| **Admin:** `done for harsh`, `away harsh 20-12` | Act for someone else |

---

## Try it on your PC first (no WhatsApp needed)

```powershell
npm install
npm test
npm run sim -- --fresh
```

In the simulator, type `harsh: cant kitchen`, `me: status`, `yash: away 20-12 to 22-12`, and
`/time 2026-12-17 19:05` to jump the clock and see reminders.

---

## Going live: one-time setup (about 45 minutes)

### 1. Put the code on GitHub
Create a **private** repo and push this folder. `.env` and the data folder are already git-ignored.

### 2. Free database (Neon)
1. Sign up at **neon.tech** (free, no card needed). Create a project, region *Singapore*.
2. Copy the **connection string** (`postgresql://...`). This is `DATABASE_URL`.

### 3. WhatsApp (Meta)
1. Go to **developers.facebook.com**, then *My Apps → Create app → Other → Business*. Name it, for example "Room Duty Bot".
2. Add the **WhatsApp** product. Meta creates a business account and a **free test number** for you.
3. On *WhatsApp → API Setup*:
   - Copy the **Phone number ID**. This is `PHONE_NUMBER_ID`.
   - Under **To**, *Manage phone number list*, add all 4 roommates' numbers (the limit is 5). Each person gets a code on WhatsApp to confirm.
4. **Permanent token** (the one on that page expires in 24h):
   *business.facebook.com → Settings → Users → System users → Add* (Admin) →
   *Add assets*: your app (full control) + the WhatsApp account →
   *Generate token*: pick your app, expiry **Never**, permissions `whatsapp_business_messaging` and `whatsapp_business_management`.
   This is `WHATSAPP_TOKEN`.
5. **App secret:** *App settings → Basic → App secret*. This is `APP_SECRET`.
6. **Message template:** in *WhatsApp Manager → Message templates → Create*:
   - Category **Utility**, name **`duty_update`**, language **English**
   - Body: `Hi {{1}}, roommate duty update: {{2}}`
   - Sample values: `Harsh` and `Your duty this week is Kitchen. Reply done when finished.`
   - Submit. Approval usually takes minutes.

   The bot uses this template only when someone hasn't messaged it in the last 24 hours (that's WhatsApp's rule).
   Replying to the bot (even just `status`) opens a 24h window where it sends normal, nicely formatted messages.

### 4. Deploy on Render (free)
1. Go to **render.com**, sign up with GitHub, then *New → Blueprint*, and pick your repo (it reads `render.yaml`).
2. Fill in the environment variables:
   - `MEMBERS`: `Me:91XXXXXXXXXX,Harsh:91XXXXXXXXXX,Harshal:91XXXXXXXXXX,Yash:91XXXXXXXXXX`
     (country code, no `+`, in this order. The order decides week 1, per the agreed chart.)
     Replace `Me` with your real name.
   - `ADMIN`: your name (the same spelling as in MEMBERS)
   - `WHATSAPP_TOKEN`, `PHONE_NUMBER_ID`, `APP_SECRET`, `DATABASE_URL` from the steps above.
   - `VERIFY_TOKEN` and `TICK_KEY` are auto-generated. Copy them from the Render dashboard.
   - Optional: `START_MONDAY=2026-12-21` if you go live later than 14 Dec. It must be a Monday.
3. Deploy. Opening `https://<your-app>.onrender.com/` should show *"Roommate duty bot is running ✅"*.

### 5. Connect the webhook (so the bot can read replies)
Meta app → *WhatsApp → Configuration → Webhook → Edit*:
- Callback URL: `https://<your-app>.onrender.com/webhook`
- Verify token: the `VERIFY_TOKEN` value from Render
- Then, under *Webhook fields*, **subscribe to `messages`**.

### 6. Reminders + keep-awake (cron-job.org)
Render's free plan sleeps after 15 minutes idle, and reminders need a clock. So:
1. Sign up at **cron-job.org** (free).
2. Create a job with URL `https://<your-app>.onrender.com/tick?key=<TICK_KEY>`, **every 10 minutes**.

Each call sends whatever is due (never twice) and keeps the bot awake.
One always-on free Render service uses about 744 of the 750 free hours a month, so it stays within the limit.

### 7. Test
Each roommate sends `hi` to the test number, and the bot replies with the commands.

---

## Files
| File | What |
|---|---|
| [src/engine.js](src/engine.js) | Rotation, covers, turn-swaps, absences, pause, closing weeks |
| [src/commands.js](src/commands.js) | Understands WhatsApp messages |
| [src/reminders.js](src/reminders.js) | What gets sent when |
| [src/format.js](src/format.js) | Chart / tally / help text |
| [src/whatsapp.js](src/whatsapp.js) | Sending via WhatsApp Cloud API (text or template) |
| [src/server.js](src/server.js) | Web server: `/webhook`, `/tick` |
| [config.json](config.json) | Roles, times, DMart pairs |
| [scripts/sim.js](scripts/sim.js) | Local simulator |

## Notes and limits
- **No group chat.** The official API messages people individually, so each roommate gets their own DMs.
- **Test number:** it's meant for testing. It shows as a test number, allows up to 5 recipients, and Meta may change its rules someday.
  If that happens, register a real number (for example a landline) in the same app and change `PHONE_NUMBER_ID`. Nothing else changes.
- Adding or removing a roommate means updating `MEMBERS` and the `roles` / `dmartPairs` in config.json to match the new count.
