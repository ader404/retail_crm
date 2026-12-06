# Hosting on Render + Neon

The desktop app and local MySQL are unchanged. The hosted build converts
`schema.prisma` to PostgreSQL while it builds (`backend/scripts/use-postgres.js`).

## 1. Neon
Create a project and copy the **direct** connection string (not the pooled one).
Append `&connect_timeout=15` so the first request after Neon wakes up does not fail:
`postgresql://USER:PASS@HOST/DB?sslmode=require&connect_timeout=15`

## 2. Render
New > Blueprint > pick this repo (it reads `render.yaml`). Fill in:
- `retail-crm-api`: `DATABASE_URL` (Neon), `FRONTEND_ORIGIN` (the web URL, no trailing slash).
- `retail-crm-web`: `NEXT_PUBLIC_API_URL` = `https://<api-name>.onrender.com/api`.

Deploy the API first so its URL exists, then deploy the web service.
If you change `NEXT_PUBLIC_API_URL` later, rebuild the web service (it is baked in at build time).

## 3. Create the first admin (once)
Copy `BOOTSTRAP_TOKEN` from the API service's Environment tab, then:

    curl -X POST https://<api-name>.onrender.com/api/setup/bootstrap-admin \
      -H "Content-Type: application/json" -H "x-setup-token: <BOOTSTRAP_TOKEN>" \
      -d '{"name":"Owner","email":"you@shop.com","password":"a-long-password"}'

It refuses to run again once a user exists.

## Limits of the free plans
- Render free services sleep after ~15 min idle; the first request takes about a minute.
- Render's disk is wiped on each deploy: the company logo (`/uploads`) is lost. Product images are in the database and are safe.
- Neon free pauses idle databases and has no guaranteed backups: export regularly.
