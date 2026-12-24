# Deploying Cairn for free (Render)

After this, your whole group can use one permanent address, and GitHub can reach your server to send webhooks.

The app runs as **one service**: the server also serves the built website, so there is a single address and no cookie problems.

Button labels on Render and GitHub change from time to time, so yours may differ slightly from what is written here.

## Before you start

1. **Update the database once** (adds the new columns). In the `backend` folder, with your `.env` pointing at Supabase:
   ```bash
   npm run db:init
   ```
   You should see `Database schema is ready.`
2. **Your `backend/.env` needs a `TOKEN_ENCRYPTION_KEY`.** Generate one and paste it in:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   **Keep a copy.** Your laptop and the deployed app share the same database, so they must use the *same* key. A different key makes stored GitHub tokens unreadable, and everyone would have to sign in again.

## Step 1: Put the project on GitHub

1. On GitHub, create a new **public** repository named `cairn`. Leave it empty (no README).
2. In your project folder on your computer:
   ```bash
   git init
   git add .
   git status
   ```
   **Read the list that `git status` prints.** It must NOT contain any file named `.env`. (`.env.example` is fine.) If a `.env` appears, stop and tell me.
3. Then:
   ```bash
   git commit -m "Cairn"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/cairn.git
   git push -u origin main
   ```

## Step 2: Create the service on Render

1. Sign up at https://render.com (you can use your GitHub account).
2. **New +** → **Web Service** → choose your `cairn` repository.
3. Fill in:
   | Setting | Value |
   |---|---|
   | Name | something unique, like `cairn-yourname` |
   | Region | Singapore |
   | Branch | `main` |
   | Runtime | Node |
   | Build Command | `npm run build` |
   | Start Command | `npm start` |
   | Instance Type | Free |
4. Under **Advanced**, set **Health Check Path** to `/health`.
5. Your address will be `https://NAME.onrender.com` (NAME is the name you chose). Render shows the exact address at the top of the service page. If the name was taken, Render adds letters, so check it.

## Step 3: Environment variables

Add these in Render under **Environment** (replace `NAME`):

| Key | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the same Supabase connection string as your local `.env` |
| `GITHUB_CLIENT_ID` | same as your local `.env` |
| `GITHUB_CLIENT_SECRET` | same as your local `.env` |
| `JWT_SECRET` | any long random string (it can differ from your local one) |
| `TOKEN_ENCRYPTION_KEY` | **exactly the same** as your local `.env` |
| `PUBLIC_URL` | `https://NAME.onrender.com` |
| `FRONTEND_URL` | `https://NAME.onrender.com` (the same value) |
| `GITHUB_CALLBACK_URL` | `https://NAME.onrender.com/auth/github/callback` |

No trailing slash on `PUBLIC_URL` or `FRONTEND_URL`.

Then click **Create Web Service**. The first build takes a few minutes.

## Step 4: Tell GitHub about the new address

1. GitHub → Settings → Developer settings → OAuth Apps → your app.
2. Under **Redirect URIs**, click **Add redirect URI** and add:
   ```
   https://NAME.onrender.com/auth/github/callback
   ```
   Keep the `localhost` one so local development keeps working.
3. Save. You can also change the Homepage URL to `https://NAME.onrender.com`.

## Step 5: Try it

1. Open `https://NAME.onrender.com/health`. You should see `{"ok":true}`.
2. Open `https://NAME.onrender.com` and sign in with GitHub. Approve the permissions.
3. Create a project with your public repo. If you are an admin of the repo, the page says **Webhook connected**.
4. In GitHub: your repo → Settings → Webhooks. You should see one entry, with a green check after its first ping.
5. Send the invite link to a classmate.

If you already created projects while running locally, open each one and press **Create webhook automatically** in the *GitHub webhook* panel.

## Things to know

- **Free plan sleeps.** After about 15 minutes with no visitors the service stops. The next visit takes 30 to 60 seconds to wake it. It is fine for class use, but the first GitHub message after a quiet spell may be slow.
- **One database.** Local and deployed copies share Supabase, so projects you create locally also show on the deployed site.
- **Updating the app.** Push to GitHub (`git add .`, `git commit`, `git push`). Render redeploys by itself.
- **Never commit `.env`.** Secrets go in Render's Environment page.

## Troubleshooting

| Problem | Fix |
|---|---|
| Build fails | Open the Render logs and read the last red lines. Send them to me, without any secrets. |
| `Missing environment variables` in the logs | One of the variables in Step 3 is missing or empty. |
| GitHub says `redirect_uri mismatch` | The URL in Step 4 does not match `GITHUB_CALLBACK_URL` exactly. |
| Login works but you land on a blank page or "cannot reach server" | `FRONTEND_URL` or `PUBLIC_URL` is wrong. They should both be your Render address. |
| "Sign in again" banner after deploying | Normal once: tokens saved by an older version lack the new permissions. Click it. |
| Webhook shows "not connected" | You are not an admin of the repo, or `PUBLIC_URL` is empty. Use "Add it by hand" on the project page, or fix the variable and press the button again. |
| Everyone has to sign in again after a deploy | `TOKEN_ENCRYPTION_KEY` on Render differs from your local one. |
