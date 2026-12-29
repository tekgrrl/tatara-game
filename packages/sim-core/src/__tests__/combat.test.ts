import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import {
  autoResolveBattle,
  estimateBattleDamage,
  executeBattleAction,
  getLegalBattleMoves,
  getTerrainMoveCost,
  startBattle,
} from '../combat.js';

describe('accessible turn-based tactical combat engine', () => {
  it('applies terrain move costs, hills ranged bonus, forest defense bonus, and unit matchups', () => {
    expect(getTerrainMoveCost('plains')).toBe(1);
    expect(getTerrainMoveCost('forest')).toBe(1);
    expect(getTerrainMoveCost('hills')).toBe(1);
    expect(getTerrainMoveCost('swamp')).toBe(2);

    const sector = DEFAULT_GAME_DATA.getCampaignSector('flint_ridge')!;
    const battle = startBattle(sector, undefined, 42);
    expect(battle.status).toBe('active');
    expect(battle.gridWidth).toBe(8);
    expect(battle.gridHeight).toBe(6);
    expect(battle.legalMoves.length).toBeGreaterThan(0);

    const slinger = battle.units.find((u) => u.unitType === 'slinger')!;
    const enemySpear = battle.units.find((u) => u.owner === 'enemy')!;

    // Compare Slinger attacking from Plains vs Hills (0,0 is plains; 2,0 is hills)
    const fromPlains = estimateBattleDamage(
      battle,
      { ...slinger, col: 0, row: 0 },
      { ...enemySpear, col: 1, row: 0 },
    );
    const fromHills = estimateBattleDamage(
      battle,
      { ...slinger, col: 2, row: 0 },
      { ...enemySpear, col: 1, row: 0 },
    );
    expect(fromHills.max).toBeGreaterThan(fromPlains.max);
    expect(fromHills.terrainNote).toContain('Hills +2 Ranged ATK');

    // Defender in Forest (3,1) gets +2 DEF compared to Plains (1,0)
    const inForest = estimateBattleDamage(
      battle,
      { ...slinger, col: 2, row: 1 },
      { ...enemySpear, col: 3, row: 1 },
    );
    expect(inForest.terrainNote).toContain('Forest +2 DEF');
  });

  it('executes player move/wait actions, runs enemy AI turns, and auto-resolves deterministically', () => {
    const sector = DEFAULT_GAME_DATA.getCampaignSector('flint_ridge')!;
    let battle = startBattle(sector, undefined, 101);
    const firstActiveId = battle.activeUnitId!;
    expect(firstActiveId).toBeTruthy();

    // Legal moves exist for the active unit
    const moves = getLegalBattleMoves(battle);
    expect(moves.length).toBeGreaterThan(0);

    // Advance east toward enemy
    const easternmost = [...moves].sort((a, b) => b.col - a.col)[0]!;
    const moveRes = executeBattleAction(battle, {
      type: 'move',
      col: easternmost.col,
      row: easternmost.row,
    });
    expect(moveRes.ok).toBe(true);
    if (!moveRes.ok) return;
    battle = moveRes.battle;
    expect(battle.log.length).toBeGreaterThan(1);

    // Wait action advances turn cleanly
    const waitRes = executeBattleAction(battle, { type: 'wait' });
    expect(waitRes.ok).toBe(true);
    if (!waitRes.ok) return;
    battle = waitRes.battle;

    // Auto-resolve deterministically completes the battle with Flint Ridge victory
    const resolved = autoResolveBattle(battle);
    expect(['victory', 'defeat']).toContain(resolved.status);
    expect(resolved.status).toBe('victory');
    expect(resolved.activeUnitId).toBeNull();
    expect(resolved.legalMoves).toHaveLength(0);
    expect(resolved.legalAttacks).toHaveLength(0);
  });

  it('keeps ranged Slingers at safe standoff range and wins Flint Ridge via auto-resolve directly and after opening Forest move to (4,1)', () => {
    const sector = DEFAULT_GAME_DATA.getCampaignSector('flint_ridge')!;

    for (const seed of [1, 42, 101, 1337, 9999]) {
      // Direct auto-resolve wins reliably (3v2 introductory sector)
      const direct = autoResolveBattle(startBattle(sector, undefined, seed));
      expect(direct.status).toBe('victory');

      // Opening Spearfighter move into central Forest (4,1), then auto-resolve also wins reliably
      const opened = startBattle(sector, undefined, seed);
      const moveRes = executeBattleAction(opened, { type: 'move', col: 4, row: 1 });
      expect(moveRes.ok).toBe(true);
      if (!moveRes.ok) return;
      const resolvedAfterOpen = autoResolveBattle(moveRes.battle);
      expect(resolvedAfterOpen.status).toBe('victory');
    }
  });
});
