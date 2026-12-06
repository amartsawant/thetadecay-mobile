# Putting the app's server online (Railway)

amar chose Railway on 6 Dec 2026. The repo holds the setup: `railway.json` (build with
`apps/api/Dockerfile`, health check on `/health/ready`) and the Dockerfile, which applies any
new database migrations and then starts the server.

## One-time setup (about 15 minutes)

1. In Railway, create a project, then **Deploy from GitHub repo** and pick
   `amartsawant/thetadecay-mobile`. Railway reads `railway.json` from the repo.
2. In the same project, add **Database → PostgreSQL**.
3. Open the server service, then **Settings → Networking → Generate domain**. Copy the
   `https://….up.railway.app` address.
4. In the server service's **Variables**, add:

   | Variable           | Value                                                                                      |
   | ------------------ | ------------------------------------------------------------------------------------------ |
   | `DATABASE_URL`     | `${{Postgres.DATABASE_URL}}` (Railway fills it in)                                         |
   | `NODE_ENV`         | `production`                                                                               |
   | `API_URL`          | the https address from step 3                                                              |
   | `AUTH_SECRET`      | a long random value: run `openssl rand -base64 32` and paste the result                    |
   | `TRUST_PROXY_HOPS` | `1`                                                                                        |
   | `SMTP_URL`         | your email sender's SMTP address, for example `smtps://resend:API_KEY@smtp.resend.com:465` |
   | `MAIL_FROM`        | for example `Optiq <no-reply@your-domain>`                                                 |

   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` come later, with Google sign-in on the phone.
   Secrets live only here, never in the repo.

5. Deploy. When it is up, opening `<API_URL>/health/ready` shows `"status":"ok"`.
6. Tell Claude the `API_URL`. The app's build uses it (a GitHub repository variable,
   `MOBILE_API_URL`).

## After that

Every merge to `master` deploys the server again. Migrations are forward-only and run before
the new version starts.
