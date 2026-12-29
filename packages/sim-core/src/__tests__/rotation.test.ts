import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import { executeCommand } from '../engine.js';
import {
  canPlaceBuildingAt,
  computeRoadConnectivity,
  findPlacementCandidates,
  getEntranceInfo,
  getRotatedFootprint,
} from '../grid.js';
import { buildSemanticObservation } from '../semantic.js';

describe('rotatable buildings & entrance-to-road connectivity', () => {
  const T0 = 1_700_000_000_000;

  it('rotates non-square footprints and entrance tiles clockwise across 0/90/180/270 degrees', () => {
    const potteryDef = DEFAULT_GAME_DATA.getBuilding('pottery'); // 4x3, default entranceOffset (2, 2)
    expect(getRotatedFootprint(potteryDef.footprint, 0)).toEqual({ width: 4, height: 3 });
    expect(getRotatedFootprint(potteryDef.footprint, 90)).toEqual({ width: 3, height: 4 });
    expect(getRotatedFootprint(potteryDef.footprint, 180)).toEqual({ width: 4, height: 3 });
    expect(getRotatedFootprint(potteryDef.footprint, 270)).toEqual({ width: 3, height: 4 });

    const e0 = getEntranceInfo(2, 5, potteryDef, 0);
    expect(e0).toEqual({
      entranceTile: { col: 4, row: 7 },
      facing: 'S',
      roadCheckTile: { col: 4, row: 8 },
    });

    const e90 = getEntranceInfo(2, 5, potteryDef, 90);
    expect(e90).toEqual({
      entranceTile: { col: 2, row: 7 },
      facing: 'W',
      roadCheckTile: { col: 1, row: 7 },
    });

    const e180 = getEntranceInfo(2, 5, potteryDef, 180);
    expect(e180).toEqual({
      entranceTile: { col: 3, row: 5 },
      facing: 'N',
      roadCheckTile: { col: 3, row: 4 },
    });

    const e270 = getEntranceInfo(2, 5, potteryDef, 270);
    expect(e270).toEqual({
      entranceTile: { col: 4, row: 6 },
      facing: 'E',
      roadCheckTile: { col: 5, row: 6 },
    });
  });

  it('requires the entrance square specifically to face a connected road for a building to be active', () => {
    const starter = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Road runs along row=4 (cols 0..4).
    // Placing a 2x2 Hut at (2, 5) with rotation=0 (facing South, roadCheckTile at (3,7) - NO road!)
    const placedSouth = executeCommand(
      starter,
      { type: 'place_building', defId: 'hut', col: 2, row: 5, rotation: 0 },
      T0,
    );
    expect(placedSouth.ok).toBe(true);
    if (!placedSouth.ok) return;

    const placedHutSouth = placedSouth.state.city.buildings.find(
      (b) => b.col === 2 && b.row === 5,
    )!;
    const connSouth = computeRoadConnectivity(placedSouth.state.city, DEFAULT_GAME_DATA);
    expect(connSouth.connectedBuildingIds.has(placedHutSouth.instanceId)).toBe(false);

    // Rotate the same Hut at (2, 5) to 180° (facing North -> entrance at (2,5), roadCheckTile at (2,4) ON road!)
    const rotatedNorth = executeCommand(
      placedSouth.state,
      {
        type: 'move_building',
        instanceId: placedHutSouth.instanceId,
        col: 2,
        row: 5,
        rotation: 180,
      },
      T0,
    );
    expect(rotatedNorth.ok).toBe(true);
    if (!rotatedNorth.ok) return;

    const connNorth = computeRoadConnectivity(rotatedNorth.state.city, DEFAULT_GAME_DATA);
    expect(connNorth.connectedBuildingIds.has(placedHutSouth.instanceId)).toBe(true);

    // Semantic observation reports rotation & entranceFacing
    const obs = buildSemanticObservation(rotatedNorth.state, T0);
    const obsHut = obs.buildings.find((b) => b.instanceId === placedHutSouth.instanceId)!;
    expect(obsHut.rotation).toBe(180);
    expect(obsHut.entranceFacing).toBe('N');
    expect(obsHut.connected).toBe(true);
    expect(obsHut.summary).toContain('entrance facing North');
  });

  it('smart placement solver returns road-facing rotations for road-requiring buildings', () => {
    const starter = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    const hutDef = DEFAULT_GAME_DATA.getBuilding('hut');
    const cands = findPlacementCandidates(starter.city, DEFAULT_GAME_DATA, hutDef, 5);
    expect(cands.length).toBeGreaterThan(0);

    for (const c of cands) {
      expect(c.connectedToRoad).toBe(true);
      expect(c.facing).toBeDefined();
      expect(canPlaceBuildingAt(starter.city, DEFAULT_GAME_DATA, hutDef, c.col, c.row, undefined, c.rotation).ok).toBe(true);

      const res = executeCommand(
        starter,
        { type: 'place_building', defId: 'hut', col: c.col, row: c.row, rotation: c.rotation },
        T0,
      );
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const newB = res.state.city.buildings[res.state.city.buildings.length - 1]!;
      const conn = computeRoadConnectivity(res.state.city, DEFAULT_GAME_DATA);
      expect(conn.connectedBuildingIds.has(newB.instanceId)).toBe(true);
    }
  });
});
