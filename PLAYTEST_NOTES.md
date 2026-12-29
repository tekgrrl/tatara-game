# Tatara: Ages of Making — Playtest Notes & Punch List

## Session 1 (2026-12-29)

### 1. Starter Layout & Building Entrance Visuals
- **Observed:** The initial Hunter Camp at `(5, 4)` (`rotation: 90° West`) looks visually invalid / unconnected in Isometric 2D because:
  1. Its single road stub at `(4, 5)` is partially hidden behind the Hunter Camp's elevated left wall.
  2. The procedural `workshop` graphic in `IsometricCityCanvas.tsx` draws a fixed porch/doorway box on the South-East face that doesn't rotate with `rotation`.
- **Planned Fix:**
  - Extend or reposition the starter road/Hunter Camp layout in `packages/sim-core/src/city.ts` so the road is completely unobstructed along the entrance face.
  - Rotate procedural doorway/porch details in `apps/web/src/isometric/IsometricCityCanvas.tsx` to match `entranceFacing`.

### 2. Score Calculation, Balance & Leaderboard Transparency
- **Observed:** Emulated neighbors jumped to ~`237` score while looking like they had built nothing (`16 → 17` buildings), putting the human player (`24` buildings, 3 trades, `166` score) in last place.
- **Root Cause:**
  - Bots woke up within 0–16 minutes and immediately scored `+50` (The Wheel) + `+40` (free Expansion) + `+30` (RP invested) + `+10–15` (Aid), whereas building placement gave only `+5` to `+8` and trades gave `0`.
  - Selling a building does not currently deduct its placement score (allows Dirt Trail score farming).
- **Planned Fix:**
  - Add a visible **Score Breakdown / How Score Works** legend and Tech/Building/Plot counts on the Community Leaderboard.
  - Rebalance score weights (buildings & trading carry more weight, selling deducts placement score, free Dirt Trails grant `0` score).
  - Stagger the first automatic bot wake window (e.g., 15–30 minutes after world creation) so neighbors don't jump ahead immediately on minute 1.
