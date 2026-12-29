import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import { executeCommand, getBuildingPlacementScore } from '../engine.js';
import { computeRoadConnectivity } from '../grid.js';

describe('command execution engine', () => {
  const T0 = 1_700_000_000_000;

  it('runs a complete production, collection, research, era advancement, and expansion loop', () => {
    let state = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    const hunter = state.city.buildings.find((b) => b.defId === 'hunter')!;

    // 1. Start 5m Hunter production
    const startRes = executeCommand(
      state,
      { type: 'start_production', instanceId: hunter.instanceId, optionId: 'trophy_5m' },
      T0,
    );
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    state = startRes.state;

    // 2. Advance 5 minutes and collect all (2 Huts @ 6 coins + Hunter @ 7 supplies, 1.0x content)
    const T5m = T0 + 300_000;
    const collectRes = executeCommand(state, { type: 'collect_all' }, T5m);
    expect(collectRes.ok).toBe(true);
    if (!collectRes.ok) return;
    state = collectRes.state;
    expect(state.inventory.coins).toBe(200 + 12);
    expect(state.inventory.supplies).toBe(120 + 7);

    // 3. Invest 3 RP into The Wheel and unlock it
    const invWheel = executeCommand(
      state,
      { type: 'invest_research', techId: 'wheel', points: 3 },
      T5m,
    );
    expect(invWheel.ok).toBe(true);
    if (!invWheel.ok) return;
    state = invWheel.state;

    const unlockWheel = executeCommand(state, { type: 'unlock_tech', techId: 'wheel' }, T5m);
    expect(unlockWheel.ok).toBe(true);
    if (!unlockWheel.ok) return;
    state = unlockWheel.state;
    expect(state.research.unlockedTechs).toContain('wheel');
    expect(state.city.availableExpansions).toBe(1);

    // 4. Place the granted city expansion at plot (3, 0)
    const expRes = executeCommand(state, { type: 'place_expansion', px: 3, py: 0 }, T5m);
    expect(expRes.ok).toBe(true);
    if (!expRes.ok) return;
    state = expRes.state;
    expect(state.city.unlockedPlots).toContain('3,0');
    expect(state.city.availableExpansions).toBe(0);

    // 5. Wait 4 hours for RP regen, invest 5 RP into Bronze Age tech "stilts", and advance era!
    const T4h = T5m + 4 * 3600_000;
    const invStilts = executeCommand(
      state,
      { type: 'invest_research', techId: 'stilts', points: 5 },
      T4h,
    );
    expect(invStilts.ok).toBe(true);
    if (!invStilts.ok) return;
    state = invStilts.state;

    const unlockStilts = executeCommand(state, { type: 'unlock_tech', techId: 'stilts' }, T4h);
    expect(unlockStilts.ok).toBe(true);
    if (!unlockStilts.ok) return;
    state = unlockStilts.state;

    expect(state.era).toBe('bronze_age');
    expect(unlockStilts.events.some((e) => e.type === 'era_advanced')).toBe(true);
  });

  it('prevents selling residential buildings when population is fully employed', () => {
    const state = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    const hut = state.city.buildings.find((b) => b.defId === 'hut')!;
    const sellRes = executeCommand(state, { type: 'sell_building', instanceId: hut.instanceId }, T0);
    expect(sellRes.ok).toBe(false);
    if (!sellRes.ok) {
      expect(sellRes.code).toBe('INSUFFICIENT_POPULATION');
    }
  });

  it('prevents free Dirt Trail score farming and deducts placement score when selling paid buildings', () => {
    const starter = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Starter road extends cleanly to (4, 6) along the full West edge of Hunter Camp and keeps all buildings connected
    expect(
      starter.city.buildings.some((b) => b.defId === 'dirt_trail' && b.col === 4 && b.row === 6),
    ).toBe(true);
    const conn = computeRoadConnectivity(starter.city, DEFAULT_GAME_DATA);
    for (const b of starter.city.buildings) {
      expect(conn.connectedBuildingIds.has(b.instanceId)).toBe(true);
    }

    // Free Dirt Trail gives 0 placement score
    expect(getBuildingPlacementScore(DEFAULT_GAME_DATA.getBuilding('dirt_trail'))).toBe(0);
    const placeRoad = executeCommand(
      starter,
      { type: 'place_building', defId: 'dirt_trail', col: 4, row: 7 },
      T0,
    );
    expect(placeRoad.ok).toBe(true);
    if (!placeRoad.ok) return;
    expect(placeRoad.state.score).toBe(starter.score);

    // Paid building (Hut: 20c + 10s -> +12 score; Pottery: 220c + 100s -> +64 score)
    expect(getBuildingPlacementScore(DEFAULT_GAME_DATA.getBuilding('hut'))).toBe(12);
    expect(getBuildingPlacementScore(DEFAULT_GAME_DATA.getBuilding('hunter'))).toBe(15);
    expect(getBuildingPlacementScore(DEFAULT_GAME_DATA.getBuilding('stilt_house'))).toBe(28);
    expect(getBuildingPlacementScore(DEFAULT_GAME_DATA.getBuilding('pottery'))).toBe(64);

    const placeHut = executeCommand(
      placeRoad.state,
      { type: 'place_building', defId: 'hut', col: 2, row: 5, rotation: 180 },
      T0,
    );
    expect(placeHut.ok).toBe(true);
    if (!placeHut.ok) return;
    expect(placeHut.state.score).toBe(starter.score + 12);

    const newHut = placeHut.state.city.buildings[placeHut.state.city.buildings.length - 1]!;
    const sellHut = executeCommand(
      placeHut.state,
      { type: 'sell_building', instanceId: newHut.instanceId },
      T0 + 15_000,
    );
    expect(sellHut.ok).toBe(true);
    if (!sellHut.ok) return;
    expect(sellHut.state.score).toBe(starter.score);
  });
});
