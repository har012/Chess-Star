# Chess Star

IIT Roorkee’s 2026–27 Winter Chess Championship runs from 1 December through the final on 10 January. Players verify their email, explicitly enter the draw, confirm appointments and play on a shared board with server-side clocks. Tournament times use India Standard Time.

## Preparing for registration

1. Set the secret `RESEND_API_KEY` and the verified sender `MAIL_FROM` in the site's runtime environment. The sender must belong to a domain authorized in your Resend account. Replies go to `gensec.sports.sre@iitr.ac.in`. If you host the site at a different address, set `SITE_ORIGIN` to its HTTPS origin so match links open there.
2. Sign in with the sports secretary mailbox. From **Account → Organizer desk**, add any individual guests. The three exact student domains are `amsc.iitr.ac.in`, `pe.iitr.ac.in` and `pt.iitr.ac.in`. Each guest must also verify their own mailbox.
3. Verify receipt of a sign-in code in an actual college inbox before announcing the event. A private browser window should reach the public schedule and prompt for verification when opening standings or a match.

## Tournament operation

Both players receive individual replay emails with PGN attachments, including any playoff tiebreak. The server checks the provider’s delivery status for each copy. After both receiving mail servers accept their copies, Chess Star removes the moves and delivery records from the active database. A failed delivery retains the moves and appears in the organizer desk for retry. Results and standings remain available. Players can open their emailed attachment in the match room. Provider-managed recovery copies follow the database backup retention policy.

The hosted scheduler can request `/api/chess/state` without a signed-in user. This endpoint processes server-determined work once per minute at most and returns a processing timestamp and pending email count. It accepts no player, result or recipient inputs. Reminder send times are booked with Resend, so the one-hour reminder can arrive while every student is offline. Confirming a new appointment cancels the earlier scheduled reminders and books replacements.

Registration opens on 1 December at 9 am IST. The first Swiss draw is at 7 pm that day. A new entry joins the next unpublished qualifying round with zero points for missed rounds. Entries from the fifth draw onward enter the consolation pool. New entries close on 10 January at 8 pm IST.

The server publishes each round once, saves pairings in D1, queues emails for both players, and queues reminders one hour before play. A Worker cron is configured every minute. The public state response at `/api/chess/state` includes `lastScheduledRun` when the native cron has executed. A separate scheduler can POST to `/api/chess/jobs` with a bearer token matching the optional `JOB_TOKEN` secret. The organizer can also process due work from the desk. When deploying to a host that does not register Worker crons, configure an unattended scheduler for pairings and reminders.

Every board verifies its participants, turn and version on the server. Both sides check in within ten minutes of the appointment, and the clock continues through disconnects. The tournament rules on the site cover score ties, the holiday break, walkovers, playoff replays and reports. The organizer can review a reported game and record a ruling before the next draw.

## Local development

Use Node 22.13 or later. The integration tests use Node’s SQLite module. From this directory run:

```sh
npm ci --include=optional
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_championship.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_scheduled_reminders.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_replay_delivery.sql
npm start
```

Apply the migrations in order to a new local database. The development server uses that separate local database. Put local provider settings in the ignored `.dev.vars` file if you want real email delivery on your machine.

```sh
npm test
npx tsc --noEmit
```

The tests exercise one-time codes with a simulated email provider, session eligibility, the allowlist, scheduling and reminders, Swiss pairings, consolation entry, reconnecting to a game, playoff progression and adjudication. No test credential grants access to the hosted site.

The tournament banner is a generated studio image of an ivory Staunton knight on a graphite board with lavender rim light. Chess piece credits and the redistribution license are bundled in `public/pieces`.
