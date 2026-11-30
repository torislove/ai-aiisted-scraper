# White Precision — UI/UX Design Specification

**Companion to:** [AUDIT_AND_REDESIGN_PLAN.md](./AUDIT_AND_REDESIGN_PLAN.md)
**Version:** 1.0 (proposal)
**Applies to:** `client/`, `master/`, `admin/`, `shared/` (Landing, Cockpit, Login, Admin)
**Landing exception:** the public landing page now uses the separate **Aurora dark-glass** variant (animated 3D hero + five-country rail). The workspace (cockpit, login, admin) remains White Precision. See [REVAMP_WALKTHROUGH.md](./REVAMP_WALKTHROUGH.md).

---

## 1. Design Intent

"White Precision" is a calm, high-contrast, data-dense workspace. The search is the only hero. Everything else is quiet: white surfaces, hairline borders, one ink accent, tabular numbers, and motion that only confirms a change.

**Three words:** precise, quiet, fast.

**What we are moving away from**

| Today | Why it feels off | White Precision |
|---|---|---|
| Pearl `#faf9f6` canvas + green radial gradients | Never actually white; three backgrounds per route | Pure `#FFFFFF` canvas, `#F7F9FC` only for inset panels |
| Gold 1.5px border on every card | Cream cast; everything shouts equally | `#E6EAF0` hairline; gold only for brand/live/focus |
| 8s gradient ring + 6.5s glass sweep | Decorative motion competes with typing | No ambient loops; 160ms purposeful panel enter |
| 22px radii everywhere | Bubbly, toy-like | 8 / 12 / 16 radius scale |
| 13.5px inline-styled rows | Inconsistent spacing and hierarchy | 14/12.5 type scale, 52px rows, 8px grid |
| Dashboard dump under the search | No focal point | One-line coverage deck, details on demand |

---

## 2. Tokens

Add a single `--ui-*` layer at the top of `shared/design/tokens.css` and let the old `--lp-*` names alias into it during migration. Do not add a fourth override file.

### 2.1 Color

```css
:root {
  /* Canvas & surfaces */
  --ui-canvas: #ffffff;
  --ui-surface: #ffffff;
  --ui-surface-subtle: #f7f9fc;   /* inset panels, table header */
  --ui-surface-hover: #f2f5f9;    /* row hover */
  --ui-surface-active: #eef2f7;   /* pressed / selected */

  /* Ink */
  --ui-ink: #0b1220;              /* headings, primary text */
  --ui-ink-2: #334155;            /* body */
  --ui-ink-3: #64748b;            /* secondary, 4.76:1 on white */
  --ui-ink-4: #94a3b8;            /* decorative/icons only, never body text */

  /* Lines */
  --ui-line: #e6eaf0;
  --ui-line-strong: #d3dae4;

  /* Accents */
  --ui-accent: #d97706;           /* brand + live + focus */
  --ui-accent-soft: #fffbeb;
  --ui-accent-line: #f3d9a4;
  --ui-success: #059669;          /* verified, phone found */
  --ui-success-soft: #ecfdf5;
  --ui-danger: #e11d48;           /* stop, destructive */
  --ui-danger-soft: #fff1f2;
  --ui-info: #0284c7;             /* locations, secondary data */
  --ui-info-soft: #f0f9ff;

  /* Elevation */
  --ui-shadow-1: 0 1px 2px rgba(16, 24, 40, .05);
  --ui-shadow-2: 0 4px 12px -2px rgba(16, 24, 40, .08);
  --ui-shadow-3: 0 16px 40px -12px rgba(16, 24, 40, .18);
  --ui-ring: 0 0 0 3px rgba(217, 119, 6, .16);
}
```

Rules:

- Body text never uses `--ui-ink-4`.
- Gold is not a surface tint. `--ui-accent-soft` is for a badge or a selected row, not for page backgrounds.
- One accent per component. A card does not get a gold border and a gold icon and a gold button.

