# Tatara: Ages of Making — Feature Summary & Testing Guide

Use this checklist to explore and test every implemented feature across Phases 1–5.

---

## 0. Running Locally (Fresh World Recommended)

From the repository root:

```bash
# Optional: remove an older tatara.db so Phase 4 & 5 starter goods, open trades,
# seeded guilds, and Maren's starter Wonder appear immediately:
rm -f tatara.db tatara.db-wal tatara.db-shm

# Terminal 1 — Backend API + SQLite (http://127.0.0.1:3001)
npm run start:server

# Terminal 2 — Dual-Mode Browser Client (http://127.0.0.1:5173)
npm run dev:web
```

---

## 1. City Building, Economy & Rotatable Buildings (Entrance-to-Road Rule)

Buildings can be rotated (`0° South`, `90° West`, `180° North`, `270° East`) when placed. Non-square buildings (like the `4×3` Pottery Kiln) swap dimensions (`3×4`), and **any road-requiring building is only active/connected when its entrance square directly faces a road connected to the Town Hall**.

- [ ] **Collect Coins & Supplies:** Click a ready building on the map, click **Collect All**, or press `C` anywhere outside an input field.
- [ ] **Start Production:** Click the idle **Hunter Camp** (Isometric mode) or expand **Idle Workshops** (Accessible mode) and start a 5m–24h supply cycle.
- [ ] **Rotate a Building in Isometric Mode:**
  1. Click **Build** in the Isometric canvas toolbar and choose **Hut** (or **Hunter Camp**).
  2. Notice the **Entrance Arrow / Doorway Marker** on the preview and the **Rotate 90° (R)** button in the placement banner.
  3. Press **`R`** (or click **Rotate 90°**) to cycle `0° South → 90° West → 180° North → 270° East`.
  4. Hover near a road: see green/teal hatch when the entrance faces a connected road vs. amber warning (`Rotate (R) so entrance faces a road`) when the tile fits but the entrance faces away from the road.
  5. Place a building facing away from a road to see the `! NO ROAD` disconnected warning, then place one facing the road (or click **Place at Best Spot**) to confirm it activates cleanly.
- [ ] **Rotate a Building in Accessible Mode:**
  1. Switch to **City (Accessible)** → **Spatial Grid Explorer**.
  2. Pick a cell and select a building to place; use the **Orientation** buttons (`0° South` / `90° West` / `180° North` / `270° East` or `Rotate 90°`) to see live entrance connectivity feedback (and one-click `Rotate to Connected`).
- [ ] **Happiness Multiplier (`50%` / `100%` / `120%`):** Starter city begins at `Content (100%)` (+4 happiness needed). Place one **Stone Obelisk** (1×1 decoration, no road needed) to reach **Enthusiastic (`120%`)** coin & supply output.
- [ ] **Sell Buildings (Safety Guard):** Select a building and use two-step Sell confirmation. Trying to sell a **Hut** while all population is employed is safely blocked with an explanation.
- [ ] **City Expansions (`4×4` Plots):** Unlock **The Wheel** in the Tech Tree (+1 Expansion), then place the new `4×4` plot either by clicking a highlighted adjacent plot on the Isometric map or via **Smart Build → City Expansions** in Accessible mode.

---

## 2. Isometric 2D Visual Mode

- [ ] **Procedural 2.5D Buildings:** Inspect distinct silhouettes for Town Hall, Dirt Trails (auto-connecting), Huts, Hunter Camp, Stone Obelisks, Kilns, and Monuments.
- [ ] **Zoom & Pan:** Zoom `50%–400%` via mouse wheel, `+` / `-` buttons, or `+` / `-` keys; drag to pan; click **Center City** to re-frame the diorama.
- [ ] **Non-Color-Only Status Badges:** Verify clear icons/text above buildings: `! READY`, `ZZZ` (idle), `BUILD` timer, `! NO ROAD`, `★ 2x` (Motivated), and `✦ 2x` (Polished).
- [ ] **Keyboard Canvas Cursor:** Tab/click onto the Isometric canvas and navigate tiles using **Arrow keys**, **Enter** (select/collect/place), **Esc**, and **Home**.

---

## 3. Accessibility & Dual-Mode Controls (Sighted + Partially Sighted)

