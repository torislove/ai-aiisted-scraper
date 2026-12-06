# Scraper — complete product revamp blueprint

Prepared 5 December 2026 for review. **This is a design and implementation plan, not a claim that the whole revamp is finished.** It covers Client, Master, Admin, local development, and the shared pages. No scraping algorithm, zone split, local worker, RAM profile, or lead collection flow is proposed for alteration.

## 1. The experience we are building

The product should feel calm, fast, and unmistakably Scraper. A new user should know what to do immediately: **enter a business category and location → see the live run → keep the results → export or connect them**. Every important button must say what it does, have a real destination or server action, and show progress, success, failure, and permission states.

Desktop screens use one viewport. A panel may scroll within that screen for long lead lists, code, or logs. Mobile uses natural vertical scrolling and full-width touch targets. “Single screen” must not force 8-pixel labels or hide actions at 1280×720.

### Visual language

| Element | Decision | Why |
| --- | --- | --- |
| Brand | Use the actual Scraper pin and wordmark throughout; one logo treatment in headers and a compact pin in the workspace. | The current pages mix the real mark with generic letter icons. |
| Color | Ink text, warm amber primary actions, teal for connected/success, quiet neutrals for surfaces. Red only for destructive or failed states. | Makes priority and status readable without a rainbow of cards. |
| Type | Strong 26–44 px headline, 15–18 px section titles, 12–14 px controls and help, 11 px minimum for dense secondary labels. | Current API/CRM styles contain 7–10 px text. |
| Depth | One subtle glass layer for a main action or overlay, physical inset highlight on primary buttons, restrained shadows. | Gives the requested tactile feel while keeping lead data easy to read. |
| Icons | Lucide actions and recognizable provider identities; text always accompanies a critical icon. | Users must not guess what a small glyph means. |
| Motion | Short fade/translate for panels and state changes; progress animation only while work advances. Reduced-motion support. | Motion should explain work, not delay or distract from it. |

### Motion storyboard

| Trigger | Animation | Duration and fallback |
| --- | --- | --- |
| Landing opens | Headline, search, then supporting actions enter in sequence. | 160–300 ms, opacity/transform only; immediate with reduced motion. |
| Search suggestion chosen | Fill input and briefly emphasize parsed category and location. | 160 ms; no auto-run. |
| Search starts | Button becomes a clear “Opening Command Center” state, then route changes. | No decorative waiting after navigation. |
| Zone completes | Progress bar advances and count updates; latest zone appears. | 200–350 ms; no false progress interpolation. |
| New lead saved | One row highlights briefly, then joins the table. | 300–500 ms; no animation for bulk restore. |
| Help opens | Point to the actual target and show a small guide card. | 180 ms; card overlays instead of pushing leads down. |
| Save/copy/export/test/send | Button changes to busy, then success or error with a next action. | Feedback persists long enough to read; no endless shimmer. |

## 2. Information architecture and component contract

### Search landing `/`

**Why change it:** the old header and eight equal tool tiles competed with the one action a new user needs. The header also exposed a direct Cockpit button, which the user asked to remove; the Command Center should open from a search or a saved run.

| Component | Visible content and behavior | States to design |
| --- | --- | --- |
| Header | Scraper brand; simple Search, Folders, Share, CRM, API and Pricing access appropriate to screen size; account and edition controls. No Cockpit item. | Signed out, signed in, server reconnecting, mobile menu. |
| Hero | One honest headline explaining local business search; primary CTA is the search bar. No unmeasured “every contact” or accuracy claim. | First visit, returning user. |
| Search field | Country, category and location in one clear input, with parsed intent and correction feedback. Example chips fill the field. Pressing search opens `/command` using the current edition. | Empty, typing, suggestion, invalid location, loading, auth/credit requirement. |
| Five-country selector | IN, US, GB, AU, AE with readable labels; changing country adjusts examples and terminology. | Selected, hovered/focused, unavailable by Admin policy. |
| Four next-step buttons | Saved leads, Share contacts, Connect a CRM, Build with the API. A separate More tools overlay holds secondary pages. | Signed-out redirect and return path, unavailable permissions. |
| “How it works” | One concise explanation of category, location, zones, saved results, sharing, Client vs Master. | Open/close by button and Escape; no unexpected navigation. |

**Landing acceptance:** 1440×900 and 1280×720 show hero, search, country choice, examples and four actions without page scroll; 390×844 shows a full-width search action and no horizontal scroll. Navigation does not start a scrape. Keyboard focus and screen-reader names are usable.

### Command Center `/command`

