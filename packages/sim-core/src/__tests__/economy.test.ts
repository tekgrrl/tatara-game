import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import {
  applyLazyResearchRegen,
  computeCityMetrics,
  RP_REGEN_INTERVAL_MS,
} from '../economy.js';
import { executeCommand } from '../engine.js';

describe('economy & lazy evaluation', () => {
  const T0 = 1_700_000_000_000;

  it('regenerates Research Points lazily by hour up to maxRegenPoints', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Starts at 5/10 RP
    const after3h = applyLazyResearchRegen(player.research, T0 + 3 * RP_REGEN_INTERVAL_MS + 10_000);
    expect(after3h.research.points).toBe(8);
    expect(after3h.gained).toBe(3);
    expect(after3h.nextRpInSec).toBe(3590);

    // After 10 hours should cap at 10
    const after10h = applyLazyResearchRegen(player.research, T0 + 10 * RP_REGEN_INTERVAL_MS);
    expect(after10h.research.points).toBe(10);
    expect(after10h.nextRpInSec).toBeNull();
  });

  it('computes happiness tiers and productivity multipliers accurately', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Starter has 28 pop, 36 happiness -> content (1.0x), needs ceil(28*1.4)=40 -> +4 for Enthusiastic
    const m1 = computeCityMetrics(player, DEFAULT_GAME_DATA, T0);
    expect(m1.populationTotal).toBe(28);
    expect(m1.populationUsed).toBe(28);
    expect(m1.populationAvailable).toBe(0);
    expect(m1.happinessTier).toBe('content');
    expect(m1.productivityMultiplier).toBe(1.0);
    expect(m1.deltaToEnthusiastic).toBe(4);

    // Place one more Stone Obelisk (+18 happiness, 5s build time)
    const placed = executeCommand(
      player,
      { type: 'place_building', defId: 'stone_obelisk', col: 10, row: 10 },
      T0,
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;

    // After 5s construction finishes -> 54 happiness >= 40 -> Enthusiastic (1.2x)!
    const m2 = computeCityMetrics(placed.state, DEFAULT_GAME_DATA, T0 + 5_000);
    expect(m2.happinessTier).toBe('enthusiastic');
    expect(m2.productivityMultiplier).toBe(1.2);
    expect(m2.deltaToEnthusiastic).toBe(0);
  });
});
