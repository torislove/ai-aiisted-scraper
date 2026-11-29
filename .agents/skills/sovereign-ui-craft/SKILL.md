---
name: sovereign-ui-craft
description: React/Vite editing guardrails for client/, master/, admin/, and shared/. Prevents Vite Fast Refresh invalidation, Windows case-insensitive module collisions, 500-line violations, Client/Master prop drift, and theme regressions. Use before editing any JSX, React hook, or UI module.
---

# Sovereign UI Craft (React + Vite Editing Playbook)

Follow these rules whenever creating, splitting, or editing UI files in `client/`, `master/`, `admin/`, or `shared/`.

## 1. React Fast Refresh & Windows Case-Safety Rule
- **Pure Component Modules (`.jsx`)**: A `.jsx` file that exports React components MUST ONLY export React components — never export hooks (`useExtension`), context objects (`ExtensionContext`), constants (`DEFAULT_...`), or helper functions (`cx`, `formatNumber`, `compactDate`) from the same `.jsx` file.
- **Distinct State/Helper Filenames (Windows Guard)**: Because Windows resolves paths case-insensitively and Vite resolves `.js` before `.jsx`, NEVER place `fooContext.js` in the same directory as `FooContext.jsx` when consumers import `./FooContext` without an extension.
  - Use distinct module names:
    - `ExtensionContext.jsx` (provider component) + `extensionState.js` (`createContext`, `useExtension`, defaults)
    - `ui.jsx` (UI components) + `uiFormatters.js` (`cx`, `formatNumber`, `formatDuration`, `relativeTime`, `compactDate`)

## 2. The 500-Line Hard Ceiling (`scripts/check-lines.mjs`)
Before editing any file in `shared/`, `client/src/`, or `master/src/`, check its line count first. If it is `>= 440` lines, split a cohesive helper/component BEFORE adding new code:
- High-pressure watch list: `deviceRamEngine.js`, `client/src/v2/CommandCenter.jsx`, `shared/data/searchNormalize.js`, `shared/pages/FoldersVaultPage.jsx`, `client/src/v2/LoginV2.jsx`, `shared/search/OmniSearchBar.jsx`, `client/src/v2/ui.jsx`, `master/src/v2/CommandCenter.jsx`, `client/src/v2/api.js`.
- Extraction pattern: move pure data tables into `data/*.js`, formatting/transforms into `utils/*.js`, hooks into `hooks/use*.js`, and sub-panes into `components/*/*.jsx`.

## 3. Client ↔ Master Parity Checklist
Many files in `master/src/v2/` are **1-line re-exports** from `client/src/v2/` (e.g., `CockpitDossierDrawer.jsx`, `MissionCompleteDrawer.jsx`, `LeadsTableView.jsx`, `useLeadsVault.js`, `ui.jsx`), while `master/src/v2/CommandCenter.jsx`, `master/src/v2/api.js`, `master/src/v2/hooks/useMasterStream.js`, and `MasterOmniSearchBar.jsx` are standalone.
Whenever changing props or handlers on shared drawers/tables/hooks:
1. Check ALL consumers in BOTH `client/src/v2/` AND `master/src/v2/`.
2. Ensure prop names match identically (`onDeepEnrich`, `onSaveToFolder`, `MissionCompleteDrawer` props, filter states like `whatsAppOnly` and `dmOnly`).
3. Keep `API_URL` / `apiConfig.js` usage universal — never add raw `fetch('/api/...')` or hardcoded `localhost` URLs.

## 4. Liquid Pearl Theme & Zero-Indigo Rule
- Zero `indigo-*` or `violet-*` Tailwind utility classes anywhere in `.js`/`.jsx` (`node scripts/check-parity.mjs`).
- Palette accents: Pearl `#faf9f6`, Gold `#d97706`/`#f59e0b`, Sapphire `#0284c7`, Emerald `#10b981`, Rose `#e11d48`.

## 5. Fast Edit Verification
After UI edits, run:
```powershell
node scripts/check-lines.mjs; node scripts/check-parity.mjs
npm run build --prefix client; npm run build --prefix master; npm run build --prefix admin
```