### 2.2 Type

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `display-lg` | 44 / 50 | 700 | Landing hero (desktop) |
| `display-sm` | 32 / 40 | 700 | Landing hero (mobile) |
| `h1` | 28 / 36 | 700 | Page title |
| `h2` | 20 / 28 | 650 | Section title |
| `h3` | 16 / 24 | 650 | Card title |
| `body` | 14 / 22 | 450 | Default |
| `body-sm` | 13 / 20 | 450 | Tables, secondary |
| `label` | 12.5 / 18 | 600 | Form labels, chips |
| `micro` | 11 / 14 | 600 | Overline, keyboard hints, meta |
| `mono` | 11 / 14 | 500 | Coordinates, counts, IDs |

- Families: variable `Inter` (wght 400–700) + `JetBrains Mono` (500/600). Drop `Outfit`; remove the unloaded "Plus Jakarta Sans" reference.
- Headings `letter-spacing: -0.02em`; overlines `+0.08em` uppercase.
- All numeric telemetry uses `font-variant-numeric: tabular-nums`.
- Two font files max: variable Inter + a JetBrains Mono subset. Preconnect; `font-display: swap`.

### 2.3 Space, radius, motion

```css
:root {
  --ui-s1: 4px;  --ui-s2: 8px;  --ui-s3: 12px;
  --ui-s4: 16px; --ui-s5: 24px; --ui-s6: 32px; --ui-s7: 48px;

  --ui-r-sm: 8px;    /* chips, inputs */
  --ui-r-md: 12px;   /* cards, dropdown */
  --ui-r-lg: 16px;   /* panels, sheet */
  --ui-r-pill: 999px;

  --ui-ease: cubic-bezier(.22, 1, .36, 1);
  --ui-ease-sheet: cubic-bezier(.32, .72, 0, 1);
  --ui-t-micro: 90ms;
  --ui-t-enter: 160ms;
  --ui-t-sheet: 260ms;
  --ui-t-exit: 100ms;
}
```

Spacing follows a 4px grid. Section rhythm: 24px mobile, 32px tablet, 48px desktop.

---

## 3. Search Pod

### 3.1 Anatomy

```
<SearchPod>
  <CountryPicker />       36px ghost, flag 16 + code + chevron
  <Divider />             1px × 20px, --ui-line
  <SearchInput />         flex 1, 16px/600, placeholder --ui-ink-4
  <ClearButton />         44px hit area (icon 16)
  <KbdHint />             "/" only when empty and desktop
  <PrimaryAction />       40px, radius 10
  <SecondaryAction />     optional ghost export
</SearchPod>
```

### 3.2 Geometry

| Property | Desktop | Mobile (inline) |
|---|---|---|
| Height | 56px | 52px |
| Radius | 14px | 14px |
| Padding | 6px 8px 6px 12px | 4px 6px 4px 10px |
| Border | 1px `--ui-line` | 1px `--ui-line` |
| Shadow | `--ui-shadow-2` | `--ui-shadow-1` |
| Focus | 3px ring `--ui-ring` + border `--ui-accent-line` | Same |
| Gap | 8px | 8px |

The pod does not move, scale, or glow on hover. Only the border and ring change, over 90ms.

### 3.3 States

| State | Visual |
|---|---|
| Default | White, hairline, placeholder `Search category and city…` |
| Focus | Ring + amber-tinted border; no lift |
| Typing | Clear button appears; kbd hint hides |
| Valid | Subtle intent strip below: `🏥 hospitals` `📍 Hyderabad · 42 zones` |
| Invalid (sweep) | 2px danger left border + inline message below; input keeps focus |
| Scanning | CTA becomes `Halt sweep` (danger), input disabled, live dot in the pod |
| Disabled | `--ui-surface-subtle`, 60% opacity, no ring |

### 3.4 Intent strip (conditional, below pod)

- Only render when there is a parsed query, city, typo, or error.
- Height 28px, chips 24px, radius 8, 11.5px/600.
- Max one line desktop, wrap to two lines mobile; never push the page more than 56px.
- Chips: `Query` (gold soft), `Location` (info soft), `Strict match` (success soft), `Did you mean` (amber dashed), `N/M sub-categories` (ghost).
- No chips for country — the flag is already in the picker.

---

## 4. Suggestion Panel

### 4.1 Layout

```
width: min(720px, inputWidth)     min 420px on desktop
top: inputBottom + 8
radius: 12
border: 1px --ui-line
shadow: --ui-shadow-3
max-height: min(360px, 52vh)
```

The panel is anchored to the **input group**, not the whole pod. On screens < 480px it becomes the mobile sheet.

