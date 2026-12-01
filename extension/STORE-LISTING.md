# Chrome Web Store submission pack

Everything below is written to be pasted straight into the Chrome Web Store
Developer Dashboard. It is the replacement for the old "download a ZIP and use
Developer mode" flow, which is not a distribution channel.

---

## 0. Official Store Identifiers (Microsoft Edge Add-ons)

- **Product ID:** `dfab289c-6f96-484c-814f-6c4be2d2ab93`
- **Store ID:** `0RDCKFNCZHD2`
- **CRX ID:** `gcmknikiliglejekhghkdplkjgkjjkdm`
- **Edge Store Direct URL (Upon Publication):** `https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm`
- **Public Key:** `MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAhuKENRbqQHFmXzdoJm3kct2xfuvXocHflcFrygH2ZWouvHc5x9z52eCfx7riClZcCB1TnchD9acLi5f6l6GO17o3GavR9xVgDftlcefoE7hPP3HGFJmyu1oL6e1uYyvn+0gL7oC4/8OlLjloDrZfXDGo2fLl4IXLpTXR7JZKN6EEGEbPJIpw8MTRY6AlNVR251qOH98Oa/joXP/7x/CvqPdsDmNLvaNIrA/XFpqQPCM03owzKGInDLGiMy8elIbQRshXUbqAc5uDqYawcSj0RQjc+s4GlpRnJjbIZyN8aphp9kzkrlBD/4bo0zXdqa28UyMy33wpS0oow8SKrqULuwIDAQAB`

---

## 1. Single purpose statement

> **Scraper.co.in Web Accelerator connects exclusively to your Client and Master Command Center Cockpits to report local PC hardware telemetry and accelerate server-authorized tasks using your browser's own resources.**

This must be one sentence. The store rejects listings whose purpose spans
several unrelated features.

---

## 2. Permission justifications

| Permission | Why it is needed | What it does **not** do |
|---|---|---|
| `storage` | Remembers workspace pairing state, relay counter, and current server-adopted policy envelope across browser restarts. | Does not store page content, history, or personal data. |
| `alarms` | Keeps a 30-second heartbeat alive so the server policy & Cockpit status stay synced while MV3 workers sleep. | Does not wake the browser for advertising or analytics. |
| `scripting` | Reads DOM output from the isolated offscreen document or background tab explicitly requested for a server-signed Cockpit task. | Cannot touch active user tabs or external websites outside Cockpit workflows. |
| `system.memory` / `system.cpu` | Detects RAM capacity, available RAM, CPU cores, and live CPU load % to drive the Cockpit Right-Side Live Task Manager and lane scaler. | Does not read user files or background processes. |
| `host_permissions` | Restricted strictly to first-party Scraper.co.in Client/Master origins and API hosts. Zero third-party domains are hardcoded in the manifest. | Cannot access arbitrary third-party websites unless user opts in via `optional_host_permissions`. |

`optional_host_permissions: https://*/*` exists solely when a user grants opt-in acceleration inside the Cockpit (`chrome.permissions.request`). It is never requested automatically.

---

## 3. Remote code declaration

> **No remote code.** All JavaScript is bundled in the uploaded package. The
> extension never loads scripts from a server, never uses `eval`, and never
> injects a remote bundle. The server sends only URLs and signed ticket ids;
> the extension returns raw response bytes.

This is the single most common rejection reason for scraper-adjacent
extensions, so it is stated explicitly in the listing too.

---

## 4. Data usage disclosure (dashboard checkboxes)

| Category | Answer | Note |
|---|---|---|
| Personally identifiable information | **No** | The extension never reads names, emails or accounts. |
| Health information | No | |
| Financial and payment information | No | |
| Authentication information | No | It never reads cookies for third-party sites (`credentials: 'omit'`). |
| Personal communications | No | |
| Location | No | The user's IP is used by the remote site, as with any browser request; the extension does not collect or transmit geolocation. |
| Web history | **No** | It does not read the user's tab list, URLs or history. |
| User activity | No | |
| Website content | **Yes — limited** | It returns the raw HTML of pages the server requests, which is the extension's entire purpose. This is disclosed. |

