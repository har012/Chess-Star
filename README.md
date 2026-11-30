# Chess Star

IIT Roorkee’s 2026–27 Winter Chess Championship runs from 1 December through the final on 10 January. Players verify their email, explicitly enter the draw, confirm appointments and play on a shared board with server-side clocks. Tournament times use India Standard Time.

## Preparing for registration

### Owner and organizer access

Open **ChatGPT → Sites** in the ChatGPT account and workspace that owns the site. Find **Chess Star | IIT Roorkee Winter Championship → More actions (…) → Settings**. **Database** lets you browse the current D1 tables and rows. The owner can use these settings even when tournament email is offline. [Open Sites](https://chatgpt.com/sites) · [Owner settings guide](https://learn.chatgpt.com/docs/sites/managing-a-site)

The **Sign in to Chess Star** form on the published site is for players and the sports secretary. Once email works, sign in with `gensec.sports.sre@iitr.ac.in` and open **Account → Organizer desk** to approve guests. The three exact student domains are `amsc.iitr.ac.in`, `pe.iitr.ac.in` and `pt.iitr.ac.in`.

### Sending from the sports secretary mailbox

**Direct Gmail for local testing.** Enable the Gmail API in the organizer’s Google Cloud project. Under **Google Auth Platform → Clients**, create a **Desktop app** and save its downloaded JSON as `%USERPROFILE%\.chess-star\gmail-client.json`. Run `node scripts/connect-gmail.mjs` from this folder. Open the local link it prints, select `gensec.sports.sre@iitr.ac.in`, and approve sending. Chess Star checks the Google account email and saves offline authorization in your private user folder. The running local app reloads the sender settings after authorization. [Google desktop authorization](https://developers.google.com/identity/protocols/oauth2/native-app)

Gmail reminders are sent when due while the local app is running. Each player can use **I received my replay** or **Resend my replay** on their completed match. The moves are removed once both players acknowledge their PGNs. A recipient can request another copy after one minute.

**Existing Resend integration**

| Page | What the organizer or IITR IT needs to do |
| --- | --- |
| Resend → Domains | Have the authorized IITR mail or DNS administrator approve sending as `gensec.sports.sre@iitr.ac.in`. In the authorized Resend team, add or select `iitr.ac.in`. IT publishes the DNS records Resend shows and checks that the domain displays **Verified**. A verified subdomain alone only covers addresses on that subdomain. [Resend Domains](https://resend.com/domains) |
| Resend → API Keys | Create a dedicated key named **Chess Star** in the same team. The current replay implementation retrieves delivery status as well as sending messages, so use **Full access** in a dedicated, IT-approved team. Copy the key once directly into secret storage. [Resend API Keys](https://resend.com/api-keys) |
| ChatGPT Sites → Chess Star → Settings → Environment variables / secrets | The hosted `MAIL_FROM` value is already set to `gensec.sports.sre@iitr.ac.in`. Save the new key as the secret `RESEND_API_KEY`. Deploy the saved site version after changing these settings. You can ask Codex to deploy once the secret is saved. |
| Published Chess Star site → Sign in | Request one code at the secretary address and use it to open the organizer desk. Check one student inbox before inviting the field. |

If IITR does not approve Resend for its domain, ask IT which service may send transactional messages from the exact mailbox, such as Microsoft 365 or Google Workspace. The integration and the way it confirms replay delivery depend on that answer. Keep mailbox passwords, API keys and database URIs out of chat and source control.

On Resend’s onboarding screen, the sample sends **from** `onboarding@resend.dev` **to** your mailbox. Check **Domains** for the status of `iitr.ac.in` before testing the tournament sender. Revoke any API key visible in a screenshot and paste its replacement directly into the site's secret settings.

### Run Chess Star locally with your Atlas database

From the outer **Chess Star** folder in the VS Code PowerShell terminal, run the following for first-time Gmail authorization and startup.

```powershell
.\chess-star\mongo-service\local.ps1 -ConnectGmail
```

Open the fresh link printed in that terminal in a browser on the same PC. After Google confirms authorization, the same command continues to the Atlas connection prompt and starts the site. Gmail authorization is saved on this PC and reused on normal launches.

For normal launches, open the project folder containing this README in your terminal (use `cd .\chess-star` from the outer folder) and run

```powershell
npm run dev
```

The launcher loads `MONGODB_URI` from the environment or from `mongo-service/.env`. This local file is ignored by Git. If neither is available, the Windows launcher prompts for the URI. The launcher connects to **Cluster0 → chess_star**, creates the tournament collections and indexes, starts a private loopback database service, and prints the local site URL. The default address is **http://127.0.0.1:5173/**. Keep the terminal open while playing. Use Ctrl+C to stop it. In **Atlas → Data Explorer → Cluster0 → chess_star**, you can browse the collections yourself. Opening the local overview updates the scheduler record in `rate_limits`. Student sign-in uses email verification.

The local launcher registers `gensec.sports.sre@iitr.ac.in` in Atlas as the default organizer. To sign in without email, open your private shortcut in a browser and click **Sign in to Chess Star**. In PowerShell, run

```powershell
Start-Process "$env:USERPROFILE\.chess-star\organizer.html"
```

The shortcut refreshes after each use. For future visits, open the local site in the same browser, or reopen the shortcut after signing out. Select **Account → Organizer desk** to manage the tournament.

In **Atlas → Security → Database & Network Access → Database Users**, rotate the password for any exposed user and scope the application user's `readWrite` role to `chess_star`. In **Network Access → IP Access List**, allow the public IP of this computer. In **Clusters → Connect → Drivers**, copy the current template and substitute the new password, percent-encoding URI-reserved characters. When you rotate the database password, update the URI in your local `mongo-service/.env`. [Atlas connection guide](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)

For a fresh checkout, install dependencies with `npm ci` in the project folder and `npm ci` inside `mongo-service`. On other platforms use Node 22.13 or newer, set `MONGODB_URI` securely in the environment and run `npm run dev:mongo` in the project folder.

The published site uses D1 until you choose hosting. For cutover, the Node service in `mongo-service` needs an HTTPS endpoint, `MONGODB_URI`, and a strong shared `MONGO_GATEWAY_TOKEN`. Before switching, pause writes and reconcile all D1 tournament records with Atlas. Set `STORAGE_MODE=mongodb`, `MONGO_GATEWAY_URL`, and the matching private token on the site when the data is ready.

### Compass shows TLS alert 80

1. If a database password appeared in a message or screenshot, open **Atlas → Security → Database & Network Access → Database Users**, edit the exposed user and generate a new password. Use a database-scoped application user for Chess Star.
2. In the **chess_star** Atlas project, choose **Add Current IP Address** or open **Database & Network Access → IP Access List**. Use the network on which Compass is running and wait until the matching entry is **Active**. Changing Wi-Fi or enabling a VPN can change the public IP.
3. Open **Cluster0 → Connect → Compass**. Copy the Atlas connection template. In Compass, enter the database username and freshly generated password under **Advanced Connection Options → Authentication**. Keep TLS and certificate validation enabled, then connect.
4. If the alert persists with an active IP entry, try another trusted network and allow its current IP first. A campus network administrator can check outbound TCP 27017 and TLS inspection. [Atlas connection troubleshooting](https://www.mongodb.com/docs/atlas/troubleshoot-connection/)

### Player count

Eight is the number of knockout places. Registration has no eight-player cap. For example, 40 on-time entrants give 20 boards in the first Swiss round. After five qualifying rounds, the eight highest eligible players advance. The quarterfinal, semifinal and final structure is fixed in the application; the organizer desk has no playoff-size control. See [pairing logic](lib/server/director.ts).

## Tournament operation

Both players receive individual replay emails with PGN attachments, including any playoff tiebreak. The server checks the provider’s delivery status for each copy. After both receiving mail servers accept their copies, Chess Star removes the moves and delivery records from the active database. A failed delivery retains the moves and appears in the organizer desk for retry. Results and standings remain available. Players can open their emailed attachment in the match room. Provider-managed recovery copies follow the database backup retention policy.

The hosted scheduler can request `/api/chess/state` without a signed-in user. This endpoint processes server-determined work once per minute at most and returns a processing timestamp and pending email count. It accepts no player, result or recipient inputs. Reminder send times are booked with Resend, so the one-hour reminder can arrive while every student is offline. Confirming a new appointment cancels the earlier scheduled reminders and books replacements.

Registration opens on 1 December at 9 am IST. The first Swiss draw is at 7 pm that day. A new entry joins the next unpublished qualifying round with zero points for missed rounds. Entries from the fifth draw onward enter the consolation pool. New entries close on 10 January at 8 pm IST.

The server publishes each round once, saves pairings in D1, queues emails for both players, and queues reminders one hour before play. A Worker cron is configured every minute. The public state response at `/api/chess/state` includes `lastScheduledRun` when the native cron has executed. A separate scheduler can POST to `/api/chess/jobs` with a bearer token matching the optional `JOB_TOKEN` secret. The organizer can also process due work from the desk. When deploying to a host that does not register Worker crons, configure an unattended scheduler for pairings and reminders.

Every board verifies its participants, turn and version on the server. Both sides check in within ten minutes of the appointment, and the clock continues through disconnects. The tournament rules on the site cover score ties, the holiday break, walkovers, playoff replays and reports. The organizer can review a reported game and record a ruling before the next draw.

## Local development with D1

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