### 4.2 Sections

| Order | Section | Max rows | Row type |
|---|---|---:|---|
| 1 | Best match | 1 | The typed query, `↵ Search` on the right |
| 2 | Did you mean | 1 | Amber sparkles, corrected query |
| 3 | Categories | 4 | Icon tile, title, `subtitle · N leads` |
| 4 | Locations | 3 | Pin tile, `City, State`, `N zones · CC` |
| 5 | Recent | 5 | Clock tile, `query in city`, clear action |

- Headers: 11px/700 uppercase, `--ui-ink-3`, 8px padding, no background.
- If a section is empty, do not render its header.
- Total visible rows ≤ 8 before scrolling.

### 4.3 Row

```
grid-template-columns: 32px 1fr auto
height: 52px; padding: 0 12px; gap: 12px;
border-radius: 8px; (inset 4px from panel edges)
```

| Part | Spec |
|---|---|
| Icon tile | 32×32, radius 8, tinted by type (`gold-soft`, `info-soft`, `success-soft`, `subtle`) |
| Title | 14px/600 `--ui-ink`; matched prefix bold, remainder 500 |
| Subtitle | 12px/500 `--ui-ink-3`; one line, ellipsis |
| Right meta | `Instant` pill (success), flag 14, `↵` hint on active row |
| Hover | `--ui-surface-hover`, 90ms |
| Active (keyboard) | `--ui-surface-hover` + 2px inset left bar `--ui-accent` |
| Pressed | `--ui-surface-active`, icon scale 1.04 |
| Focus-visible | 2px ring `--ui-accent` inside the row |

Rows are `<button role="option">`, not `<div>`.

### 4.4 Footer

- 40px, top hairline, 11px text.
- Left: `↑↓ Navigate` · `↵ Select` · `esc Close`
- Right: `Press / to focus` (desktop only).
- On mobile, footer is replaced by the sticky CTA.

### 4.5 States

| State | Behavior |
|---|---|
| Loading | Show 3 skeleton rows only if the request exceeds 150ms; no spinner flash |
| Empty | `No matches for "xyz"` + 3 suggested chips; keep the typed row |
| Error | `Suggestions unavailable` + `Press Enter to sweep anyway` + Retry |
| Offline | Same as error; recents still shown |
| Recents (empty input) | Recent section + `Popular in {country}` chips |
| Max height | Internal scroll; sticky section headers optional |

### 4.6 Motion

| Event | Animation |
|---|---|
| Open | opacity 0→1, translateY(-6px)→0, scale(.985)→1, 160ms `--ui-ease` |
| Rows | opacity 0→1, translateY(4px)→0, stagger 16ms, max 8 rows |
| Active change | background 90ms; left bar scaleY 0→1 90ms |
| Close | opacity 1→0, translateY(-4px), 100ms `ease-in` |
| Reduced motion | All durations 0.01ms, no transform |

Use `AnimatePresence` only for the panel/sheet. Do not wrap every row in a motion component.

---

## 5. Mobile Search Sheet

### 5.1 Structure

```
<Sheet role="dialog" aria-modal="true">
  <TopBar> back 44 · country pill · input 44 · Cancel </TopBar>
  <Body>
    [query empty]  Recent chips → Popular in {country} → Category grid
    [query ≥ 2]    Result list (same row spec)
    [loading]      skeleton rows
    [empty]        no-match + chips
  </Body>
  <BottomBar> full-width CTA 52 </BottomBar>
</Sheet>
```

### 5.2 Geometry & behavior

- Full screen, `100dvh`, white, `padding-top: env(safe-area-inset-top)`, bottom `env(safe-area-inset-bottom)`.
- Top bar 56px, sticky; 1px bottom hairline; no shadow.
- Input 44px, radius 12, `--ui-surface-subtle` background, 16px font (prevents iOS zoom).
- Body scrolls; bottom bar is `position: sticky` with white background and top hairline.
- `visualViewport` listener updates a `--vvh` variable so the CTA stays above the keyboard.
- Body scroll lock via `overscroll-behavior: contain` + `position: fixed` on `body` with scroll restoration.
- Focus trap; background `inert`; `Esc` and back button close; focus returns to the trigger.
- Swipe-down-to-close is optional; do not block the input for it.

### 5.3 Motion

