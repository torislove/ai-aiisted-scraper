# Agent Rules & Repository Directives

## 1. Git Policy: Strict No-Push Rule
- **NEVER** execute `git push` (or any command pushing commits or tags to a remote repository) automatically, silently, or as part of any task list.
- Keep all version control actions strictly **local** (`git add` and `git commit` are permitted for creating safe checkpoints).
- Remote pushes may ONLY be performed when the user explicitly commands: *"push the code"* in that specific turn.

## 2. Line Count and Quality Constraints
- Every JavaScript/JSX file in `shared/`, `client/src/`, and `master/src/` must remain **<= 500 lines** at all times (`node scripts/check-lines.mjs`).
- Zero forbidden Tailwind indigo/violet classes allowed in `client` or `master` (`node scripts/check-parity.mjs`).
- Production builds must always succeed cleanly (`npm run build --prefix client`, `npm run build --prefix master`, `npm run build --prefix admin`).

## 3. Strict Localhost vs Deployment Separation
- Keep **deployed cloud code (`server/`, `client/`, `master/`, `admin/`)** and **localhost System-RAM worker code (`local-engine/`, `scripts/start-local-engine.js`)** completely separate — `server/` must NEVER import `local-engine/` or assume >512 MB cloud RAM.
- Follow `.agents/skills/localhost-vs-deployment-isolation/SKILL.md` whenever editing scraping hardware profiles, `dev.js`, or server lead ingestion (`/api/local-uplink/*`). Only final clean leads transfer from `local-engine` to the server.
- Localhost restarts (`node dev.js`) must always resume interrupted sweeps (`stopReason: 'server_restarted'`) from exact uncompleted zone indices instead of starting a fresh scrape.
