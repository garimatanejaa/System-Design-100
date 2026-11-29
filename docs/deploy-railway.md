# Deploying the Archetype API on Railway

The site on GitHub Pages is static. The question data is served by the Go API in
`server/`, which runs on Railway with a SQLite file on a Railway Volume.
Nothing has been deployed yet; follow these steps once.

Files used: `server/Dockerfile`, `server/railway.json`, `server/.dockerignore`.

## 1. Create the Railway service

1. In Railway, **New Project > Deploy from GitHub repo** and pick this repository.
2. Open the new service > **Settings** and set **Root Directory** to `server`.
   Railway then reads `server/railway.json` (Dockerfile build, health check
   `/api/health`, restart on failure up to 5 times).
3. Service > **Volumes** (or the project canvas, right click > Volume): add a
   Volume and set its **mount path** to `/data`.
4. Service > **Variables**, add:

   | Variable | Value |
   | --- | --- |
   | `ADMIN_TOKEN` | a long random secret: `openssl rand -hex 32` (keep a copy, you need it to author) |
   | `ALLOWED_ORIGINS` | the Pages origin, `https://<owner>.github.io` (no path, no trailing slash); comma-separate more origins |
   | `DB_PATH` | `/data/archetype.db` |

   Do not set `PORT`: Railway injects it and the server prefers it over `ADDR`.
5. Service > **Settings > Networking > Generate Domain**. You get
   `https://<service>.up.railway.app`.
6. Wait for the deploy, then open `https://<domain>/api/health`. It should
   return `{"ok":true}`. `https://<domain>/api/questions` lists the questions.

The container runs as root because Railway mounts volumes owned by root and a
non-root user could not create the database file there. The container is
isolated; the process only serves HTTP and writes `/data`.

## 2. Point the Pages site at the API

The site reads the API URL at build time, so it must be set before the build.

1. GitHub repo > **Settings > Secrets and variables > Actions > Variables > New
   repository variable**: `NEXT_PUBLIC_API_URL` = `https://<domain>` (no trailing slash).
2. **Actions > Deploy Pages > Run workflow** (or push to `main`).
3. Open the Pages site. If Pages is not enabled yet: Settings > Pages > source
   **GitHub Actions**.

## 3. First boot and seeding

- On an empty database the server seeds once from the catalogue embedded in the
  binary (`server/seed/seed.sql`). The log says so.
- Later deploys never overwrite your edits: a database that already has
  questions is left alone, so redeploying is safe.
- To reset to the seed, stop the service, delete `/data/archetype.db` (and
  `-wal`/`-shm` next to it) and redeploy. This discards all edits.

## 4. Editing content

Build the CLI from `server/` (`go run ./cmd/archetypectl ...`, JDK required for
`check`). Set once per shell:

```
export ARCHETYPE_URL=https://<domain>
export ADMIN_TOKEN=<the value you set in Railway>
```

```
archetypectl new 31 my-question ./work          # scaffold a folder
archetypectl pull --remote q07-rate-limiter ./work   # or fetch an existing one
# edit meta.json and src/*.java
archetypectl check ./work/q31-my-question       # offline: javac, Demo, static validation
archetypectl push --remote ./work/q31-my-question    # validate, then upload
```

The change is live immediately; there is no redeploy. Questions with `n >= 1`
appear in the public list; `n = 0` is hidden. The public API caches for 60
seconds. The token is read from the environment and never printed. Plain
`http://` is refused except for localhost.

## 5. Backups

All content lives in one SQLite file at `/data/archetype.db` on the volume.
Options (check Railway docs for the current UI and CLI details):

- Railway Volumes have a backup feature in the volume settings (check Railway docs for availability on your plan).
- Keep the content portable: `archetypectl pull --remote <id> <dir>` for each
  question gives plain folders you can commit elsewhere.
- Copying the file off the volume with the Railway CLI (`railway run` / `railway ssh`)
  is possible; check Railway docs for exact commands. Copy `archetype.db`
  together with any `-wal` file, or stop writes first.

## 6. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Browser console shows a CORS error | `ALLOWED_ORIGINS` does not exactly match the page origin. Use `https://<owner>.github.io` with no path and no trailing slash, then redeploy/restart. |
| `archetypectl` says 401 / "rejected the admin token" | `ADMIN_TOKEN` in your shell differs from the one on Railway. Re-copy it (no quotes or newline). |
| `archetypectl` says 404 for every admin call | `ADMIN_TOKEN` is unset on the server, which disables the admin routes. Set it and redeploy. |
| Site loads but is blank / shows no questions | `NEXT_PUBLIC_API_URL` was not set when Pages built. Set the variable and re-run the Pages workflow. |
| Deploy fails the health check | Open the deploy logs. Check the volume is mounted at `/data` and `DB_PATH=/data/archetype.db`. |
| Edits vanished after a deploy | The volume is not attached at `/data`, so the database was recreated from the seed. Attach the volume. |
