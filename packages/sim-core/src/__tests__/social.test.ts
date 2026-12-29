import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA, PERSONAS } from '@tatara/game-data';
import { createStarterPlayer } from '../city.js';
import { computeCityMetrics } from '../economy.js';
import { executeCommand } from '../engine.js';
import { createRng } from '../rng.js';
import { buildSemanticObservation } from '../semantic.js';
import { applyAidToCity, getAidRewardCoins, POLISH_DURATION_MS } from '../social.js';
import { renderPersonaDialogue } from '../utility-ai.js';

describe('social economy mechanics (Motivate, Polish, Aid rewards, Persona dialogue)', () => {
  const T0 = 1_700_000_000_000;

  it('returns era-scaled coin rewards for neighbor aid', () => {
    expect(getAidRewardCoins('stone_age')).toBe(20);
    expect(getAidRewardCoins('bronze_age')).toBe(40);
    expect(getAidRewardCoins('iron_age')).toBe(80);
  });

  it('polishes a happiness building for 2x happiness over 12 hours and expires cleanly afterward', () => {
    const player = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Starter has 28 pop, 36 happiness (2 Stone Obelisks x 18) -> content (1.0x)
    const before = computeCityMetrics(player, DEFAULT_GAME_DATA, T0);
    expect(before.happinessProvided).toBe(36);
    expect(before.happinessTier).toBe('content');

    // First aid on content city prioritizes polishing a Stone Obelisk -> +18 extra = 54 -> enthusiastic!
    const aid1 = applyAidToCity(player, 'Kenji', T0);
    expect(aid1.aidType).toBe('polish');
    expect(aid1.aidedBuildingName).toBe('Stone Obelisk');
    expect(aid1.aidedBuildingId).toBeTruthy();

    const polishedBuilding = aid1.state.city.buildings.find(
      (b) => b.instanceId === aid1.aidedBuildingId,
    )!;
    expect(polishedBuilding.polishedUntilMs).toBe(T0 + POLISH_DURATION_MS);

    const duringPolish = computeCityMetrics(aid1.state, DEFAULT_GAME_DATA, T0 + 3600_000);
    expect(duringPolish.happinessProvided).toBe(54);
    expect(duringPolish.happinessTier).toBe('enthusiastic');
    expect(duringPolish.productivityMultiplier).toBe(1.2);

    // Semantic observation surfaces polishedUntilMs and [Polished 2x] tag
    const obsDuring = buildSemanticObservation(aid1.state, T0 + 3600_000);
    const obsObelisk = obsDuring.buildings.find((b) => b.instanceId === aid1.aidedBuildingId)!;
    expect(obsObelisk.polishedUntilMs).toBe(T0 + POLISH_DURATION_MS);
    expect(obsObelisk.summary).toContain('[Polished 2x]');

    // After 12 hours, polish expires and happiness returns to 36
    const afterExpiry = computeCityMetrics(aid1.state, DEFAULT_GAME_DATA, T0 + POLISH_DURATION_MS);
    expect(afterExpiry.happinessProvided).toBe(36);
    expect(afterExpiry.happinessTier).toBe('content');

    const obsAfter = buildSemanticObservation(aid1.state, T0 + POLISH_DURATION_MS);
    const obsObeliskAfter = obsAfter.buildings.find((b) => b.instanceId === aid1.aidedBuildingId)!;
    expect(obsObeliskAfter.polishedUntilMs).toBeNull();
    expect(obsObeliskAfter.summary).not.toContain('[Polished 2x]');
  });

  it('motivates residential and production buildings for 2x yield on top of happiness and clears on collection', () => {
    let state = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // First aid polishes a Stone Obelisk -> city becomes Enthusiastic (1.2x)
    const aid1 = applyAidToCity(state, 'Kenji', T0);
    expect(aid1.aidType).toBe('polish');
    state = aid1.state;

    // Start Hunter production (7 supplies in 5m) so it has high motivation priority
    const hunter = state.city.buildings.find((b) => b.defId === 'hunter')!;
    const startRes = executeCommand(
      state,
      { type: 'start_production', instanceId: hunter.instanceId, optionId: 'trophy_5m' },
      T0,
    );
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    state = startRes.state;

    // Second aid (now Enthusiastic) motivates the active Hunter Camp!
    const aid2 = applyAidToCity(state, 'Elena', T0);
    expect(aid2.aidType).toBe('motivate');
    expect(aid2.aidedBuildingId).toBe(hunter.instanceId);
    state = aid2.state;

    // Third aid motivates a Hut (6 base coins)
    const aid3 = applyAidToCity(state, 'Maren', T0);
    expect(aid3.aidType).toBe('motivate');
    expect(aid3.aidedBuildingName).toBe('Hut');
    const motivatedHutId = aid3.aidedBuildingId!;
    state = aid3.state;

    // Semantic observation reports motivated: true and [Motivated 2x]
    const obs = buildSemanticObservation(state, T0);
    const obsHunter = obs.buildings.find((b) => b.instanceId === hunter.instanceId)!;
    expect(obsHunter.motivated).toBe(true);
    expect(obsHunter.summary).toContain('[Motivated 2x]');

    // Collect single motivated Hunter at T0 + 5m:
    // base 7 supplies * 1.2 (enthusiastic) * 2 (motivated) = 16.8 -> Math.round = 17 supplies!
    const T5m = T0 + 300_000;
    const collectHunter = executeCommand(
      state,
      { type: 'collect_building', instanceId: hunter.instanceId },
      T5m,
    );
    expect(collectHunter.ok).toBe(true);
    if (!collectHunter.ok) return;
    expect(collectHunter.state.inventory.supplies).toBe(120 + 17);
    const postHunter = collectHunter.state.city.buildings.find(
      (b) => b.instanceId === hunter.instanceId,
    )!;
    expect(postHunter.motivatedBy).toBeNull();

    // Collect all remaining (2 Huts: 1 motivated = round(6 * 1.2 * 2) = 14, 1 normal = round(6 * 1.2) = 7 -> +21 coins)
    const collectAll = executeCommand(collectHunter.state, { type: 'collect_all' }, T5m);
    expect(collectAll.ok).toBe(true);
    if (!collectAll.ok) return;
    expect(collectAll.state.inventory.coins).toBe(200 + 14 + 7);
    const postHut = collectAll.state.city.buildings.find((b) => b.instanceId === motivatedHutId)!;
    expect(postHut.motivatedBy).toBeNull();
  });

  it('returns aidType none when all eligible buildings are already motivated/polished', () => {
    let state = createStarterPlayer({ id: 'p1', name: 'Founder', nowMs: T0 });
    // Starter has 2 huts, 1 hunter, 2 obelisks = 5 aidable buildings
    for (let i = 0; i < 5; i++) {
      const res = applyAidToCity(state, `Neighbor${i}`, T0);
      expect(res.aidType).not.toBe('none');
      state = res.state;
    }
    const sixth = applyAidToCity(state, 'Neighbor6', T0);
    expect(sixth.aidType).toBe('none');
    expect(sixth.aidedBuildingId).toBeNull();
  });

  it('provides starter goods pouches and Phase 4 persona dialogue templates for all 5 personas', () => {
    const human = createStarterPlayer({ id: 'h1', name: 'Founder', nowMs: T0 });
    expect(human.inventory.goods.lumber).toBeGreaterThan(0);
    expect(human.inventory.goods.stone).toBeGreaterThan(0);

    const rng = createRng(7);
    for (const persona of PERSONAS) {
      const npc = createStarterPlayer({
        id: `npc_${persona.id}`,
        name: persona.name,
        controller: 'utility_ai',
        personaId: persona.id,
        nowMs: T0,
      });
      const totalGoods = Object.values(npc.inventory.goods).reduce((a, b) => a + b, 0);
      expect(totalGoods).toBeGreaterThanOrEqual(15);

      for (const eventType of ['neighbor_aided', 'trade_posted', 'trade_accepted'] as const) {
        const line = renderPersonaDialogue(
          persona,
          eventType,
          {
            city: `${persona.name}'s Valley`,
            partner: 'Founder',
            building: 'Stone Obelisk',
            offer: '5 copper',
            request: '5 lumber',
          },
          rng,
        );
        expect(line).toBeTruthy();
        expect(line).not.toContain('{');
      }
    }
  });
});
