# Tatara: Ages of Making — Playtest Notes & Punch List

## Session 1 (2026-12-29)

### 1. Starter Layout & Building Entrance Visuals
- **Observed:** The initial Hunter Camp at `(5, 4)` (`rotation: 90° West`) looks visually invalid / unconnected in Isometric 2D because its `(4, 5)` road stub sits partially hidden behind the left wall and the procedural `workshop` porch box is fixed on the South-East face instead of rotating with `rotation`.
- **Action:** Extend starter road to `(4, 6)` so the road cleanly borders the entire West face of the Hunter Camp, and rotate procedural doorway/porch graphics to match `entranceFacing`.

### 2. Score Calculation, Balance & Leaderboard Transparency
- **Observed:** Emulated neighbors jumped to ~`237` score right away while looking unchanged (`16 → 17` buildings), putting Founder (`24` buildings, 3 trades, `166` score) in last place.
- **Action:** Rebalance score weights (buildings & trades count more, free Dirt Trails grant `0`, selling deducts placement score), delay first automatic bot wake by 15–35 minutes, and add a "How Score Works" legend + Techs/Buildings/Plots breakdown on the Leaderboard.

## Session 2 (2026-12-29)

### 3. Accessibility UX Overhaul — Town Overview + Visual Magnifier Loupe
- **Observed:** Accessible for partially sighted players does NOT mean a huge scrolling page of boxes with text. The valuable heart of `City Accessible` is the **Spatial Grid Explorer** (evolving toward an *FoE Helper*-style **Town Overview**), and the **Visual Isometric tab** needs a built-in **Magnifier**!
- **Action:**
  - Add a toggleable **Optical Magnifier Loupe** (`Off / 2× / 3× / 4×`, hotkey `L`) directly on the Isometric 2D canvas following the pointer or keyboard cursor with crisp HiDPI magnification.
  - Redesign `City Accessible` → **Town Overview**: put the **Spatial Grid Explorer** front-and-center with FoE Helper-style category/status color+symbol highlighting, compact Tile Inspector beside it, and compact view switcher (`Town Grid` | `Smart Build` | `Operations`) instead of a wall of text boxes.

### 4. Rich Building Hover Tooltips on Visual Map
- **Observed:** Hovering a building on the Isometric 2D map should show the exact same rich information currently only shown when clicking it.
- **Action:** Add a floating, edge-clamped, non-blocking (`pointer-events: none`) hover tooltip card displaying name, era, coordinates, footprint, entrance facing & road status, production/countdown status, population/happiness/output stats, Motivated/Polished 2× boosts, and quick click hint.

### 5. Menu Bar Order — Player Status Bar Directly Above Gaming Action
- **Observed:** Currently three menu bars exist (Player Status, Accessibility/Display, Functional Nav) with the Player Status Bar at the very top, separated from the game canvas by the other two bars.
- **Action:** Reorder cleanly top-to-bottom:
  1. Brand + Accessibility & Display bar (High Contrast, Reduced Motion, Text Size, Dev Tick)
  2. Functional Navigation bar (City Visual, Town Overview, Split View, Tech Tree, Trade Market, Guilds, Wonders, Campaign, Community, Commands) — eliminating duplicate view-mode toggles
  3. **Player Status Bar directly above the gaming action** (City, Era, Score, Coins, Supplies, RP + regen timer, Population, Happiness + multiplier, Collect All)
