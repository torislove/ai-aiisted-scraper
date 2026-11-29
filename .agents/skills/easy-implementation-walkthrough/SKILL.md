---
name: easy-implementation-walkthrough
description: Mandatory clarity standard whenever presenting an implementation plan or summarizing completed changes. Guarantees an effortless, plain-English walkthrough with exact file maps, before/after tables, and copy-paste verification commands so the user can review and verify in seconds.
---

# Easy Implementation Plan & Walkthrough Standard

Apply this format **every time** you present an implementation plan OR walk the user through completed edits.

## 1. When Creating an Implementation Plan
Keep it scannable and executive-ready:
1. **TL;DR (2–3 sentences)**: What problem we are solving and the concrete outcome in plain words.
2. **System Flow (Mermaid Diagram when architectural)**: One clean visual flowchart showing how data moves before/after.
3. **Ratings / Root Causes (Quick Table)**: Symptom -> Exact `file:line` cause -> Concrete fix.
4. **Phased Execution Roadmap**: Short numbered phases (P0 Critical -> P1 High -> P2 Upgrades) grouped logically, each with exact files to touch.
5. **Action Prompt**: Point clearly to the plan artifact link (`file:///...`) and highlight key decisions if any.

## 2. When Delivering a Walkthrough After Implementation
Never dump confusing walls of raw code. Structure your walkthrough into **4 easy sections**:
1. **What Was Fixed (Plain English Summary)**: Bullet list grouped by feature/bug — explain *what changed for the user*, not just symbol names.
2. **File-by-File Map (Clickable Links)**: Concise table `[filename.js](file:///abs/path)` | Role | Change Summary.
3. **Architecture / Behavior Before vs After**: Short 2–4 row table showing exact behavior before and after.
4. **3-Step Easy Verification Checklist**: Copy-paste commands (`node scripts/...`, `npm run build ...`, `curl ...`) and what exact output/screen state confirms success (and only report results you actually ran and observed!).
