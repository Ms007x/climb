# Coach Poses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The corner climber acts out what's happening: thinking, taking notes, or the screen's own activity.

**Architecture:** A pure `poseFor()` picks the pose; Headlamp feeds it the AI-busy count, text-box focus, the page's `data-pose` and the path, and renders one SVG with per-pose prop groups animated by CSS keyframes.

**Tech Stack:** React, SVG, CSS keyframes, node:test.

**Spec:** `docs/superpowers/specs/2026-12-18-coach-poses-design.md`

## Global Constraints
- No new dependencies. Palette vars only (`--color-summit`, `--color-lamp`, `--color-skin`, …). Reduce Motion: no animation.
- Page loops stop after 10 s; think and notes run while they last. Mouth talk 1.2 s on a new line.

## Review Focus
1. Two AI requests overlapping, one failing: busy count never goes negative or sticks above 0 (decrement in `finally`).
2. Focus on a checkbox, radio, select or button is not "typing" (no notes pose).
3. A hidden, still-mounted page's `data-pose` must not win (use the visible one).
4. Pose flips back and forth quickly: the 10 s timer restarts, no stacked timers.
5. Night and day both readable: props use palette vars, not fixed colours that vanish on dark.

---

### Task 1: Pose rules
**Files:** Create `lib/coachPose.ts`, `lib/coachPose.test.ts`
- `type Pose = 'think' | 'notes' | 'summit' | 'eat' | 'sip' | 'jog' | 'read' | 'pencil' | 'deep' | 'coin' | 'tick' | 'idle'`
- `poseFor(a: { path: string; busy: number; typing: boolean; page: string | null }): Pose` — busy > 0 → think; typing → notes; a valid page pose → it; else path: `/` summit, `/fuel` sip, `/learn` `/course` `/library` `/focus` read, `/money` `/savings` coin, `/plan` `/tasks` tick, else idle.
- `isTyping(el: { tagName: string; type?: string } | null): boolean` — TEXTAREA, or INPUT whose type is text/search/email/url/number/tel/password/date/time/empty.
- `LOOPS: Pose[]` — poses that settle after 10 s (all but think, notes, deep, jog).
- [ ] test → fail → implement → pass → commit "Coach pose rules"

### Task 2: Signals and drawing
**Files:** Modify `lib/askAi.ts` (busy events), `components/Headlamp.tsx`, `app/globals.css`, `app/(app)/fuel/page.tsx` (data-pose eat/sip/jog), `app/(app)/focus/page.tsx` (deep while running), `components/Study.tsx` (pencil while a quiz is open)
- `aiBusy<T>(p: Promise<T>): Promise<T>` in askAi wraps askAi/useAiNote fetch/mealApi/studyApi: dispatch `climb:ai` with detail +1, then −1 in finally.
- Headlamp: busy count from `climb:ai`, typing from focusin/focusout on `main`, page pose from the visible `main [data-pose]` (re-read on the existing MutationObserver with `data-pose` added to the filter), path. Class `pose-<name>` plus `moving` (dropped 10 s after a LOOPS pose starts); mouth class `talk` for 1.2 s when `say` changes.
- SVG grows to viewBox 0 0 60 50 with an arm and prop groups shown only for their pose.
- [ ] Browser test (scratch, local build, phone size): Today has `pose-summit`; focusing a text box gives `pose-notes`; a slow AI call shows `pose-think`; Fuel shows its pose; Reduce Motion stops animation; no page errors. Screenshots of each pose by day and night.
- [ ] Full e2e passes; commit "Coach poses"
