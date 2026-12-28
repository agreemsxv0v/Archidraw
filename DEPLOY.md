# Putting Archidraw online

Everything here fits in free plans. Passwords and keys go only into the Render and Cloudflare dashboards: never into a file in this repo, an issue or a chat.

    Browser -> Cloudflare Worker (site, and /api proxy) -> Render (FastAPI) -> Neon (PostgreSQL)
                                                                            -> Cloudflare R2 (images)

Menu names on these sites may differ a little from what is written here.

## 1. Neon: the database

1. Create an account at https://neon.com and a project. Pick **Singapore**, to match `region` in `render.yaml`. For another region, change both before the first deploy.
2. Open the connection details, turn **connection pooling off**, and copy the connection string (`postgresql://...`). This is `DATABASE_URL`.

## 2. Cloudflare R2: images

1. Create an account at https://dash.cloudflare.com, open **R2** and create a bucket named `archidraw-images`. Leave it private.
2. Create an R2 API token with **Object Read & Write** permission, limited to that bucket.
3. Keep these for the next step:
   - `S3_ENDPOINT`: `https://<account id>.r2.cloudflarestorage.com`, without the bucket name
   - `S3_BUCKET`: `archidraw-images`
   - `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`: shown once, when the token is created

R2 may ask for a payment card. The backend stops accepting images at 9 GB, below the free 10 GB, but also set up a billing alert in Cloudflare.

## 3. Brevo: emails

Used for password reset and email confirmation. You can skip this at first and add it later: until then, people can't reset a forgotten password.

1. Create an account at https://www.brevo.com.
2. Add and verify a sender. An address on your own domain is far less likely to land in spam. This address is `MAIL_FROM`.
3. Create an API key (not an SMTP key). This is `BREVO_API_KEY`.

## 4. Render: the backend

1. Create an account at https://render.com and connect GitHub.
2. Choose **New > Blueprint** and pick this repo. Render reads `render.yaml` and asks for the values above.
3. For `ALLOWED_ORIGINS`, enter `["https://archidraw.<your name>.workers.dev"]`. You will correct it in step 6, when you know the exact address.
4. When it is live, open `https://<your service>.onrender.com/api/health`. It should say `{"status":"ok"}`.
5. Under the service's **Environment**, copy the generated `PROXY_SECRET`.

If it doesn't start, the service's log says which setting is missing.

## 5. Cloudflare Workers: the site

1. If your Render address isn't `https://archidraw-api.onrender.com`, change `BACKEND_URL` in `frontend/wrangler.jsonc` and push it.
2. Under **Workers & Pages**, create an application from this repo:
   - Project name: `archidraw`, the same as `name` in `frontend/wrangler.jsonc`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Path (under Advanced settings): `/frontend`
   - Preview builds: off
3. Deploy, and note the address you get.
4. In the Worker's **Settings > Variables and Secrets**, add `PROXY_SECRET` with the value from Render, as type **Secret**. Until then the site works, but logging in doesn't.

### Or Vercel

Often faster than Cloudflare's free plan in India. Its free plan is for personal, non-commercial projects only.

1. If your Render address isn't `https://archidraw-api.onrender.com`, change it in `frontend/vercel.json` and push it.
2. Import this repo in Vercel, with `frontend` as the **Root Directory**. The other build settings are found automatically.
3. Before deploying, add the environment variable `PROXY_SECRET` with the value from Render, for **Production**.
4. Deploy, and note the address you get.

To run both sites for a while, list both addresses in `ALLOWED_ORIGINS`, the main one first. Projects that were never synced stay in the browser under the old address.

## 6. Connect the two

1. Change `ALLOWED_ORIGINS` on Render to match the site's address exactly: `https`, no slash at the end.
2. Open `https://<your site>/api/health/db`. `{"status":"ok"}` means the site, backend and database are connected.
3. Use "Forgot password?" and check that the email arrives and its link opens your site.
4. Create an account, draw something with an image, then log in from another device and check that both arrive.

From then on, every push to `main` updates both the site and the backend.

## Good to know

- The backend sleeps after 15 minutes without visitors, and the next request takes about a minute. Drawing isn't affected.
- Limits are in `backend/app/config.py`: 200 MB per user, 100 new accounts a day. Any of them can be changed with an environment variable on Render, such as `MAX_SIGNUPS_PER_DAY`.
- Links in emails lead to the first address in `ALLOWED_ORIGINS`.
- The free Brevo plan sends 300 emails a day; the backend stops at 250.
- To change `PROXY_SECRET`, change it on Render and wherever the site is hosted, then redeploy both.
