# Gym Log

A personal workout tracker that installs on your iPhone home screen and works offline. Everything is stored on the phone: there are no accounts and nothing to pay for. The one optional extra is a tiny free push server (on Cloudflare) that sends the "Rest's up" notification; it never sees your workouts. See [Rest alerts](#rest-alerts-optional-push-server).

- [SPEC.md](SPEC.md): the original brief
- [PLAN.md](PLAN.md): how it's built, plus the decisions made along the way
- [PROGRESS.md](PROGRESS.md): what's done and what's next

---

## Put it on your iPhone (free)

There are two parts:
1. Put the app on the web for free with **GitHub Pages**.
2. Add it to your home screen from Safari.

You need a free GitHub account. If you don't have one, sign up at <https://github.com/signup> first.

### 1. Publish with GitHub Pages

Run these in Terminal on your Mac, one at a time.

**a. Install the GitHub command-line tool** (one time):
```bash
brew install gh
```

**b. Log in to GitHub** (one time). Choose **GitHub.com**, then **HTTPS**, then **Login with a web browser**, and follow the prompts:
```bash
gh auth login
```

**c. Create the repository** on GitHub from this folder:
```bash
cd ~/Developer/gym-tracker && gh repo create gym-tracker --public --source=. --remote=origin
```

**d. Turn on GitHub Pages** for it, set to deploy using the included workflow:
```bash
cd ~/Developer/gym-tracker && gh api -X POST "repos/{owner}/{repo}/pages" -f build_type=workflow
```
Or do it on the website: open the repository, go to **Settings → Pages**, and under **Build and deployment → Source** choose **GitHub Actions**.

**e. Upload the code.** This starts the first build:
```bash
cd ~/Developer/gym-tracker && git push -u origin main
```

**f. Wait for the build** (about a minute). This shows its progress:
```bash
cd ~/Developer/gym-tracker && gh run watch
```

Your app is now live at:

**`https://<your-github-username>.github.io/gym-tracker/`**

> **Your workouts stay private.** Free GitHub Pages needs a **public** repository, so the app's *code* is visible to anyone. Your *workouts* never leave your phone.

**Updating later:** after any change, run `git push`. The site rebuilds automatically. The app on your phone picks up the new version the next time you open it; occasionally it takes closing and reopening it twice.

#### Alternative: Vercel

1. Push the code to GitHub (steps a–c and e above).
2. Go to <https://vercel.com>, sign up with your GitHub account, and choose **Add New… → Project**.
3. Import **gym-tracker** and click **Deploy**. Vercel detects that the project uses Vite, so no settings are needed.

You'll get an address like `gym-tracker-xxxx.vercel.app`. Use it in the iPhone steps below.

### 2. Add it to your iPhone home screen

1. On your iPhone, open **Safari**. It must be Safari, not Chrome. Go to your app's address.
2. Tap the **Share** button (the square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**. The name should already say **Gym Log**. Tap **Add**.
4. Open **Gym Log from the home-screen icon**. It opens full screen, like an app.

**Use it only from the home-screen icon.** iOS keeps the icon app's data separate from Safari's. Anything you enter in a normal Safari tab won't show up in the app.

**Check that offline works:** open the app once, switch on Airplane Mode, then close the app fully and reopen it. Everything should still work.

**Make your first backup:**
1. In the app, go to **Settings → Backup & export → Save backup (JSON)**.
2. In the share sheet, choose **Save to Files** and pick iCloud Drive.

This is your safety net if the phone is lost or replaced. The app reminds you if you go 14 days without one.

**Restoring on a new phone:** install the app as above, then go to **Settings → Backup & export → Restore from backup…** and pick the backup file from Files.

You need iOS 16.4 or later.

---

## Rest alerts (optional push server)

A home-screen app can't schedule a notification by itself, so a small server in `push-server/` sends "Rest's up" when a rest ends. That way it arrives with the phone locked or Spotify in front. It runs on Cloudflare's free plan (a Worker plus a Durable Object). The phone sends it only "ping me in N seconds" and the address to ping, never workout data.

**One-time setup** (from the Mac):

1. Make a free Cloudflare account at <https://dash.cloudflare.com/sign-up>.
2. Log in from Terminal (it opens your browser):
   ```bash
   cd ~/Developer/gym-tracker/push-server && npm install && npx wrangler login
   ```
3. Deploy. The first time, it may ask you to pick a `workers.dev` subdomain:
   ```bash
   cd ~/Developer/gym-tracker/push-server && npx wrangler deploy
   ```
4. Give it the private key. It's in `push-server/.dev.vars`, which never goes into git:
   ```bash
   cd ~/Developer/gym-tracker/push-server && grep VAPID_PRIVATE_KEY .dev.vars | cut -d= -f2 | npx wrangler secret put VAPID_PRIVATE_KEY
   ```
5. Put the address `wrangler deploy` printed (like `https://gym-log-push.<you>.workers.dev`) in `DEPLOYED_URL` in `src/lib/push.ts`, then commit and push.
6. On the iPhone, open Gym Log from the home-screen icon, go to **Settings → Rest alerts**, turn it on and allow notifications. Then use **Send test alert** and lock the phone.

**Keys:** `npm run keys` (in `push-server/`) made the key pair. The public half is in `wrangler.toml`. Making new keys means turning rest alerts off and on again on the phone. If `.dev.vars` is lost after deploying, nothing breaks: the key is already in Cloudflare.

**If the test alert never arrives:** run `npx wrangler tail` in `push-server/`, then send another test alert. A rejected push shows up there with the push service's reason.

**Testing locally:** `npm run dev` in `push-server/` runs it at http://127.0.0.1:8787. Build the app with `VITE_PUSH_URL=http://127.0.0.1:8787 npm run build` to point the app at it.

---

## Working on it (on the Mac)

```bash
cd ~/Developer/gym-tracker && npm install
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app at http://localhost:5173. It reloads as you edit. There's no offline mode in dev. |
| `npm test` | Runs the unit tests. |
| `npm run build` | Type-checks, then builds the production version into `dist/`. |
| `npm run preview` | Serves `dist/` at http://localhost:4173, with offline mode on. |
| `npm run check:offline` | After a build: proves the app loads with the server stopped. |
| `npm run check:dod` | After a build: runs the whole Phase 1, Phase 2 and redesign "definition of done" in Chrome (58 checks). |
| `npm run icons` | Regenerates the app icons from `public/icon.svg`. |

Built with Vite, React, TypeScript, vite-plugin-pwa and Dexie (IndexedDB).
