import { describe, expect, it } from 'vitest';
import type { AutoBattleClash, BattleState, CampaignSectorStatus } from '@tatara/contracts';
import { CAMPAIGN_SECTORS, DEFAULT_GAME_DATA, UNITS } from '@tatara/game-data';
import {
  autoResolveBattle,
  buildSemanticObservation,
  createStarterPlayer,
  executeBattleAction,
  startBattle,
} from '@tatara/sim-core';
import {
  MAX_SQUAD_SIZE,
  buildBattleCellAriaLabel,
  computeMoveAndAttackOrders,
  computeRecommendedMoves,
  evaluateUnitLevyEligibility,
  extractRewardTokens,
  extractSectorTerrainBadges,
  formatArmySummary,
  formatAttackPreview,
  formatBattleOutcomeSummary,
  formatClashMathFormula,
  formatDamageRange,
  formatEraName,
  formatRewardsSummary,
  formatRngDeltaBadge,
  formatSquadList,
  formatVisibilityLabel,
  getActiveBattleUnit,
  getBattleCounts,
  getOutcomeBadgeClass,
  getTerrainMeta,
  getUnitAt,
  getUnitMeta,
  groupArmySlotTokens,
  groupSectorsByEra,
  groupSquadTokens,
  formatRefightStatus,
  moveBattleGridCursor,
} from './combatHelpers';

function makeSectorStatuses(): CampaignSectorStatus[] {
  return CAMPAIGN_SECTORS.map((sector, idx) => ({
    ...sector,
    conquered: idx === 0,
    conqueredAtMs: idx === 0 ? 1_700_000_000_000 : null,
    locked: idx > 1,
    lockReason: idx > 1 ? 'Conquer the previous sector first.' : null,
    nextRewardAtMs: idx === 0 ? 1_700_086_400_000 : null,
  }));
}

function makeActiveBattle(sectorIndex = 0, seed = 42): BattleState {
  const sector = CAMPAIGN_SECTORS[sectorIndex]!;
  return startBattle(sector, sector.playerArmy, seed, `test_battle_${sector.id}`, DEFAULT_GAME_DATA);
}

