import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import { forecastAutoBattle, resolveAlgorithmicAutoBattle } from '../auto-battle.js';
import { createStarterPlayer } from '../city.js';
import { computeCityMetrics } from '../economy.js';
import { executeCommand } from '../engine.js';
import { buildSemanticObservation } from '../semantic.js';

describe('Citizen Levy Strike Squads & Algorithmic Auto-Battle with Rationalizable RNG', () => {
  const T0 = 1_700_000_000_000;

  it('levies Stone Age citizen units with temporary workshop draft multiplier and restores 100% on dismiss', () => {
    let state = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Starter has 28 total pop, 28 used by Hunter Camp, 0 free pop, 120 supplies

    // Levy 2 Spearfighters + 1 Archer + 1 Slinger (5+5+6+5 = 21 pop, 5+5+10+5 = 25 supplies)
    for (const unitType of ['spearfighter', 'spearfighter', 'archer', 'slinger'] as const) {
      const res = executeCommand(state, { type: 'levy_unit', unitType }, T0);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
    }

    expect(state.army?.squad).toEqual(['spearfighter', 'spearfighter', 'archer', 'slinger']);
    expect(state.inventory.supplies).toBe(120 - 25);

    // Bronze Age Warrior is locked in Stone Age
    const lockedRes = executeCommand(state, { type: 'levy_unit', unitType: 'warrior' }, T0);
    expect(lockedRes.ok).toBe(false);
    if (!lockedRes.ok) expect(lockedRes.code).toBe('TECH_LOCKED');

    // Workshop staffing multiplier reflects temporary draft (clamped at 50% floor)
    const metrics = computeCityMetrics(state, DEFAULT_GAME_DATA, T0);
    expect(metrics.populationLevy).toBe(21);
    expect(metrics.populationAvailable).toBe(-21);
    expect(metrics.staffingMultiplier).toBe(0.5);

    // Semantic observation exposes levied count, staffingMultiplier, and plain-language alert
    const obs = buildSemanticObservation(state, T0);
    expect(obs.population.levied).toBe(21);
    expect(obs.population.staffingMultiplier).toBe(0.5);
    expect(obs.alerts.some((a) => a.includes('Citizen levy drafted workers'))).toBe(true);

    // Production collection scales supplies by staffingMultiplier (Hunter 5m base 7 * 1.0 content * 0.5 staffing = 4)
    const hunter = state.city.buildings.find((b) => b.defId === 'hunter')!;
    const startProd = executeCommand(
      state,
      { type: 'start_production', instanceId: hunter.instanceId, optionId: 'trophy_5m' },
      T0,
    );
    expect(startProd.ok).toBe(true);
    if (!startProd.ok) return;
    const collectProd = executeCommand(
      startProd.state,
      { type: 'collect_building', instanceId: hunter.instanceId },
      T0 + 300_000,
    );
    expect(collectProd.ok).toBe(true);
    if (!collectProd.ok) return;
    expect(collectProd.state.inventory.supplies).toBe(95 + 4);

    // Dismissing all 4 units returns citizens and restores staffingMultiplier to 1.0
    let dismissed = collectProd.state;
    for (let i = 0; i < 4; i++) {
      const dRes = executeCommand(dismissed, { type: 'dismiss_unit', index: 0 }, T0 + 300_000);
      expect(dRes.ok).toBe(true);
      if (!dRes.ok) return;
      dismissed = dRes.state;
    }
    expect(dismissed.army?.squad).toHaveLength(0);
    const afterMetrics = computeCityMetrics(dismissed, DEFAULT_GAME_DATA, T0 + 300_000);
    expect(afterMetrics.populationLevy).toBe(0);
    expect(afterMetrics.staffingMultiplier).toBe(1.0);
  });

  it('still allows placing 0-pop buildings (Dirt Trail, Hut, Stone Obelisk) when citizen levy makes available population negative, while blocking worker-requiring workshops', () => {
    let state = createStarterPlayer({ id: 'p2', name: 'Founder', nowMs: T0 });
    // Levy 3 Spearfighters (15 pop drafted from Hunter Camp -> available = -15, staffingMultiplier < 1)
    for (let i = 0; i < 3; i++) {
      const res = executeCommand(state, { type: 'levy_unit', unitType: 'spearfighter' }, T0);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
    }

    const metrics = computeCityMetrics(state, DEFAULT_GAME_DATA, T0);
    expect(metrics.populationAvailable).toBe(-15);
    expect(metrics.staffingMultiplier).toBeLessThan(1);

    // Semantic observation legalActions must still offer 0-pop buildings (hut, stone_obelisk) and NOT hunter
    const obs = buildSemanticObservation(state, T0);
    expect(
      obs.legalActions.some(
        (a) => a.command.type === 'place_building' && a.command.defId === 'hut',
      ),
    ).toBe(true);
    expect(
      obs.legalActions.some(
        (a) => a.command.type === 'place_building' && a.command.defId === 'stone_obelisk',
      ),
    ).toBe(true);
    expect(
      obs.legalActions.some(
        (a) => a.command.type === 'place_building' && a.command.defId === 'hunter',
      ),
    ).toBe(false);

    // Placing Dirt Trail, Hut, and Stone Obelisk all succeed even with negative available population!
    const roadRes = executeCommand(
      state,
      { type: 'place_building', defId: 'dirt_trail', col: 4, row: 7 },
      T0,
    );
    expect(roadRes.ok).toBe(true);
    if (!roadRes.ok) return;

    const hutRes = executeCommand(
      roadRes.state,
      { type: 'place_building', defId: 'hut', col: 2, row: 5, rotation: 180 },
      T0,
    );
    expect(hutRes.ok).toBe(true);
    if (!hutRes.ok) return;

    const obeliskRes = executeCommand(
      hutRes.state,
      { type: 'place_building', defId: 'stone_obelisk', col: 11, row: 11 },
      T0,
    );
    expect(obeliskRes.ok).toBe(true);
    if (!obeliskRes.ok) return;

    // Placing Hunter Camp (populationRequired: 28) is cleanly rejected with clear free-pop + drafted message
    const hunterRes = executeCommand(
      obeliskRes.state,
      { type: 'place_building', defId: 'hunter', col: 8, row: 8, rotation: 0 },
      T0,
    );
    expect(hunterRes.ok).toBe(false);
    if (!hunterRes.ok) {
      expect(hunterRes.code).toBe('INSUFFICIENT_POPULATION');
      expect(hunterRes.error).toContain('28 free population');
      expect(hunterRes.error).toContain('have 0 free');
      expect(hunterRes.error).toContain('drafted from workshops');
    }
  });

  it('produces accurate pre-battle forecasts that update dynamically with squad composition', () => {
    const flint = DEFAULT_GAME_DATA.getCampaignSector('flint_ridge')!;
    const emptyForecast = forecastAutoBattle(flint, [], DEFAULT_GAME_DATA);
    expect(emptyForecast.canFight).toBe(false);
    expect(emptyForecast.winProbability).toBe(0);
    expect(emptyForecast.blockReason).toBeTruthy();

    const smallForecast = forecastAutoBattle(flint, ['spearfighter'], DEFAULT_GAME_DATA);
    const strongForecast = forecastAutoBattle(
      flint,
      ['spearfighter', 'spearfighter', 'archer', 'slinger'],
      DEFAULT_GAME_DATA,
    );
    expect(strongForecast.canFight).toBe(true);
    expect(strongForecast.winProbability).toBeGreaterThan(smallForecast.winProbability);
    expect(strongForecast.winProbability).toBeGreaterThanOrEqual(80);
    expect(strongForecast.terrainNotes.length).toBeGreaterThan(0);
    expect(strongForecast.tacticalTip.length).toBeGreaterThan(0);
  });

  it('resolves algorithmic auto-battle deterministically with bounded ±15% RNG and named rationales', () => {
    const flint = DEFAULT_GAME_DATA.getCampaignSector('flint_ridge')!;
    const squad = ['spearfighter', 'spearfighter', 'archer', 'slinger'] as const;

    const r1 = resolveAlgorithmicAutoBattle(flint, squad, 4242, DEFAULT_GAME_DATA);
    const r2 = resolveAlgorithmicAutoBattle(flint, squad, 4242, DEFAULT_GAME_DATA);
    expect(r1).toEqual(r2);
    expect(r1.outcome).toBe('victory');
    expect(r1.phases.length).toBeGreaterThanOrEqual(2);
    expect(r1.phases[0]!.title).toBe('Opening Volley');
    expect(r1.playerSurvivors.length + r1.playerCasualties.length).toBe(4);
    expect(r1.rewardsGranted).toBe(true);

    // Every clash has strictly bounded ±15% RNG, named rationale, and exact auditable damage math
    for (const phase of r1.phases) {
      expect(phase.clashes.length).toBeGreaterThan(0);
      for (const clash of phase.clashes) {
        expect(clash.rngMultiplier).toBeGreaterThanOrEqual(0.85);
        expect(clash.rngMultiplier).toBeLessThanOrEqual(1.15);
        expect(clash.rngDeltaPct).toBeGreaterThanOrEqual(-15);
        expect(clash.rngDeltaPct).toBeLessThanOrEqual(15);
        expect(clash.rngReason).toMatch(/\([+-]?\d+%\)/);
        const expectedFinal = Math.max(
          1,
          Math.round(
            clash.baseDamage *
              clash.counterMultiplier *
              clash.terrainMultiplier *
              clash.rngMultiplier,
          ),
        );
        expect(clash.finalDamage).toBe(expectedFinal);
      }
    }

    // Verify Archer gets +25% counter vs Heavy Warrior and +20% on Hills (Copper Quarry)
    const copper = DEFAULT_GAME_DATA.getCampaignSector('copper_quarry')!;
    const archerRun = resolveAlgorithmicAutoBattle(
      copper,
      ['archer', 'archer', 'spearfighter', 'spearfighter'],
      777,
      DEFAULT_GAME_DATA,
    );
    const archerVsWarrior = archerRun.phases
      .flatMap((p) => p.clashes)
      .find((c) => c.attackerType === 'archer' && c.defenderType === 'warrior');
    expect(archerVsWarrior).toBeDefined();
    if (archerVsWarrior) {
      expect(archerVsWarrior.counterMultiplier).toBe(1.25);
      // Hills (+20% = 1.2) * Forest cover on Heavy defender (0.9) = 1.08
      expect(archerVsWarrior.terrainMultiplier).toBe(1.08);
    }
  });
});