**Why change it:** users have reported disappearing leads, a Stop button after completion, a crash-like appearance, and uncertainty about zones. This screen needs to show the truth of the run with the results attached to it.

| Component | What it must explain and do |
| --- | --- |
| Header | Brand, current account/edition and connection state. No Home or Back controls. “New Search” goes to landing. Workspace tools open their own pages. |
| Current mission | Search category, location, country, Client/Master scope and lead target. Stop appears only for active work and means pause/save. |
| Zone progress | Completed/configured zones, current zone, active/paused/completed/error state, and a clear Resume action only for unfinished runs. Explain that zones are geographic work units; percentage means configured work completed, not market accuracy. |
| Saved lead summary | Lead count, phone, WhatsApp, email and website counts derived from saved records. Counts update with real data. |
| Results table | Business name, actual business category, source, zone/location, contact fields, age/status. Filters change the visible result set. Inspect opens the dossier without losing the table. |
| Export row | “Export visible CSV,” row count, vCard, Sheets behavior and private page action. Explain the exact selection and format before download. |
| Saved runs | Current and earlier runs, including background progress after a new search. Opening restores the correct leads and zone state. |
| Guide | First-time compact tour anchored to live controls; later “How this works” button. Explain New Search, progress, filters, export, publish, CRM, API and credits. |
| Completion panel | Saved count, remaining credits and plan link. Never show Stop for a completed run. |

**Command Center acceptance:** an active run remains server-side when leaving the page; a second search does not erase the first; returning restores the right folder and leads; Stop/Resume/Complete actions match server state; CSV downloads the rows and columns displayed; offline and restart states do not look like an application crash. No live scrape is needed during visual-only review.

### Folders `/folders`

**Why change it:** saved results are the user's durable work and the bridge to export, share and CRM.

- Each card shows title, category, location, country, created date, lead count and real run state.
- Primary action is Open results. Unfinished work offers Resume; completed work offers Export CSV, vCard, Publish and Send to CRM.
- Folder detail explains CSV columns and the difference between exporting the whole folder and visible filtered leads.
- Delete names the folder and requires confirmation. Empty, loading and failed-load states offer an obvious recovery action.

### Private contacts and sharing `/share`, `/contacts`, `/l/:slug`

**Why change it:** the owner must understand who can see a page before copying its link.

- Publish uses a short form: page title, optional brand/description, invited signed-in emails, expiry, optional PIN, CSV/Sheets and vCard permissions.
- Default is owner plus invited signed-in emails. The public directory toggle is off; if policy does not allow public listing, do not show a misleading toggle.
- After publication show the exact `contacts.scraper.co.in/l/...` link, who can open it, expiry, copy button and revoke button. Local development uses the equivalent local route.
- A visitor sees clear invite/login/PIN/expired/revoked states without leaking leads. The owner can see access and export settings.

### CRM Studio `/crm`

**Why change it:** logos alone do not make an integration understandable. The user needs a real, reversible setup path and visible delivery outcome.

| Screen | Components and actions | Server contract |
| --- | --- | --- |
| Connect | Provider card with logo and purpose; exact required credentials, destination URL, clear setup steps, optional advanced mapping; Save connection; saved connections; Test; Remove. | `GET /api/crm/connectors`, `GET/POST/DELETE /api/crm/connections`, `POST /api/crm/connections/:id/test`. |
| Send | Select an owned saved folder and a saved destination; show lead count; confirm external send; busy state and result. | `GET /api/folders`, `POST /api/crm/push`. |
| History | Delivery status, requested/delivered count, HTTP response, time, provider and error. Retry only if server semantics support safe retry. | `GET /api/crm/logs`. |

The catalog currently defines HubSpot, Salesforce, Zoho, Pipedrive, Freshsales, LeadSquared, Google Sheets webhook, Zapier/Make/n8n webhook, and custom webhook. Each provider needs an honest setup guide and actual field mapping. “Connected” means credentials were saved and a test succeeded, not merely that the provider was selected. External provider delivery must be tested with credentials supplied by the user; a local catalog response alone is not proof of delivery.

### Developer API `/api-docs`

**Why change it:** a wall of endpoint names and tiny code blocks is hard to build from. A developer needs an understandable action, a copy-ready request, and a real response.

