import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import { executeCommand } from '../engine.js';
import {
  canPlaceBuildingAt,
  canPlaceExpansionAt,
  computeRoadConnectivity,
  findPlacementCandidates,
} from '../grid.js';

describe('grid & road connectivity', () => {
  const T0 = 1_700_000_000_000;

  it('connects all starter buildings via the Town Hall road spine', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    const conn = computeRoadConnectivity(player.city, DEFAULT_GAME_DATA);
    for (const b of player.city.buildings) {
      expect(conn.connectedBuildingIds.has(b.instanceId)).toBe(true);
    }
  });

  it('detects disconnected buildings when a critical road tile is removed', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Remove road at (4,4) which bridges south-going trail to the Hunter at (5,4)
    // Note: (4,4) is adjacent to Hunter (5,4..6) and (4,3) is NOT adjacent to (5,4).
    const road44 = player.city.buildings.find((b) => b.defId === 'dirt_trail' && b.col === 4 && b.row === 4)!;
    const res = executeCommand(
      player,
      { type: 'sell_building', instanceId: road44.instanceId },
      T0,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const conn = computeRoadConnectivity(res.state.city, DEFAULT_GAME_DATA);
    const hunter = res.state.city.buildings.find((b) => b.defId === 'hunter')!;
    expect(conn.connectedBuildingIds.has(hunter.instanceId)).toBe(false);
    // Decorations do not require roads, so Stone Obelisks remain connected
    const obelisks = res.state.city.buildings.filter((b) => b.defId === 'stone_obelisk');
    for (const o of obelisks) {
      expect(conn.connectedBuildingIds.has(o.instanceId)).toBe(true);
    }
  });

  it('rejects out-of-bounds, locked-plot, and overlapping placements', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    const hutDef = DEFAULT_GAME_DATA.getBuilding('hut');

    // Overlapping Town Hall at (0,0)
    expect(canPlaceBuildingAt(player.city, DEFAULT_GAME_DATA, hutDef, 0, 0).ok).toBe(false);
    // Locked plot at (12, 0) (plot 3,0 is locked initially)
    expect(canPlaceBuildingAt(player.city, DEFAULT_GAME_DATA, hutDef, 12, 0).ok).toBe(false);
    // Valid open spot connected to road at (2, 5)
    expect(canPlaceBuildingAt(player.city, DEFAULT_GAME_DATA, hutDef, 2, 5).ok).toBe(true);
  });

  it('enforces adjacency for city expansion plots', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    expect(canPlaceExpansionAt(player.city, 0, 0).ok).toBe(false); // already unlocked
    expect(canPlaceExpansionAt(player.city, 3, 0).ok).toBe(true); // adjacent to (2,0)
    expect(canPlaceExpansionAt(player.city, 4, 4).ok).toBe(false); // disconnected
  });

  it('smart placement solver returns road-connected spots for houses and off-road spots for decorations', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    const hutCands = findPlacementCandidates(
      player.city,
      DEFAULT_GAME_DATA,
      DEFAULT_GAME_DATA.getBuilding('hut'),
      5,
    );
    expect(hutCands.length).toBeGreaterThan(0);
    expect(hutCands.every((c) => c.connectedToRoad)).toBe(true);

    const obeliskCands = findPlacementCandidates(
      player.city,
      DEFAULT_GAME_DATA,
      DEFAULT_GAME_DATA.getBuilding('stone_obelisk'),
      3,
    );
    expect(obeliskCands.length).toBeGreaterThan(0);
    expect(obeliskCands[0]!.summary).toContain('off-road spot');
  });
});
