# Timeline Manager

A configurable gate/milestone timeline planner. Run it and a web page opens showing a
timeline from a start date to an end date, split into phases by review gates, with
teams → scope rows → task bars and diamond events underneath.

```bash
npm start          # opens http://localhost:5173 (PORT=5174 npm start to change; NO_OPEN=1 to not open)
npm test           # unit tests for the date-shifting logic
```

No dependencies; needs Node 18+.

## Using it

- **Move a gate** - drag its red marker, or edit its date / "phase days" in the *Milestones / gates* panel.
- **Move the start date** - drag the green edge of the band, or use the Start field. End likewise (grey edge).
- **What follows** - the *When a date moves* selector decides what happens to everything to the right:
  - *push everything after 1:1* - all later gates, tasks, events and the end date shift by the same duration.
  - *push by ratio* - they follow by a percentage (phases shrink/grow).
  - *move only that date* - only that date moves; neighbouring phases stretch.
- Task bars are rigid: they keep their length and move with the phase they start in. Only the bar you resize changes length. Diamonds follow their phase.
- **Stretch the timeline from a bar** - drag the *right* edge of a task bar: later gates, tasks, events and the end date follow per the mode above (1:1 by default), so extending/shortening the bar extends/shortens the plan. In *move only that date* mode only the bar resizes.
- **Tasks / events** - drag to move, drag a bar's ends to resize, double-click to rename, `+ bar` / `+ ◆` on a row to add.
- **Scope text per phase** - double-click empty space on a row to set it for that phase.
- **Hide for meetings** - the 👁 button hides a whole team, a row, or a single bar/diamond (hover a bar to see it). Hidden items stay in the plan and still move with it, so dates never change; the toolbar's *Hidden (n)* button lists them and brings them back (*Show* / *Show all*). Saved as `"hidden": true` in the JSON.
- **Presentation mode** - the *Present* button (or press `P`) hides the toolbar, the gate table and every edit/hide button, shows the title, and refits the plan to the full width. Gates, bars and diamonds can still be dragged for live what-ifs. Exit with `Esc`, `P`, or the faint button top-right. Open `http://localhost:5173/#present` to start in this mode.
- Teams and rows: `+ Team`, `+ row`, `×`. Export/Import JSON from the toolbar.

## Configuration

All edits autosave to `data/timeline.json` (commit it to keep your plan in git). Shape:

```json
{ "title": "", "start": "YYYY-MM-DD", "end": "YYYY-MM-DD",
  "gates": [{ "id": "", "name": "", "phase": "name of the phase ending here", "date": "" }],
  "teams": [{ "id": "", "name": "", "color": "#hex",
              "rows": [{ "id": "", "name": "", "scopes": { "<gateId>": "text" },
                         "tasks": [{ "id": "", "name": "", "start": "", "end": "" }],
                         "events": [{ "id": "", "name": "", "date": "" }] }] }] }
```

## Sharing with someone non-technical (GitHub Pages)

The app also runs as a plain static site, so a friend only needs a link - no Node, no install, any browser on Windows/Mac.
Without the Node server it loads the bundled sample plan and keeps each visitor's edits **in their own browser**
(your `data/timeline.json` is never touched; a *Reset sample* button appears to start over; Export/Import still work).

One-time setup, after you push `main`:

1. GitHub repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. The workflow `.github/workflows/pages.yml` runs on every push to `main` (watch it under the **Actions** tab).
3. Share the link `https://anksv.github.io/TimelineManager/`.

Note the repo is public, so the plan in `data/timeline.json` is public too - edit it to something shareable before pushing.