| Component | Purpose and action |
| --- | --- |
| Action directory | Search or choose “Check key,” “Preview zones,” “Start Client search,” “Start Master search,” “Watch job,” “Export,” “Share,” “Send to CRM,” etc. Each button opens one focused guide. |
| Key page | Create one key with Client + Master scope when entitled; show the full secret once; list prefix, scope, credits, rate and revoke. Higher-volume access goes to Admin request/approval. |
| Endpoint guide | Plain-language purpose, who uses it, required fields, whether a credit is spent, one curl/Node/Python example and an illustrative response clearly labeled as such. |
| Live playground | Local/production selector, key field, method/path/body, Run/Cancel, actual HTTP status/body/stream, and errors that explain permissions, credits, invalid input or unreachable server. |
| Job flow | Search returns a job ID; poll or stream; pause/resume if allowed; export CSV/vCard/JSON; share or push through an owned connection. Ownership requirements appear beside the relevant buttons. |

The documented route set must match registered `/api/v1` handlers: health, suggest, zones, master labels and territories, Client/Master search, jobs list/detail/stop/resume/export, shares create/revoke, CRM push and SSE stream. The playground confirms before a credit-consuming search. Localhost must target the local server. Admin approves requested scope and limits; a self-created key cannot bypass plan entitlements. An API-key-owned job/folder is not automatically the same as an account-owned folder.

### Pricing, account and Admin

**Why change it:** limits and payment eligibility must be clear before a user invests in a search or integration.

- Pricing shows the signed-in plan, remaining scrape/API credits, what one successful scrape consumes and the next available purchase. New and older accounts follow server-enforced rules. After a completed scrape the user sees remaining credits and a clear plan button.
- Account/onboarding explains Client vs Master, saved runs, private sharing and API access in small contextual steps. The local login Skip option must preserve return navigation and not silently start a search.
- Admin shows API requests, assigned keys/scopes/credits/rates, payment rules, country configuration, sharing policy and connector configuration with audit and revoke actions. An approval must become visible in the user's key page.

## 3. Cross-page rules

1. **Five-country language:** display the correct local names for IN, US, GB, AU and AE in search, Master territories, zones, lead location and CSV. Display category labels from the taxonomy; retain raw scrape data and original source for audit. The UI may correct presentation labels without changing the scraper.
2. **One data definition:** use the same saved lead identity, business category, phone normalization, source, folder ID, job ID, country and quota fields across Command Center, Folders, CSV, contacts pages, CRM and API. Define CSV column order once and test it against downloaded files.
3. **Permissions:** owner, invited viewer, Admin and API-key-owned job are distinct. Server responses are authoritative; UI hides or explains unavailable actions but never invents access.
4. **Universal states:** each page has designed empty, loading, success, paused, completed, offline, permission denied, invalid input and failed-action states. A stale or reconnecting stream never erases saved leads.
5. **Accessibility:** every button works with keyboard, has a visible focus ring and a name; overlays trap focus appropriately and close with Escape; contrast is measured; reduced motion is supported.

## 4. Sequence, reason, and deliverables

| Stage | Work | Why this order | Evidence before calling it done |
| --- | --- | --- | --- |
| 0. Freeze and inventory | Record current routes, actions, server contracts, user data and existing edits; list what is already implemented versus only planned. | Prevents repeated cosmetic changes and protects scraping. | Route/action map and baseline screenshots for four viewport sizes. |
| 1. Design system | Finalize Scraper brand use, typography, colors, spacing, buttons, overlays, icons, motion and responsive shell. | Every page should look like one product. | Component gallery, keyboard/reduced-motion review. |
| 2. Search + Command Center | Build the search-first journey, run states, lead restore, background progress, CSV and actual guided tour. | This is the core value and the biggest reported pain. | Local navigation and saved-run scenarios, CSV inspection, 1280×720 and mobile visual pass. |
| 3. Folders + contacts | Connect durable results to export and signed-in private sharing. | Users need a trustworthy destination for their leads. | Owner/invite/expired/revoked checks and export file check. |
| 4. CRM | Finish the provider setup path, test, send and history, with correct mapping and errors. | Makes “connect everything” real. | Catalog contract test plus one actual configured provider or test webhook delivery. |
| 5. Developer API + Admin | Align every guide and live request with server routes, key scope, credits and Admin approval. | Developers should be able to build without guessing. | Local key create/health/revoke, documented examples, SSE, credit and ownership checks. |
| 6. Pricing/account + polish | Verify purchase gates for old/new accounts; finish onboarding and motion; measure speed. | Conversion copy must reflect actual entitlements. | Test-account payment state review, accessibility and performance results. |

## 5. Performance and release gates

