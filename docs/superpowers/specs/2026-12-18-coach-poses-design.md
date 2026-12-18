# Coach poses — design

Approved 2026-12-18 ("yes build it and make it live like thinking taking notes").

## What
The corner climber (components/Headlamp.tsx) holds a prop that matches what's happening and plays a calm loop.
Same flat SVG style and palette; slow motion; Reduce Motion = still.

Priority, first match wins:
1. **think**: an AI request is in flight (brief, review, meal/food guess, photo check, quiz, grading): hand on chin, three thought dots. Runs while busy.
2. **notes**: a text box in the page has focus: notepad, pencil scribbling. Runs while focused.
3. **Page pose**, from a `data-pose` on the page when it depends on data, else from the path:
   - Today `summit` (looks up toward the flag) · Fuel `eat` (meal window) / `sip` (fasting, closed) / `jog` (over budget)
   - Learn, Course, Library `read` (book, page turns) · quiz open `pencil` (taps)
   - Focus `deep` while the timer runs (brighter lamp, half-closed eyes), else `read`
   - Money, Savings `coin` (₹ coin flip) · Plan, Tasks `tick` (checklist ticks) · anything else `idle`.
Page loops run ~10 s after the pose changes, then settle to breathing. think/notes run as long as they last.
Mouth moves ~1.2 s when he says something new. The finish hop stays.

## Approaches
- CSS keyframes on SVG groups in the existing component (chosen): no dependency, cheap, works by day and night.
- Lottie / a JS animation library: richer, but a dependency and an asset pipeline for a 50 px character. Rejected.
