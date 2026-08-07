# Baldur's Gate 3 Party Planner

Plan a full BG3 party: character sheets with point-buy abilities, a level-by-level
progression path driven by a class/subclass/feat database, per-act gear loadouts,
a drag-and-drop whole-party gear board and an acquisition checklist.

**React 18 + Vite 6, plain JavaScript, npm.** No backend of its own — parties are
stored either in the browser or in a CouchDB document database you host yourself.

---

## Contents

1. [Getting the project into VS Code](#1-getting-the-project-into-vs-code)
2. [Running it — VS Code tasks](#2-running-it--vs-code-tasks)
3. [How the project is laid out](#3-how-the-project-is-laid-out)
4. [The JSON data files](#4-the-json-data-files)
5. [Storage modes: Local and Server](#5-storage-modes-local-and-server)
6. [Setting up CouchDB with Docker on unRAID](#6-setting-up-couchdb-with-docker-on-unraid)
7. [Connecting the app to your unRAID CouchDB](#7-connecting-the-app-to-your-unraid-couchdb)
8. [Backups: exporting and importing JSON](#8-backups-exporting-and-importing-json)
9. [Hosting the built app on unRAID (optional)](#9-hosting-the-built-app-on-unraid-optional)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Getting the project into VS Code

### Step 1 — put the folder somewhere permanent

Unzip the package. You should end up with a folder called `bg3-party-planner`
containing `package.json`, `index.html`, `src/`, `public/` and `.devcontainer/`.
That folder **is** the repository root — don't nest it inside another folder.

### Step 2 — make it a git repository

```bash
cd bg3-party-planner
git init
git add .
git commit -m "Initial commit: BG3 party planner (React + Vite)"
```

The included `.gitignore` already excludes `node_modules/`, `dist/`, `.env` and
`backups/`. Everything in `public/data/` **is** committed on purpose — see
[section 4](#4-the-json-data-files).

To push it somewhere:

```bash
git branch -M main
git remote add origin git@github.com:<you>/bg3-party-planner.git
git push -u origin main
```

### Step 3a — open it in the dev container (recommended)

Prerequisites: **Docker Desktop** (or Docker Engine) and the VS Code extension
**Dev Containers** (`ms-vscode-remote.remote-containers`).

1. `code bg3-party-planner` (or File → Open Folder…).
2. VS Code shows a toast: *"Folder contains a Dev Container configuration file.
   Reopen in Container?"* → click **Reopen in Container**.
   No toast? Press <kbd>F1</kbd> → **Dev Containers: Reopen in Container**.
3. First build takes a few minutes. When it finishes, the container's
   `postCreateCommand` has already run:
   - copied `.env.example` → `.env` (only if `.env` didn't exist)
   - run `npm install`
4. Open a terminal (<kbd>Ctrl</kbd>+<kbd>`</kbd>) — you are `node@…:/workspaces/bg3-party-planner`.

The container is `mcr.microsoft.com/devcontainers/javascript-node:24-trixie` with
the GitHub CLI and a Docker CLI that talks to your **host** Docker daemon
(docker-outside-of-docker), so `docker ps` inside the container lists your host's
containers. That is what lets you start the CouchDB stack without leaving VS Code.

### Step 3b — or just run it locally, no container

You need Node 20 or newer (Node 24 recommended).

```bash
cd bg3-party-planner
cp .env.example .env
npm install
npm run dev
```

Everything in this README works identically; only the dev-container section is skipped.

### Step 4 — trust the workspace settings

The first time you open the folder, VS Code asks whether you trust the authors.
Say yes, otherwise tasks and the ESLint/Prettier extensions stay disabled.

`.vscode/extensions.json` will prompt you to install the recommended extensions
(ESLint, Prettier, GitLens, Dev Containers). Accept.

---

## 2. Running it — VS Code tasks

Press <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> → **Tasks: Run Task**.
(Or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> for the default build task.)

| Task | What it does |
| --- | --- |
| **▶ Dev: start + open in VS Code browser** | Starts Vite, waits until it prints *ready*, then opens `http://localhost:5173` in VS Code's built-in **Simple Browser** — a tab inside the editor, no external browser needed. |
| **▶ Build + preview in VS Code browser** | `vite build` → serves `dist/` on `:4173` → opens the Simple Browser on it. Use this to check the production bundle. |
| **Dev server** | Just `npm run dev` (background task). |
| **Build (production)** | `npm run build` → `dist/`. This is the **default build task**. |
| **Preview server (production build)** | `npm run preview` on port 4173. |
| **Install dependencies** | `npm install`. |
| **Lint** / **Format (Prettier)** | `eslint .` / `prettier --write .`. |
| **DB: export to JSON** / **DB: import from JSON** | CouchDB backup and restore — see [section 8](#8-backups-exporting-and-importing-json). |

Equivalent npm scripts, if you prefer the terminal:

```bash
npm run dev        # http://localhost:5173
npm run build      # → dist/
npm run preview    # http://localhost:4173
npm run lint
npm run format
```

### Notes on the internal browser

- The Simple Browser is opened by the task via the `simpleBrowser.show` command.
  You can also open it any time: <kbd>F1</kbd> → **Simple Browser: Show** →
  `http://localhost:5173`.
- Inside the dev container, port 5173 is forwarded automatically
  (`forwardPorts` in `.devcontainer/devcontainer.json`). The default
  `"onAutoForward": "openBrowser"` opens your **system** browser as well; change
  it to `"openPreview"` if you want only the in-editor tab:

  ```jsonc
  "5173": { "label": "Vite dev server", "onAutoForward": "openPreview" }
  ```

- Port 4173 (the production preview) is not in `forwardPorts`, but VS Code
  auto-detects and forwards it when the task starts. To pin it, add `4173` to
  `forwardPorts`. If you want CouchDB's Fauxton admin UI reachable from inside
  the container, add `5984` too.

---

## 3. How the project is laid out

```
bg3-party-planner/
├── .devcontainer/devcontainer.json   Dev container definition
├── .vscode/                          tasks.json · settings.json · extensions.json
├── docker/
│   ├── couchdb/                      ← the database stack for unRAID
│   │   ├── docker-compose.yml
│   │   ├── local.ini                 CouchDB config (CORS, single node)
│   │   └── .env.example
│   ├── app/                          optional: build the app into an nginx image
│   └── full-stack/                   optional: app + CouchDB together
├── scripts/
│   ├── db-export.mjs                 CouchDB → JSON file
│   ├── db-import.mjs                 JSON file → CouchDB
│   └── _couch.mjs
├── public/
│   └── data/                         ← ALL reference JSON, served at /data/…
│       ├── classes/*.json            12 classes + feats.json
│       ├── gear/*.json               11 equipment categories
│       ├── party/characters.json     seed party
│       ├── party/origins.json        origin/companion templates
│       └── mirrorOfLoss.json
├── src/
│   ├── main.jsx                      React entry
│   ├── App.jsx                       top bar, view switch, wiring
│   ├── CharacterSheet.jsx            the one template every character renders through
│   ├── EquipmentModal.jsx            item detail popup
│   ├── PartyGear.jsx                 drag-and-drop party board + acquisition checklist
│   ├── classes/index.js              class DB loader + progression rules
│   ├── data/loadJson.js              cached fetch()
│   ├── data/partyData.js             origins / seed party / mirror loaders
│   ├── gear/slots.js                 canonical equipment slots
│   ├── gear/catalog.js               merges the gear/*.json files
│   ├── gear/GearPicker.jsx           searchable gear modal
│   ├── party/derive.js               pure calculations (AC, HP, point buy, ASI parsing)
│   ├── party/useParty.js             the store: parties, characters, loadouts
│   ├── party/NewBuildModal.jsx       new-character wizard
│   ├── party/DbSettingsModal.jsx     storage mode + CouchDB connection UI
│   ├── storage/                      ← the two persistence modes
│   │   ├── config.js                 env + runtime overrides
│   │   ├── localAdapter.js           localStorage
│   │   ├── couchAdapter.js           CouchDB REST
│   │   └── index.js
│   └── styles.css
├── index.html
├── vite.config.js
├── eslint.config.js · .prettierrc.json · jsconfig.json
└── .env.example
```

**The important boundary:** `src/party/useParty.js` owns the data *shape* and all
operations; `src/storage/*` owns *where it is written*. Everything above the
adapter is identical in both modes, so adding a third backend later means writing
one more adapter and nothing else.

---

## 4. The JSON data files

All game reference data lives in **`public/data/`** and is committed to git:

| File(s) | Contents |
| --- | --- |
| `data/classes/<class>.json` | Per class: subclasses, subclass level, features granted per level, spell lists, fighting styles, saving throws, armour/weapon proficiencies, named pick groups (Metamagic, Manoeuvres…) |
| `data/classes/feats.json` | The feat list offered at ASI levels |
| `data/gear/<category>.json` | Equipment catalogue — one file per bg3.wiki equipment page (`weapon`, `shields`, `amulets`, `armour`, `cloaks`, `footwear`, `handwear`, `headwear`, `rings`, `instruments`, `light`) |
| `data/party/characters.json` | The seed party used by the **Reset** button |
| `data/party/origins.json` | Origin/companion templates for the new-character wizard |
| `data/mirrorOfLoss.json` | Mirror of Loss bonus descriptions |

Vite serves `public/` at the site root, so `public/data/gear/rings.json` is
fetched as `/data/gear/rings.json` in dev **and** copied verbatim into `dist/` on
build. There is no build step for it and no import — it stays plain, diffable,
version-controlled text.

**This data deliberately never goes into the database.** Only your parties and
characters do. Editing `public/data/gear/rings.json` and reloading is all it takes
to add an item, and the diff shows up in `git log` like any other change.

> `light.json` is present for completeness but is not merged into the catalogue —
> light sources have no equipment slot in the UI yet. Add `'light'` to
> `GEAR_FILES` in `src/gear/catalog.js` and a slot in `src/gear/slots.js` to enable it.

---

## 5. Storage modes: Local and Server

Click the storage chip in the top bar (it shows **Local** or **Server** with a
status dot) to open the storage dialog.

### Local — `localStorage`

- Zero setup. Everything is kept in this browser under the key `bg3-parties-v1`.
- Per-device and per-browser; clearing site data deletes it.
- Moving data around is by JSON: **Export** / **Import** in the top bar for a
  whole party, the ⭳ icon on a sheet for a single character.
- This is the default (`VITE_DEFAULT_STORAGE=local`).

### Server — CouchDB

- CouchDB is a NoSQL **document** database that speaks plain HTTP and stores
  plain JSON. The browser talks to it directly, so the app still has no backend
  of its own.
- Document layout:

  ```jsonc
  // one document per party
  { "_id": "party:party-a1b2c3", "type": "party", "order": 0,
    "name": "Main Group",
    "characters": [ /* full character objects, incl. per-act loadouts */ ] }

  // one settings document
  { "_id": "app:settings", "type": "settings", "currentId": "party-a1b2c3" }
  ```

- Writes are debounced (500 ms) and only changed documents are PUT. Write
  conflicts (another tab or device saved first) are retried once with the fresh
  `_rev`.
- A full export is one HTTP GET that returns valid JSON — see section 8.
- Shared across every device that can reach the server.

### Moving between the two

The storage dialog has **Local → Server** and **Server → Local**. Both *replace*
the destination — the target store is emptied first, then everything is written.
Take an export first if you are unsure.

### Safety behaviour worth knowing

- If the app can't reach CouchDB on load, it shows a red banner and **refuses to
  save**, so a broken connection can never overwrite the server with an empty store.
- **⚠ Wipe Data** wipes the *active* store only (the local blob, or the CouchDB
  database). Your connection settings survive it deliberately, so you can't lock
  yourself out.

---

## 6. Setting up CouchDB with Docker on unRAID

Two routes. **Route A (Compose) is recommended** — it is reproducible and the
files are in this repo.

### Route A — Docker Compose Manager plugin

**Step 1. Install the plugin.**
unRAID web UI → **Apps** (Community Applications) → search `Compose Manager`
(by dcflachs) → **Install**. A **Compose** section appears at the bottom of the
**Docker** tab.

**Step 2. Prepare the config directory on the array.**
Open the unRAID terminal (top-right **>_** icon) and run:

```bash
mkdir -p /mnt/user/appdata/bg3-couchdb/data
mkdir -p /mnt/user/appdata/bg3-couchdb/config
```

**Step 3. Drop in the CouchDB config.**
Copy the contents of `docker/couchdb/local.ini` from this repo to
`/mnt/user/appdata/bg3-couchdb/config/local.ini`. Easiest way, in the unRAID terminal:

```bash
nano /mnt/user/appdata/bg3-couchdb/config/local.ini
```

…then paste the file and save (<kbd>Ctrl</kbd>+<kbd>O</kbd>, <kbd>Enter</kbd>,
<kbd>Ctrl</kbd>+<kbd>X</kbd>).

This file enables single-node mode (so CouchDB creates its `_users` /
`_replicator` databases and stops warning about an unfinished cluster) and turns
on CORS so a browser on another machine is allowed to talk to it.

> **Do this before the first start.** CouchDB reads `local.d/*.ini` at boot.

**Step 4. Create the stack.**
Docker tab → **Compose** → **Add New Stack** → name it `bg3-couchdb`.
Click the ⚙ next to it → **Edit Stack** → **Compose File**, and paste the contents
of `docker/couchdb/docker-compose.yml`.

Then ⚙ → **Edit Stack** → **Env File**, and paste:

```ini
COUCHDB_USER=bg3admin
COUCHDB_PASSWORD=<a long random password>
COUCHDB_PORT=5984
APPDATA=/mnt/user/appdata
```

**Step 5. Start it.** Click **Compose Up**. First start pulls `couchdb:3.4`.

**Step 6. Verify.** From any machine on the LAN:

```bash
curl http://<unraid-ip>:5984/
# {"couchdb":"Welcome","version":"3.4.x", ...}
```

Then open Fauxton, CouchDB's admin UI, in a browser:
`http://<unraid-ip>:5984/_utils` — log in with the user/password from step 4.

**Step 7. Create the database.**
Either in Fauxton (**Create Database** → name it `bg3_party_planner` →
*Non-partitioned*), or let the app do it: the storage dialog has a **Create
database** button, and the app also creates it automatically on first connect.

### Route B — unRAID's Docker "Add Container" form

If you'd rather not use Compose:

1. Docker tab → **Add Container**.
2. **Name**: `bg3-couchdb` · **Repository**: `couchdb:3.4` · **Network Type**: `bridge`.
3. **Add Port**: container `5984` → host `5984`, TCP.
4. **Add Path**: container `/opt/couchdb/data` → host `/mnt/user/appdata/bg3-couchdb/data`, Read/Write.
5. **Add Path**: container `/opt/couchdb/etc/local.d` → host `/mnt/user/appdata/bg3-couchdb/config`, Read/Write.
6. **Add Variable**: `COUCHDB_USER` = `bg3admin`.
7. **Add Variable**: `COUCHDB_PASSWORD` = your password.
8. Put `local.ini` into `/mnt/user/appdata/bg3-couchdb/config/` **before** you click Apply.
9. **Apply**, then verify as in step 6 above.

### A word on security

CouchDB 3 refuses anonymous *writes* as soon as an admin exists, but anonymous
*reads* are still allowed by default. On a LAN-only unRAID box that is usually
fine. To close it, uncomment these two lines in `local.ini` and restart:

```ini
require_valid_user = true
require_valid_user_except_for_up = true
```

Do **not** port-forward 5984 to the internet. If you need remote access, put it
behind your existing reverse proxy with TLS, or use Tailscale/WireGuard.

---

## 7. Connecting the app to your unRAID CouchDB

### While developing (recommended: through the Vite proxy)

Vite proxies `/db/*` to CouchDB server-side, so the browser makes a same-origin
request and **CORS never enters the picture**. Edit `.env`:

```ini
COUCH_TARGET=http://192.168.1.50:5984      # your unRAID box
COUCH_USER=bg3admin                        # injected by the proxy, server-side
COUCH_PASSWORD=your-password

VITE_COUCH_URL=/db                         # leave as-is
VITE_COUCH_DB=bg3_party_planner
```

Restart the dev server (Vite only reads `.env` at startup), then in the app:
storage chip → **Server**. The dot turns green and the dialog shows the document
count.

Because `COUCH_USER` / `COUCH_PASSWORD` have **no** `VITE_` prefix, they stay on
the Node side and are never bundled into client JavaScript.

### From a production build

A built bundle has no proxy, so the browser talks to CouchDB directly and CouchDB
must allow it. Two options:

**Option 1 — put nginx in front (no CORS at all).** Use
`docker/full-stack/docker-compose.yml`; nginx serves the app and proxies `/db` to
CouchDB on the internal Docker network. `VITE_COUCH_URL` stays `/db`. See
[section 9](#9-hosting-the-built-app-on-unraid-optional).

**Option 2 — direct, with CORS.** Keep `enable_cors = true` and set `origins` in
`local.ini` to the exact address you serve the app from. Then either build with

```ini
VITE_COUCH_URL=http://192.168.1.50:5984
VITE_COUCH_DB=bg3_party_planner
```

…or leave `VITE_COUCH_URL` empty and type the URL, database, username and
password into the app's storage dialog — they are saved in that browser's
localStorage, which keeps credentials out of the shipped bundle. **Anything with
a `VITE_` prefix is readable in the built JavaScript**, so if you do bake
credentials in, use a dedicated low-privilege CouchDB user.

---

## 8. Backups: exporting and importing JSON

Everything is JSON at every layer, so there are three levels of backup:

**1. From the app** — top bar **⭳ Export** writes the current party as
`<party-name>.json`; the ⭳ icon on a character sheet writes one character.
Both are re-importable with the matching Import buttons. The storage dialog's
**Download raw backup** dumps the entire active store.

**2. From the command line** (needs `COUCH_URL` / `COUCH_DB` / `COUCH_USER` /
`COUCH_PASSWORD` in `.env`):

```bash
npm run db:export
# ✔ 3 documents (2 parties) → backups/bg3_party_planner-2026-08-07-14-05-11.json

npm run db:export -- backups/before-refactor.json

npm run db:import -- backups/before-refactor.json            # upsert
npm run db:import -- backups/before-refactor.json --replace  # wipe, then restore
```

`db:import` also accepts a party file exported from the app, or a full local-store
dump — handy for seeding a fresh server from your browser data.

`backups/` is git-ignored.

**3. Straight from CouchDB** — no tooling required:

```bash
curl -u bg3admin:pw \
  "http://<unraid-ip>:5984/bg3_party_planner/_all_docs?include_docs=true" \
  > backup.json
```

For a file-level backup, snapshot `/mnt/user/appdata/bg3-couchdb/data` with the
container stopped, or add it to your unRAID Appdata Backup schedule.

---

## 9. Hosting the built app on unRAID (optional)

`docker/full-stack/docker-compose.yml` builds the app into an nginx image and
runs it next to CouchDB on one Docker network.

```bash
# on a machine with the repo and Docker (your dev container works — it uses the host daemon)
cd docker/full-stack
cp ../couchdb/.env.example .env     # set COUCHDB_PASSWORD
docker compose up -d --build
```

- App: `http://<unraid-ip>:8123` (change `APP_PORT` in `.env`)
- nginx proxies `/db` → `couchdb:5984`, so the browser is always same-origin and
  CouchDB needs no CORS configuration and no published port.
- The image is built with `VITE_DEFAULT_STORAGE=couch`, so it opens in Server mode.

If you already run a reverse proxy (SWAG, Nginx Proxy Manager, Traefik), point it
at the `app` container instead of publishing 8123.

Simplest alternative: run **Build (production)** and copy `dist/` into any static
file share — but then use the CORS route from section 7, option 2.

---

## 10. Troubleshooting

**Dev server starts but the page is blank / 404s on `/data/…`**
The JSON must be in `public/data/`, not `src/data/`. `src/data/` holds only the
two loader modules.

**`Cannot reach CouchDB at /db`**
The Vite proxy target is wrong or the container is down. Check `COUCH_TARGET` in
`.env`, restart the dev server, and confirm `curl http://<unraid-ip>:5984/` works
from the same machine.

**`401 unauthorized`**
Wrong CouchDB user/password. In proxy mode set `COUCH_USER`/`COUCH_PASSWORD`; in
direct mode set `VITE_COUCH_USER`/`VITE_COUCH_PASSWORD` or type them into the
storage dialog. Remember that `COUCHDB_PASSWORD` in the compose file is only read
while the data volume is empty — to change it later, do it in Fauxton.

**Browser console: `blocked by CORS policy`**
You are connecting directly instead of through a proxy. Confirm `local.ini` is
really mounted (`docker exec bg3-couchdb cat /opt/couchdb/etc/local.d/local.ini`),
that `enable_cors = true`, and restart the container.

**Port 5173 already in use**
`strictPort: true` makes Vite fail rather than silently move. Stop the other dev
server, or change the port in `vite.config.js` (and in `forwardPorts` and the
Simple Browser task URL).

**Simple Browser opens before Vite is ready**
Reload the tab. The task waits for Vite's *"ready in…"* line; a very slow first
start can outrun it.

**Dev container build fails on the Docker feature**
`moby: false` in `devcontainer.json` is required on Debian trixie — keep it.

**ESLint/Prettier not running**
Trust the workspace, install the recommended extensions, and make sure
`npm install` finished (both are devDependencies).

**Changes aren't saving**
Look at the storage chip. Red dot + banner means the store is unreachable; the
app intentionally refuses to write in that state so it can't clobber your data.
