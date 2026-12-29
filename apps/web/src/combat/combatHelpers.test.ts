import { describe, expect, it } from 'vitest';
import type { BattleState, CampaignSectorStatus } from '@tatara/contracts';
import { CAMPAIGN_SECTORS, DEFAULT_GAME_DATA } from '@tatara/game-data';
import { autoResolveBattle, executeBattleAction, startBattle } from '@tatara/sim-core';
import {
  buildBattleCellAriaLabel,
  computeMoveAndAttackOrders,
  computeRecommendedMoves,
  formatArmySummary,
  formatAttackPreview,
  formatBattleOutcomeSummary,
  formatDamageRange,
  formatEraName,
  formatRewardsSummary,
  getActiveBattleUnit,
  getBattleCounts,
  getTerrainMeta,
  getUnitAt,
  getUnitMeta,
  groupSectorsByEra,
  moveBattleGridCursor,
} from './combatHelpers';

function makeSectorStatuses(): CampaignSectorStatus[] {
  return CAMPAIGN_SECTORS.map((sector, idx) => ({
    ...sector,
    conquered: idx === 0,
    conqueredAtMs: idx === 0 ? 1_700_000_000_000 : null,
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

    it('provides clear unit metadata, army summaries, and reward strings', () => {
      expect(getUnitMeta('spearfighter').shortCode).toBe('SP');
      expect(getUnitMeta('slinger').roleLabel).toContain('Ranged');
      expect(getUnitMeta('warrior').bonusSummary).toContain('Spearfighter');
      expect(getUnitMeta('horseman').bonusSummary).toContain('Slinger');

      expect(
        formatArmySummary([
          { unitType: 'spearfighter', count: 2 },
          { unitType: 'slinger', count: 1 },
        ]),
      ).toBe('2× Spearfighter, 1× Slinger');
      expect(formatArmySummary([])).toBe('None');

      const flint = CAMPAIGN_SECTORS[0]!;
      const rewardsStr = formatRewardsSummary(flint.rewards, flint.scoreReward);
      expect(rewardsStr).toContain('120 Coins');
      expect(rewardsStr).toContain('80 Supplies');
      expect(rewardsStr).toContain('5 Stone');
      expect(rewardsStr).toContain('+60 Score');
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

      // Position an enemy close enough for a move-and-attack order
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
});