- [ ] **View Mode Switching:** Switch between **City (Visual)**, **City (Accessible)**, and **Split View** in the top HUD/tabs (or press **`M`** to toggle Visual ↔ Accessible).
- [ ] **WCAG AAA High-Contrast Theme:** Click **High Contrast** in the HUD bar; confirm thicker outlines, distinct high-contrast building hues, and AAA contrast across every panel.
- [ ] **Font Scale & Reduced Motion:** Test **Font Scale (`100%` → `125%` → `150%` → `200%`)** and **Reduced Motion** toggles in the HUD.
- [ ] **Command Palette (`Ctrl+K` or `/`):** Open the palette, filter legal actions by typing (e.g., `"wheel"`, `"collect"`, `"hut"`), and execute with `Enter`.
- [ ] **Accessible Dashboard:** In **City (Accessible)**, check the **Alerts** section, **Collect All Ready**, **Idle Workshops** direct production buttons, and category-filtered **All Buildings** directory.
- [ ] **Smart Placement Assistant:** Open **Smart Build**, click **Find Best Spots** for any unlocked building, review ranked plain-language spots with auto-chosen road-facing rotation (e.g., `(2,5) facing North toward road`), and click **Build Here** or **Place on Visual Map**.
- [ ] **ARIA Spatial Grid Explorer:** Focus the `role="grid"` city map and navigate cells with `Arrow`, `Home`, `End`, `PageUp`, `PageDown` keys; inspect the **Selected Tile Inspector** below the grid.
- [ ] **Live Announcements:** Confirm actions announce clear feedback through the polite screen-reader status region.

---

## 4. Era & Technology Tree (`Tech Tree` Tab)

- [ ] **Invest Research Points (RP):** Click **`+1 RP`** or **`Invest Max`** on **The Wheel** (3 RP) and observe the ARIA progress bar update.
- [ ] **Unlock Technology & Advance Eras:** Once RP is full and coin/supply costs are met, click **Unlock Tech**. Unlocking **Stilt Construction** or **Pottery** advances your city from **Stone Age → Bronze Age** (raising Town Hall daily coins from 250 to 500), and Bronze Age goods (`lumber`, `copper`) lead into the **Iron Age** and the **Tatara Furnace**.
- [ ] **Lazy Hourly RP Regen:** Click **`Dev Tick (+1h)`** in the HUD to advance simulated time by 1 hour and see RP regenerate automatically (up to 10/10).

---

## 5. Emulated Community, Neighbor Aid & Visitable Cities (`Community` Tab)

- [ ] **Neighborhood Leaderboard:** View **Founder** alongside the 5 utility-AI persona neighbors (**Kenji**, **Elena**, **Maren**, **Soren**, **Tomas**) ranked by score and era.
- [ ] **Aid a Neighbor (Motivate / Polish):** Click **Aid (+20c)** on any neighbor (e.g., Elena):
  - Receive era-scaled coins (+20 Stone / +40 Bronze / +80 Iron, plus **+10% bonus** if you are in a guild!) and +5 score.
  - Button switches to a 24h cooldown showing which building was Motivated or Polished.
  - A persona thank-you quote appears in the **Community Activity Feed**.
- [ ] **Visit Neighbor City (Read-Only in Both Modes):**
  1. Click **Visit City** on any neighbor in the Leaderboard (e.g., the neighbor you just aided).
  2. Notice the top **Visiting `<CityName>` (`<Era>`) — Read-Only** banner with **Aid** and **Return to My City** buttons.
  3. Inspect their city in **Isometric 2D** (look for the `★ 2x` Motivated or `✦ 2x` Polished badge; confirm build/sell controls are hidden).
  4. Switch to **City (Accessible)** while still visiting to explore their city summary and ARIA Spatial Grid in read-only mode.
  5. Click **Return to My City** to return to Hearthstone.
- [ ] **Advance Community Time:** Click **`Dev Tick (+1h)`** in the HUD; watch emulated neighbors grow, enter the Bronze Age, aid your city (boosting your buildings with `★ 2x` / `✦ 2x`!), trade goods, and post persona dialogue.

---

## 6. Goods Trade Market (`Trade Market` Tab)

- [ ] **Goods Storehouse:** Inspect your starter regional goods (`10 Lumber`, `10 Stone`, `5 Copper`).
- [ ] **Accept a Neighbor's Offer:** Accept one of the 3 seeded open offers (e.g., Tomas's `5 Clay` for `5 Lumber`) and verify both goods update immediately and a trade dialogue quote appears in the Community Feed.
- [ ] **Post & Cancel an Offer:** Post a new offer (e.g., Offer `2 Stone` for `2 Dye`), verify your Stone decreases (escrowed), then click **Cancel & Refund** and confirm your `2 Stone` is returned.
- [ ] **Bot Market Activity:** Post a fair `1:1` offer and click **`Dev Tick (+1h)`** to see emulated neighbors accept fair offers or post surplus goods of their own.