- Keep landing code small and route-load heavy API/CRM/Folders/Command Center modules. Avoid loading every lead or connector log on entry. Use pagination/virtualization where records require it. No per-keystroke server reload of a CRM form.
- Measure the production build locally rather than promise “light speed”: target landing LCP under 2.5 s on a midrange device, local UI interaction under 200 ms, and no long task over 200 ms during the first interaction. Record real numbers and fix the measured bottleneck. Build size alone is not a speed measurement.
- Visual review at 1440×900, 1280×720, 390×844 and a small laptop height, plus keyboard-only and reduced-motion settings. Desktop page shell does not scroll; lists and code panels may. Mobile has no horizontal overflow.
- Repository gates: `node scripts/check-lines.mjs`, `node scripts/check-parity.mjs`, `npm run build --prefix client`, `npm run build --prefix master`, `npm run build --prefix admin`. No JavaScript/JSX file in the controlled folders exceeds 500 lines. No push without an explicit same-turn “push the code” instruction.
- Functional gates: local search navigation; two background runs; saved lead restore; Stop/Resume/completion; CSV content; private contact invite/expiry/revoke; CRM test/send/history; API key create/health/revoke and every endpoint example; payment restrictions for a new and an old account.

## 6. What is already changed, and what is still unproven

### Implementation update

The follow-up pass replaced the Contacts directory landing with an invitation link form. The page checks the link, then opens the private list on the current app. Contacts exports now enforce the publisher's data export setting for both CSV and JSON, and private downloads use private, uncached responses. Client and Master can reopen a different folder from the same Command Center route.

| Verification | Result |
| --- | --- |
| Client, Master and Admin production builds, parity, line limits | Passed |
| Client browser layout | Core routes fit desktop at 1440×900 and 1280×720. No horizontal overflow at 390×844. Search guide opened and dismissed with Escape. Private link form validated input and navigated at 390 px. |
| Master and Admin browser smoke check | Master landing, API health guide and Contacts entry, plus Admin sign-in, rendered at 1280 px without horizontal overflow. |
| Client production landing, local Chromium with HTTP cache disabled | Three LCP samples of 584, 640 and 520 ms. Longest observed task was 55 ms. This is a local desktop measurement. |
| Private Contacts integration | Owner and invited viewer allowed, other viewer denied, signed-out viewer required to sign in, directory listing excluded, export settings enforced, expired links rejected, PIN and revoke covered. |
| CRM integration | A local webhook received a test contact and a signed lead batch. Delivery history recorded the result. |
| API and payment integration | Key approval and claim, health, scope, quota, revocation, job results and CSV covered. Payment amount, signatures, activation and tenant isolation covered with fixtures. |
| Remaining live validation | Third-party CRM credentials and delivery, actual payment settlement, simultaneous real scrapes, and a separate lead accuracy benchmark. |

- Client, Master, and Admin use the shared Scraper pin on their principal headers. Search includes a glass mark and map-inspired background with a short entrance animation. The search guide and tool directory use native dialogs with keyboard dismissal.
- Both Command Centers share the guided controls and expandable lead summary. The selected session controls the displayed run, and pause requires a specific session. Folders refresh their run status and open the CRM review with the chosen folder selected.
- API examples and live output remain distinct. The playground checks its target, cancels an in-flight request when switching actions or environments, limits displayed stream output, and gives recovery hints for key, credit, scope, and rate errors.
- Verification covers the production builds, repository checks, API documentation parity for all 16 registered routes, and saved progress conversion. Real CRM deliveries, signed-in sharing, payment settlement, measured browser performance, and concurrent runs still require end-to-end evidence.

Design references used for navigation hierarchy, developer tooling, table controls and motion include [Linear](https://linear.app/now/behind-the-latest-design-refresh), [Stripe Workbench](https://stripe.com/blog/workbench-a-new-way-to-debug-monitor-and-grow-your-stripe-integration), [IBM Carbon](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines), and [web.dev](https://web.dev/articles/animations-guide).

### State before implementation approval

The workspace already contains a search-first landing, four action buttons, a floating Command Center guide, a fresh three-step CRM UI, a fresh API action directory and playground, more readable API/CRM typography, and a real brand pin on shared screens. This plan was written because those edits were happening without an agreed component-by-component target. The only code edit made in response to the latest correction is removal of the landing header's Cockpit navigation item; Master shares that navbar. **Further implementation should follow this reviewed blueprint.**

Earlier Client, Master and Admin production builds, line/parity checks, and local screenshots succeeded. The local API health route returned 401 without a key as expected, and the CRM catalog returned nine connectors. External CRM delivery, all API examples, payments for old/new accounts, two background runs, private sharing, and a full 390 px device review remain unproven. No claim of a complete working revamp should be made until those gates pass.