| Event | Animation |
|---|---|
| Backdrop | opacity 0→1, 180ms |
| Sheet | translateY(24px)→0 + opacity 0→1, 260ms `--ui-ease-sheet` |
| Close | reverse, 200ms |
| Keyboard open | height/translate adjust, no animation (avoid jank) |

---

## 6. Below-Search Deck (Hero)

### 6.1 Desktop

```
┌──────────────────────────────────────────────────────────────┐
│ 🇮🇳 Hyderabad · 42 zones · 61 km²     Smart ▾     Inspect → │
└──────────────────────────────────────────────────────────────┘
```

- 44px high, white, hairline, radius 12, `--ui-shadow-1`.
- Left: flag 16, city 13/650, meta 12/`--ui-ink-3`.
- Right: segmented `Smart | All` (28px height) + ghost `Inspect` button.
- Clicking `Inspect` opens the existing zones drawer (keep all functionality).
- The 5-market rail sits below at 56px: flag 20 + country code + name, selected = 2px amber underline, not a gold card.

### 6.2 Mobile

```
🇮🇳 Hyderabad · 42 zones            [Edit]
```

- One row, 48px, tap opens the drawer.
- No horizontal chip scroll under the search.

### 6.3 Landing

- Pod → coverage deck (optional) → 5-market rail → "Popular searches" chips.
- Move the live-proof section below the fold; the hero must be one message and one control.

---

## 7. Cockpit Results

| Element | Spec |
|---|---|
| Mission bar | 40px, white, hairline; query/city 13/650; `New search` ghost, `Stop` danger, `Export` ghost |
| Stat tiles | White, radius 12, 1px line, 16px padding; value 24/700 tabular; label 11/600 uppercase; delta 11 |
| Table header | `--ui-surface-subtle`, 11/700 uppercase, 40px |
| Table row | 44px, hover `--ui-surface-hover`, selected 2px amber left bar |
| Mobile lead card | 16px padding, radius 12, 44px actions, phone primary, WhatsApp secondary |
| Dossier drawer | White, 420px, radius 0 (edge), sections 20px apart, sticky action strip |

Remove gold gradients from stat tiles and rows. Color is reserved for data state: emerald = phone verified, amber = live/new, rose = missing.

---

## 8. Component Contracts

### 8.1 Search API (target props)

```jsx
<OmniSearchBar
  value={{ query, city, country }}
  onChange={({ query, city, country }) => {}}
  onSweep={({ query, city, country, subcategories, locationMeta }) => {}}
  scanning={false}
  onExport={null}
  edition="client"           // 'client' | 'master'
  variant="inline"           // 'inline' | 'hero'
  labels={{ cta: 'Sweep leads', placeholder: '…' }}
/>
```

- The component owns input text, open state, suggestions, recents, and keyboard index.
- The parent owns query/city/country and the sweep lifecycle.
- No `fetch` inside presentation components; `useOmniSearch` receives a `suggest` function.

### 8.2 `useOmniSearch` return shape

```js
{
  input, setInput,
  open, setOpen,
  groups,            // [{ id, label, items }]
  activeIndex,
  setActiveIndex,
  onKeyDown,
  select(item),      // fills + closes
  loading, error,
  recents, clearRecents
}
```

### 8.3 `suggestionGroups` input/output

```js
buildGroups({
  typed, city, country, backend, recents, limit = 8
}) => [
  { id: 'best', items: [...] },
  { id: 'correction', items: [...] },
  { id: 'categories', items: [...] },
  { id: 'locations', items: [...] },
  { id: 'recent', items: [...] }
]
```

Pure function, no React, unit-tested.

---

## 9. Accessibility Checklist

- [ ] Input: `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-autocomplete="list"`, `aria-activedescendant`.
- [ ] List: `role="listbox"`, `aria-label="Search suggestions"`.
- [ ] Rows: `role="option"`, `aria-selected`, `tabIndex={-1}`.
- [ ] `aria-live="polite"` announces `{n} suggestions`.
- [ ] `Home`/`End`/`PageUp`/`PageDown` supported; active row scrolls into view.
- [ ] `Esc` closes and returns focus; `Enter` selects; `Cmd/Ctrl+Enter` sweeps.
- [ ] IME composition does not trigger a sweep.
- [ ] Mobile sheet: focus trap, `inert` background, restore focus.
- [ ] 44×44 minimum targets; 8px spacing between targets.
- [ ] Text contrast ≥ 4.5:1; icons ≥ 3:1.
- [ ] `prefers-reduced-motion` disables transforms and ambient loops.
- [ ] No keyboard trap in the country picker; it is a real `<button>` + listbox.