---

## 7. Guilds (`Guilds` Tab)

- [ ] **Browse & Join a Seeded Guild:** View **The Iron Hearth** (Maren & Kenji) and **Chronicle Keepers** (Elena & Soren), join one, and inspect the Guild Roster and **+10% Aid Coins** perk.
- [ ] **Guild Chat:** Post a message in Guild Chat, then click **`Dev Tick (+1h)`** to see emulated guildmates chime in with persona chatter.
- [ ] **Leave / Found a Guild:** Test leaving a guild and founding your own custom guild with a name and motto.

---

## 8. Cooperative Great Buildings / Wonders (`Wonders` Tab)

- [ ] **Contribute to a Neighbor's Wonder:** Find Maren's seeded **Grand Tatara Monument (Level 1)** and click **`+1 RP`** (or **`+5 RP`**); confirm the ARIA progress bar advances and **Founder** appears in the ranked Contributors list.
- [ ] **Level-Up & Contributor Rewards:** Push a Wonder to its RP threshold (15 RP for Level 1 → 2) to trigger an automatic level-up, boosting its passive bonus and awarding 1st/2nd/3rd contributor rewards (coins, supplies, goods, score).
- [ ] **Construct Your Own Wonder:** In the **Construct a New Wonder** section, build **Grand Tatara Monument**, **Hall of Scrolls**, or **Terraced Sanctuary** (once you have the required coins, supplies, and goods); run **`Dev Tick (+1h)`** to see emulated neighbors contribute RP to your Wonder.

---

## 9. Campaign Map & Accessible Turn-Based Tactical Combat (`Campaign` Tab)

- [ ] **Browse Campaign Sectors:** Review the 4 sectors (**Flint Ridge**, **River Crossing**, **Copper Quarry**, **Tatara Caldera**) with enemy garrisons, terrain notes, and conquest rewards.
- [ ] **Launch & Play a Tactical Turn:** Click **Launch Battle** on **Flint Ridge**:
  - Inspect the `8×6` tactical battlefield with non-color-only terrain symbols (`· PL` Plains, `♣ FR` Forest `+2 DEF`, `▲ HL` Hills `+2 RNG ATK`, `≈ SW` Swamp slow) and unit HP bars.
  - Move a Spearfighter onto Forest cover via clicking the tile, using **Arrow keys + Enter** on the ARIA grid, or clicking an order in the **Plain-Language Tactical Orders** panel.
  - Review predicted attack damage ranges (`min–max dmg`, class/terrain notes) and the live `aria-live` Battle Log.
- [ ] **Auto-Resolve & Conquest Rewards:** Click **Auto-Resolve Battle** (or finish manually) to claim Victory; confirm coins, supplies, goods, and score are credited and **Flint Ridge** shows **Conquered** on the Campaign Map.
- [ ] **Retreat:** Launch another sector and test **Retreat** to exit cleanly without losing progress.

---

## 10. Local Small LLM Agents & CLI Benchmarks

Run from the repository root:

- [ ] **Inspect the Compact LLM Prompt (~600 tokens):**
  ```bash
  npm run cli -- inspect-prompt
  ```
- [ ] **Run a 48-Hour Headless Emulated Community Simulation:**
  ```bash
  npm run cli -- sim --hours 48
  ```
- [ ] **Benchmark a Local Model (Ollama / `llama.cpp` / LM Studio / vLLM):**
  ```bash
  npm run cli -- llm-bench --model qwen2.5:3b --endpoint http://localhost:11434/v1 --turns 10 --step-hours 2
  ```
- [ ] **Add a Live Local LLM Neighbor to the Running Server & View Telemetry:**
  ```bash
  curl -X POST http://127.0.0.1:3001/api/worlds/default/players \
    -H "Content-Type: application/json" \
    -d '{"name":"Qwen-3B","controller":"llm_local","llmConfig":{"model":"qwen2.5:3b","endpoint":"http://localhost:11434/v1"}}'
  ```
  Then click **`Dev Tick (+1h)`** in the web UI and inspect the **Local LLM Benchmark Telemetry** table inside the **Community** tab (shows validity %, average latency, and automatic utility-AI fallback count if the local model server is offline).
