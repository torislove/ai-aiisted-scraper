# Agent Rules & Repository Directives

## 1. Git Policy: Strict No-Push Rule
- **NEVER** execute `git push` (or any command pushing commits or tags to a remote repository) automatically, silently, or as part of any task list.
- Keep all version control actions strictly **local** (`git add` and `git commit` are permitted for creating safe checkpoints).
- Remote pushes may ONLY be performed when the user explicitly commands: *"push the code"* in that specific turn.

## 2. Line Count and Quality Constraints
- Every JavaScript/JSX file in `shared/`, `client/src/`, and `master/src/` must remain **<= 500 lines** at all times (`node scripts/check-lines.mjs`).
- Zero forbidden Tailwind indigo/violet classes allowed in `client` or `master` (`node scripts/check-parity.mjs`).
- Production builds must always succeed cleanly (`npm run build --prefix client`, `npm run build --prefix master`, `npm run build --prefix admin`).