Certify all three required statements: not sold to third parties, not used for
unrelated purposes, not used for creditworthiness.

---

## 5. Store listing copy

**Name (45 char max):**
`Scraper.co.in — RAM Turbo`

**Short description (132 char max):**
`Find local business leads faster. Scraper.co.in reads public directory pages through your own connection. No passwords, no history.`

**Detailed description:**

```
RAM Turbo is the optional browser companion for Scraper.co.in, a local business
lead finder covering 11 countries.

WHAT IT DOES
Scraper.co.in searches public business directories, map listings and search
results to build a clean list of local businesses with phone numbers. Most of
that work runs on our servers. RAM Turbo lets those servers read the pages
through your own internet connection instead of a shared datacenter, which
means fewer blocks and faster results for you.

WHAT IT NEVER DOES
• It does not read your other tabs, your browsing history, or your passwords.
• It does not see your logins. Every request is made with credentials omitted.
• It does not collect personal data, and it does not send anything to third
  parties.
• It does not run in the background for advertising. It wakes on a 30-second
  heartbeat and on the pages you search.

HOW IT WORKS
1. You search in Scraper.co.in.
2. Our server decides which public page to read and issues a short-lived,
   signed ticket — valid for 30 seconds and usable once.
3. The extension fetches that page from your browser.
4. Our server reads the page. All parsers, selectors and geo data stay on the
   server; the extension contains none of them.

WHY IT ASKS FOR SITE ACCESS
The permission list is the exact set of public directories and map sites our
engines read: search engines, Google Maps for 11 countries, JustDial,
IndiaMART, Yelp, Yellow Pages, Cylex, FreeIndex, Golden Pages, Trustpilot,
WeddingWire, WeddingBazaar, Mandap, OpenStreetMap and Wikidata.

You can remove the extension at any time and Scraper.co.in keeps working
through our servers.
```

**Category:** Productivity
**Language:** English

---

## 6. Screenshots to upload (1280×800)

1. Command Center with the RAM Turbo card in the **connected** state.
2. The popup showing `16 GB · 8 cores`, `CONNECTED`, and the page counter.
3. A live leads table with phone badges (redact numbers).
4. The permission dialog as Chrome renders it (blur personal details).
5. The "what it never does" card from the landing page.

Promotional tile: 440×280, emerald pin on white, wordmark "Scraper.co.in".

---

## 7. Review notes (paste into "Notes for the reviewer")

```
Test account: review@scraper.co.in / (password supplied in the reviewer field)

1. Sign in at https://app.scraper.co.in
2. Install the extension.
3. Reload the page. The header pill changes to "RAM TURBO · 0".
4. Search "Photographers in Troy" with country US.
5. The popup's "PAGES RELAYED" counter increases, and leads appear.

The extension performs plain HTTP fetches and, for JavaScript-rendered
directories, opens one hidden tab that it closes immediately. It returns
document.documentElement.outerHTML to our server, which parses it. No selectors
or parsing logic exist in the package.

Source of truth for permissions: manifest.json in the uploaded zip.
Privacy policy: https://scraper.co.in/privacy
```

---

## 8. Pre-submission checklist

- [ ] `manifest.json` version bumped (`1.1.0`)
- [ ] Icons present at 16 / 32 / 48 / 128
- [ ] `node scripts/verify/relay-hub.cjs` passes
- [ ] `npm run build` clean in `client` and `master`
- [ ] Privacy policy mentions the extension and its data handling
- [ ] Screenshots captured at 1280×800
- [ ] `VITE_EXTENSION_STORE_URL` set in the web build after approval
- [ ] `EXTENSION_STORE_URL` set on the server so `/extension-status` returns it
- [ ] `EXTENSION_RELAY_SECRET` set in production (not the dev fallback)
- [ ] ZIP endpoint demoted to developer-only; no user-facing ZIP copy remains

---

## 9. What happens after approval

1. Copy the store URL.
2. Set `VITE_EXTENSION_STORE_URL` in `client/.env` and `master/.env`, rebuild.
3. Set `EXTENSION_STORE_URL` in the server environment / `k8s/configmap.yaml`.
4. The landing page, Command Center card and 428 error all switch to
   "Add to Chrome" automatically. No code change.