---

## 10. Copy Deck

| Context | Copy |
|---|---|
| Placeholder desktop | `Search category and city…` |
| Placeholder mobile | `Search category & city…` |
| CTA | `Sweep leads` |
| Scanning CTA | `Halt sweep` |
| Panel header | `Suggestions` |
| Best match hint | `Search exact` |
| Correction | `Did you mean:` |
| Empty | `No matches for "{q}". Try one of these:` |
| Error | `Suggestions unavailable. Press Enter to sweep anyway.` |
| Footer | `↑↓ Navigate · ↵ Select · esc Close` |
| Mobile popular | `Popular in {country}` |
| Coverage | `{city} · {n} zones · {area} km²` |
| Zones action | `Inspect zones` |
| Invalid | `Enter a business category and city.` |
| Missing city | `Add a city, e.g. "Hospitals in Hyderabad".` |

Avoid: "Instant Suggestions", "Search page", "Smart" without explanation, exclamation marks, and all-caps CTAs.

---

## 11. Do / Don't

| Do | Don't |
|---|---|
| Use one white canvas | Use pearl, cream, or green radial gradients |
| Use hairlines for separation | Use 1.5px gold borders on every card |
| Animate opacity/transform | Animate height/width on the hot path |
| Reserve color for state | Color every icon and badge |
| Keep 8 rows max | Dump 20 suggestions into a 340px panel |
| Anchor the panel to the input | Span the panel across the pod and CTA |
| Use 14/12.5 type | Use 10–11px body text |
| Keep 44px targets | Use 22px icon buttons on touch |
| Test with keyboard only | Rely on mouse hover states |
| Respect reduced motion | Run infinite decorative loops |

---

## 12. Migration Notes (Client / Master Parity)

- `master/src/v2/components/MasterOmniSearchBar.jsx` is a 463-line fork. Delete it and render the shared bar with `edition="master"`, `labels` for district terminology, and the master suggest function.
- Keep `master`-specific behavior in props, never in copied JSX.
- When changing search props, check both `client/src/v2/CommandCenter.jsx` and `master/src/v2/CommandCenter.jsx` (the shared-bar parity checklist).
- Do not create `FooContext.js` next to `FooContext.jsx` on Windows; use `extensionState.js` / `uiFormatters.js` naming.
- Keep every JS/JSX file ≤ 500 lines; the search rewrite must land as multiple small files, not one 900-line component.
- Zero `indigo-*` / `violet-*` classes; the white palette uses ink + amber + emerald + sapphire.

---

## 13. QA Matrix

| Device / viewport | Checks |
|---|---|
| iPhone SE 375×667 | Sheet opens, keyboard does not hide CTA, no horizontal scroll |
| iPhone 15 393×852 | Safe areas, sheet motion, row tap targets |
| Pixel 7 412×915 | Android back button closes sheet, input zoom prevented |
| iPad 768×1024 | Inline pod, 2-column stats, drawer behavior |
| Laptop 1366×768 | Dropdown anchor, 8-row scroll, keyboard nav |
| Desktop 1920×1080 | Max-width 1360, no over-stretch, table density |

**Browsers:** Chrome, Edge, Safari (iOS + macOS), Firefox.
**Inputs:** mouse, keyboard only, touch, screen reader (VoiceOver + NVDA).
**States:** empty, typing, loading, error, offline, 0 results, 1000+ results, scanning, stopped.

---

## 14. Definition of Done (design)

- Pure white surfaces on every route.
- One search implementation across Client, Master, Landing.
- Panel anchored to the input, grouped, animated, keyboard-complete, ARIA-complete.
- Mobile cockpit searchable; sheet animated and focus-trapped.
- Below-search area reduced to one coverage row.
- No ambient infinite animation except the live-sweep dot.
- All text meets 4.5:1; all touch targets ≥ 44px.
- Lighthouse a11y ≥ 95; CLS < 0.05; LCP < 2.5s on 4G.
