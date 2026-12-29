import { describe, expect, it } from 'vitest';
import type { PlayerState } from '@tatara/contracts';
import { DEFAULT_GAME_DATA, PERSONAS } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import { executeCommand } from '../engine.js';
import { countBoxedInTiles, findPlacementCandidates, planRoadExtension } from '../grid.js';
import { createRng } from '../rng.js';
import { buildSemanticObservation } from '../semantic.js';
import { runUtilityAgentTurn } from '../utility-ai.js';

const T0 = 1_700_000_000_000;
const HOUR = 3600_000;
const HUT = DEFAULT_GAME_DATA.getBuilding('hut');

function starter(personaId?: string): PlayerState {
  return createStarterPlayer({ id: 'p1', name: 'Founder', personaId, nowMs: T0 });
}

function place(state: PlayerState, defId: string, col: number, row: number, rotation: 0 | 90 | 180 | 270) {
  const res = executeCommand(state, { type: 'place_building', defId, col, row, rotation }, T0);
  if (!res.ok) throw new Error(res.error);
  return res.state;
}

/** Hut at (4,7) plugs the starter road; Hut at (2,5) fills the last frontage; the rest closes gaps. */
function boxedInCity(personaId?: string): PlayerState {
  let state = place(starter(personaId), 'hut', 4, 7, 180);
  state = place(state, 'hut', 2, 5, 180);
  state = { ...state, inventory: { ...state.inventory, coins: 1000, supplies: 1000 } };
  for (const [col, row] of [[3, 7], [2, 7], [0, 6], [1, 6]] as const) {
    if (countBoxedInTiles(state.city, DEFAULT_GAME_DATA) > 0) break;
    state = place(state, 'stone_obelisk', col, row, 0);
  }
  return state;
}

describe('road growth', () => {
  it('flags spots that plug the last way out and offers a road instead', () => {
    const [open] = findPlacementCandidates(starter().city, DEFAULT_GAME_DATA, HUT, 1);
    expect(open?.blocksRoadGrowth).toBeUndefined();

    const state = place(starter(), 'hut', 2, 5, 180);
    const plug = findPlacementCandidates(state.city, DEFAULT_GAME_DATA, HUT, 500).find(
      (c) => c.col === 4 && c.row === 7,
    );
    expect(plug?.blocksRoadGrowth).toBe(true);
    expect(plug?.summary).toContain('cuts');

    const { legalActions } = buildSemanticObservation(state, T0);
    expect(legalActions.some((a) => a.actionId.startsWith('build_hut_'))).toBe(false);
    expect(legalActions.some((a) => a.label.startsWith('Extend Dirt Trail'))).toBe(true);
  });

  it('plans a road path that really opens a connected spot', () => {
    let state = place(starter(), 'hut', 2, 5, 180);
    const plan = planRoadExtension(state.city, DEFAULT_GAME_DATA, HUT)!;
    expect(plan.path.length).toBeGreaterThan(0);
    for (const tile of plan.path) state = place(state, 'dirt_trail', tile.col, tile.row, 0);
    state = place(state, 'hut', plan.col, plan.row, plan.rotation);
    const obs = buildSemanticObservation(state, T0);
    expect(obs.counts.disconnected).toBe(0);
  });

  it('gives a boxed-in city a move that lets it grow again', () => {
    const boxed = boxedInCity(PERSONAS[0]!.id);
    expect(countBoxedInTiles(boxed.city, DEFAULT_GAME_DATA)).toBeGreaterThan(0);

    const obs = buildSemanticObservation(boxed, T0);
    expect(obs.alerts.some((a) => a.includes('walled in'))).toBe(true);
    expect(obs.legalActions.some((a) => a.command.type === 'move_building')).toBe(true);

    let state = boxed;
    const rng = createRng(7);
    for (let turn = 0; turn < 3; turn++) {
      state = runUtilityAgentTurn(state, T0 + turn * HOUR, DEFAULT_GAME_DATA, rng, 6).state;
    }
    expect(countBoxedInTiles(state.city, DEFAULT_GAME_DATA)).toBe(0);
    expect(buildSemanticObservation(state, T0 + 3 * HOUR).counts.disconnected).toBe(0);
  });

  it('keeps every neighbor persona growing for a week', () => {
    for (const persona of PERSONAS) {
      let state = starter(persona.id);
      const rng = createRng(2026);
      for (let hour = 0; hour <= 168; hour += 4) {
        state = runUtilityAgentTurn(state, T0 + hour * HOUR, DEFAULT_GAME_DATA, rng, 6).state;
      }
      const buildings = state.city.buildings.filter(
        (b) => DEFAULT_GAME_DATA.getBuilding(b.defId).category !== 'road',
      );
      expect(countBoxedInTiles(state.city, DEFAULT_GAME_DATA)).toBe(0);
      expect(buildings.length).toBeGreaterThan(14);
    }
  });
});