describe('combatHelpers', () => {
  describe('terrain, unit, army, and reward formatting', () => {
    it('provides non-color-only terrain symbols and bonuses', () => {
      expect(getTerrainMeta('plains')).toMatchObject({
        label: 'Plains',
        shortCode: 'PL',
        moveCost: 1,
      });
      expect(getTerrainMeta('forest')).toMatchObject({
        label: 'Forest',
        shortCode: 'FR',
        bonusShort: '+2 DEF',
        moveCost: 1,
      });
      expect(getTerrainMeta('hills')).toMatchObject({
        label: 'Hills',
        shortCode: 'HL',
        bonusShort: '+2 RNG',
        moveCost: 1,
      });
      expect(getTerrainMeta('swamp')).toMatchObject({
        label: 'Swamp',
        shortCode: 'SW',
        moveCost: 2,
      });
    });

    it('provides clear unit metadata including archer, army summaries, squad lists, and reward strings', () => {
      expect(getUnitMeta('spearfighter').shortCode).toBe('SP');
      expect(getUnitMeta('slinger').roleLabel).toContain('Ranged');
      expect(getUnitMeta('archer')).toMatchObject({
        name: 'Archer',
        shortCode: 'AR',
        symbol: '➶',
      });
      expect(getUnitMeta('warrior').bonusSummary).toContain('Spearfighter');
      expect(getUnitMeta('horseman').bonusSummary).toContain('Ranged');

      expect(
        formatArmySummary([
          { unitType: 'spearfighter', count: 2 },
          { unitType: 'archer', count: 1 },
        ]),
      ).toBe('2× Spearfighter, 1× Archer');
      expect(formatArmySummary([])).toBe('None');

      expect(formatSquadList(['spearfighter', 'archer', 'spearfighter', 'slinger'])).toBe(
        '2× Spearfighter, 1× Archer, 1× Slinger',
      );
      expect(formatSquadList([])).toBe('None');

      const flint = CAMPAIGN_SECTORS[0]!;
      const rewardsStr = formatRewardsSummary(flint.rewards, flint.scoreReward);
      expect(rewardsStr).toContain('120 Coins');
      expect(rewardsStr).toContain('80 Supplies');
      expect(rewardsStr).toContain('5 Stone');
      expect(rewardsStr).toContain('+60 Score');
    });

    it('extracts visual sector terrain badges, unit tokens, and compact reward chips for the 3-step HCI flow', () => {
      const flint = CAMPAIGN_SECTORS[0]!;
      const terrainBadges = extractSectorTerrainBadges(flint.terrainRows);
      expect(terrainBadges.map((b) => b.type)).toContain('forest');
      expect(terrainBadges.map((b) => b.type)).toContain('hills');

      const enemyTokens = groupArmySlotTokens(flint.enemyArmy);
      expect(enemyTokens).toEqual([
        expect.objectContaining({ unitType: 'spearfighter', shortCode: 'SP', count: 2 }),
      ]);

      const squadTokens = groupSquadTokens(['spearfighter', 'archer', 'spearfighter']);
      expect(squadTokens).toEqual([
        expect.objectContaining({ unitType: 'spearfighter', count: 2 }),
        expect.objectContaining({ unitType: 'archer', count: 1 }),
      ]);

      const rewardTokens = extractRewardTokens(flint.rewards, flint.scoreReward);
      expect(rewardTokens.map((t) => t.kind)).toEqual(['coins', 'supplies', 'good', 'score']);
      expect(rewardTokens[0]!.shortText).toContain('120');
      expect(rewardTokens[2]!.shortText).toBe('5 Stone');
    });

    it('groups campaign sectors cleanly in Stone -> Bronze -> Iron era order', () => {
      const groups = groupSectorsByEra(makeSectorStatuses());
      expect(groups.map((g) => g.era)).toEqual(['stone_age', 'bronze_age', 'iron_age']);
      expect(groups.map((g) => g.eraLabel)).toEqual(['Stone Age', 'Bronze Age', 'Iron Age']);
      expect(groups[0]!.sectors).toHaveLength(2);
      expect(groups[0]!.conqueredCount).toBe(1);
      expect(groups[1]!.sectors).toHaveLength(1);
      expect(groups[2]!.sectors).toHaveLength(1);
      expect(formatEraName('iron_age')).toBe('Iron Age');
    });
  });

  describe('citizen levy eligibility and rationalizable auto-battle formatting', () => {
    it('evaluates Stone Age levy eligibility, workshop draft preview, and Bronze Age locks', () => {
      const nowMs = 1_700_000_000_000;
      const state = createStarterPlayer(
        { id: 'p_levy', name: 'Founder', cityName: 'Hearthstone', controller: 'human', nowMs },
        DEFAULT_GAME_DATA,
      );
      const obs = buildSemanticObservation(state, nowMs, DEFAULT_GAME_DATA);

      const spear = UNITS.find((u) => u.id === 'spearfighter')!;
      const archer = UNITS.find((u) => u.id === 'archer')!;
      const warrior = UNITS.find((u) => u.id === 'warrior')!;

      const spearCheck = evaluateUnitLevyEligibility(spear, state, obs);
      expect(spearCheck.canLevy).toBe(true);
      expect(spearCheck.willDraftWorkshops).toBe(true);
      expect(spearCheck.projectedStaffingPct).toBeLessThan(100);
      expect(spearCheck.projectedStaffingPct).toBeGreaterThanOrEqual(50);

      const archerCheck = evaluateUnitLevyEligibility(archer, state, obs);
      expect(archerCheck.canLevy).toBe(true);

      const warriorCheck = evaluateUnitLevyEligibility(warrior, state, obs);
      expect(warriorCheck.canLevy).toBe(false);
      expect(warriorCheck.reason).toContain('Bronze Age');

      const fullState = {
        ...state,
        army: {
          squad: Array.from({ length: MAX_SQUAD_SIZE }, () => 'spearfighter' as const),
        },
      };
      const fullCheck = evaluateUnitLevyEligibility(spear, fullState, obs);
      expect(fullCheck.canLevy).toBe(false);
      expect(fullCheck.reason).toContain('Squad full');
    });

    it('formats RNG variance pills, outcome classes, visibility labels, and exact damage math formulas', () => {
      expect(getOutcomeBadgeClass('Decisive Victory')).toBe('badge-ready');
      expect(getOutcomeBadgeClass('Close Fight')).toBe('badge-warning');
      expect(getOutcomeBadgeClass('Unfavorable')).toBe('badge-danger');
      expect(formatVisibilityLabel('full')).toContain('All enemy units visible');

      expect(formatRngDeltaBadge(11, 'Sharp high-ground volley')).toEqual({
        label: '+11% · Sharp high-ground volley',
        symbol: '▲',
        tone: 'positive',
      });
      expect(formatRngDeltaBadge(1, 'Disciplined shield exchange')).toEqual({
        label: '+1% · Disciplined shield exchange',
        symbol: '•',
        tone: 'neutral',
      });
      expect(formatRngDeltaBadge(-10, 'Boggy brush blunted strike')).toEqual({
        label: '-10% · Boggy brush blunted strike',
        symbol: '▼',
        tone: 'negative',
      });

      const clash: AutoBattleClash = {
        attackerSide: 'player',
        attackerName: 'Archer',
        attackerType: 'archer',
        defenderName: 'Bronze Warrior',
        defenderType: 'warrior',
        baseDamage: 4.5,
        counterMultiplier: 1.25,
        terrainMultiplier: 1.2,
        rngMultiplier: 1.1,
        rngDeltaPct: 10,
        rngReason: 'Sharp high-ground volley',
        finalDamage: 7,
        defenderHpBefore: 12,
        defenderHpAfter: 5,
        eliminated: false,
        narrative: 'Your Archer loosed a sharp volley into Bronze Warrior.',
      };
      const formula = formatClashMathFormula(clash);
      expect(formula).toContain('Base 4.5 × Counter 1.25× × Terrain 1.20× × Roll 1.10× (+10%) = 7 dmg');
      expect(formula).toContain('HP 12 → 5');
    });
  });

  describe('battle grid inspection, ARIA labels, and keyboard cursor', () => {
    it('computes battle unit counts, active unit, and rich cell ARIA labels', () => {
      const battle = makeActiveBattle(0);
      const active = getActiveBattleUnit(battle);
      expect(active).not.toBeNull();
      expect(active!.owner).toBe('player');

      const counts = getBattleCounts(battle);
      expect(counts).toEqual({
        playerAlive: 3,
        playerTotal: 3,
        enemyAlive: 2,
        enemyTotal: 2,
      });

      const activeLabel = buildBattleCellAriaLabel({
        battle,
        col: active!.col,
        row: active!.row,
        unit: active,
        activeUnit: active,
        legalMove: null,
        legalAttack: null,
      });
      expect(activeLabel).toContain(`Column ${active!.col}, Row ${active!.row}`);
      expect(activeLabel).toContain(`Active unit: Your ${active!.name}`);
      expect(activeLabel).toContain(`${active!.hp} of ${active!.maxHp} HP`);

      const firstMove = battle.legalMoves[0]!;
      const moveLabel = buildBattleCellAriaLabel({
        battle,
        col: firstMove.col,
        row: firstMove.row,
        unit: getUnitAt(battle, firstMove.col, firstMove.row),
        activeUnit: active,
        legalMove: firstMove,
        legalAttack: null,
      });
      expect(moveLabel).toContain('Reachable move tile');
      expect(moveLabel).toContain('Press Enter to move');
    });

    it('moves cursor strictly within 8x6 battlefield bounds', () => {
      expect(moveBattleGridCursor({ col: 0, row: 0 }, 'ArrowLeft', 8, 6)).toEqual({
        col: 0,
        row: 0,
      });
      expect(moveBattleGridCursor({ col: 0, row: 0 }, 'ArrowUp', 8, 6)).toEqual({
        col: 0,
        row: 0,
      });
      expect(moveBattleGridCursor({ col: 7, row: 5 }, 'ArrowRight', 8, 6)).toEqual({
        col: 7,
        row: 5,
      });
      expect(moveBattleGridCursor({ col: 7, row: 5 }, 'ArrowDown', 8, 6)).toEqual({
        col: 7,
        row: 5,
      });
      expect(moveBattleGridCursor({ col: 3, row: 2 }, 'Home', 8, 6, false)).toEqual({
        col: 0,
        row: 2,
      });
      expect(moveBattleGridCursor({ col: 3, row: 2 }, 'End', 8, 6, false)).toEqual({
        col: 7,
        row: 2,
      });
      expect(moveBattleGridCursor({ col: 3, row: 2 }, 'Home', 8, 6, true)).toEqual({
        col: 0,
        row: 0,
      });
      expect(moveBattleGridCursor({ col: 3, row: 2 }, 'End', 8, 6, true)).toEqual({
        col: 7,
        row: 5,
      });
      expect(moveBattleGridCursor({ col: 3, row: 2 }, 'Enter', 8, 6)).toBeNull();
    });
  });

  describe('tactical attack previews, move recommendations, and outcome summaries', () => {
    it('formats damage ranges and lethal attack previews clearly', () => {
      expect(formatDamageRange(4, 4)).toBe('4 dmg');
      expect(formatDamageRange(3, 6)).toBe('3–6 dmg');

      const preview = formatAttackPreview(
        {
          targetUnitId: 'enemy_spearfighter_1',
          targetName: 'Spearfighter',
          targetCol: 5,
          targetRow: 2,
          estimatedMinDamage: 4,
          estimatedMaxDamage: 6,
          terrainNote: 'Target in Forest +2 DEF',
          bonusNote: '+3 vs Spearfighter',
        },
        {
          id: 'enemy_spearfighter_1',
          owner: 'enemy',
          unitType: 'spearfighter',
          name: 'Spearfighter',
          role: 'light',
          col: 5,
          row: 2,
          hp: 4,
          maxHp: 10,
          attack: 5,
          defense: 4,
          moveRange: 3,
          attackRange: 1,
          bonusAttack: 3,
          hasActedThisRound: false,
        },
      );
      expect(preview.isLethalGuaranteed).toBe(true);
      expect(preview.isLethalPossible).toBe(true);
      expect(preview.headline).toContain('Defeats target!');
      expect(preview.detail).toContain('+3 vs Spearfighter');
      expect(preview.detail).toContain('Forest +2 DEF');
    });

    it('recommends tactical moves and move-and-attack orders when enemies are in strike reach', () => {
      const battle = makeActiveBattle(0);
      const recMoves = computeRecommendedMoves(battle, 4);
      expect(recMoves.length).toBeGreaterThan(0);
      expect(recMoves.length).toBeLessThanOrEqual(4);
      expect(recMoves[0]!.reason.length).toBeGreaterThan(0);

      const active = getActiveBattleUnit(battle)!;
      const firstMove = battle.legalMoves[0]!;
      const closeBattle: BattleState = {
        ...battle,
        legalAttacks: [],
        units: battle.units.map((u) =>
          u.owner === 'enemy' && u.id === battle.units.find((x) => x.owner === 'enemy')!.id
            ? { ...u, col: firstMove.col + 1, row: firstMove.row }
            : u,
        ),
      };
      const orders = computeMoveAndAttackOrders(closeBattle, 3);
      expect(orders.length).toBeGreaterThanOrEqual(1);
      expect(orders[0]!.estimatedMinDamage).toBeGreaterThanOrEqual(1);
      expect(orders[0]!.estimatedMaxDamage).toBeGreaterThanOrEqual(orders[0]!.estimatedMinDamage);
      expect(active.owner).toBe('player');
    });

    it('formats victory summary with earned rewards after auto-resolving a battle', () => {
      const battle = makeActiveBattle(0);
      const firstMove = battle.legalMoves[0]!;
      const moved = executeBattleAction(battle, {
        type: 'move',
        col: firstMove.col,
        row: firstMove.row,
      });
      expect(moved.ok).toBe(true);
      if (!moved.ok) return;

      const resolved = autoResolveBattle(moved.battle);
      expect(['victory', 'defeat']).toContain(resolved.status);

      const summary = formatBattleOutcomeSummary(resolved);
      if (resolved.status === 'victory') {
        expect(summary.tone).toBe('victory');
        expect(summary.title).toContain('Victory');
        expect(summary.rewardsText).toContain('120 Coins');
        expect(summary.rewardsText).toContain('5 Stone');
      } else {
        expect(summary.tone).toBe('defeat');
        expect(summary.rewardsText).toBeNull();
      }
    });
  });

  it('explains when refighting a conquered sector pays out again', () => {
    const [conquered, open] = makeSectorStatuses();
    const readyAt = conquered!.nextRewardAtMs!;
    expect(formatRefightStatus(open!, readyAt)).toBeNull();
    expect(formatRefightStatus(conquered!, readyAt - 90 * 60_000)).toContain('1h 30m');
    expect(formatRefightStatus(conquered!, readyAt)).toContain('available now');
  });
});
