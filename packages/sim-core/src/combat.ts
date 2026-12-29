import type {
  ArmySlot,
  BattleAction,
  BattleState,
  BattleUnit,
  CampaignSectorDef,
  LegalBattleAttack,
  LegalBattleMove,
  TerrainType,
  UnitType,
} from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import { createRng, type SeededRng } from './rng.js';

export function getTerrainAt(
  battle: Pick<BattleState, 'gridWidth' | 'gridHeight' | 'terrain'>,
  col: number,
  row: number,
): TerrainType {
  if (row < 0 || row >= battle.gridHeight || col < 0 || col >= battle.gridWidth) {
    return 'plains';
  }
  return battle.terrain[row]?.[col] ?? 'plains';
}

export function getTerrainMoveCost(terrain: TerrainType): number {
  return terrain === 'swamp' ? 2 : 1;
}

export function manhattanDistance(c1: number, r1: number, c2: number, r2: number): number {
  return Math.abs(c1 - c2) + Math.abs(r1 - r2);
}

export interface DamageEstimate {
  min: number;
  max: number;
  terrainNote: string;
  bonusNote: string | null;
}

export function estimateBattleDamage(
  battle: Pick<BattleState, 'gridWidth' | 'gridHeight' | 'terrain'>,
  attacker: BattleUnit,
  defender: BattleUnit,
): DamageEstimate {
  const atkTerrain = getTerrainAt(battle, attacker.col, attacker.row);
  const defTerrain = getTerrainAt(battle, defender.col, defender.row);

  let effectiveAttack = attacker.attack;
  let effectiveDefense = defender.defense;
  const terrainNotes: string[] = [];

  if (attacker.attackRange > 1 && atkTerrain === 'hills') {
    effectiveAttack += 2;
    terrainNotes.push('Hills +2 Ranged ATK');
  }
  if (defTerrain === 'forest') {
    effectiveDefense += 2;
    terrainNotes.push('Target in Forest +2 DEF');
  }

  let bonusNote: string | null = null;
  if (attacker.bonusAgainst && attacker.bonusAgainst === defender.unitType && attacker.bonusAttack > 0) {
    effectiveAttack += attacker.bonusAttack;
    bonusNote = `+${attacker.bonusAttack} vs ${defender.name}`;
  }

  // Wounded units deal slightly less damage, minimum 50% strength
  const hpFactor = 0.5 + 0.5 * (attacker.hp / attacker.maxHp);
  const rawBase = Math.max(1.5, (effectiveAttack * hpFactor) - effectiveDefense * 0.45);

  const min = Math.max(1, Math.floor(rawBase));
  const max = Math.max(min + 1, Math.ceil(rawBase + 1));

  return {
    min,
    max,
    terrainNote: terrainNotes.length > 0 ? terrainNotes.join('; ') : 'Open terrain',
    bonusNote,
  };
}

export function getLegalBattleMoves(
  battle: Pick<BattleState, 'gridWidth' | 'gridHeight' | 'terrain' | 'units' | 'activeUnitId' | 'hasMovedThisTurn' | 'status'>,
  unitId?: string,
): LegalBattleMove[] {
  if (battle.status !== 'active') return [];
  const targetId = unitId ?? battle.activeUnitId;
  if (!targetId) return [];
  if (!unitId && battle.hasMovedThisTurn) return [];

  const unit = battle.units.find((u) => u.id === targetId && u.hp > 0);
  if (!unit) return [];

  const occupied = new Set<string>();
  for (const u of battle.units) {
    if (u.hp > 0 && u.id !== unit.id) {
      occupied.add(`${u.col},${u.row}`);
    }
  }

  // Dijkstra BFS over grid tiles within unit.moveRange
  const bestCost = new Map<string, number>();
  const startKey = `${unit.col},${unit.row}`;
  bestCost.set(startKey, 0);
  const queue: Array<{ col: number; row: number; cost: number }> = [
    { col: unit.col, row: unit.row, cost: 0 },
  ];

  const moves: LegalBattleMove[] = [];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const curr = queue.shift()!;
    const currKey = `${curr.col},${curr.row}`;
    if (curr.cost > (bestCost.get(currKey) ?? Infinity)) continue;

    if (curr.cost > 0) {
      moves.push({
        col: curr.col,
        row: curr.row,
        terrain: getTerrainAt(battle, curr.col, curr.row),
        moveCost: curr.cost,
      });
    }

    const neighbors = [
      { col: curr.col + 1, row: curr.row },
      { col: curr.col - 1, row: curr.row },
      { col: curr.col, row: curr.row + 1 },
      { col: curr.col, row: curr.row - 1 },
    ];

    for (const n of neighbors) {
      if (n.col < 0 || n.row < 0 || n.col >= battle.gridWidth || n.row >= battle.gridHeight) {
        continue;
      }
      const key = `${n.col},${n.row}`;
      if (occupied.has(key)) continue;
      const stepCost = getTerrainMoveCost(getTerrainAt(battle, n.col, n.row));
      const nextCost = curr.cost + stepCost;
      if (nextCost <= unit.moveRange && nextCost < (bestCost.get(key) ?? Infinity)) {
        bestCost.set(key, nextCost);
        queue.push({ col: n.col, row: n.row, cost: nextCost });
      }
    }
  }

  moves.sort((a, b) => a.row - b.row || a.col - b.col);
  return moves;
}

export function getLegalBattleAttacks(
  battle: Pick<BattleState, 'gridWidth' | 'gridHeight' | 'terrain' | 'units' | 'activeUnitId' | 'status'>,
  unitId?: string,
): LegalBattleAttack[] {
  if (battle.status !== 'active') return [];
  const targetId = unitId ?? battle.activeUnitId;
  if (!targetId) return [];

  const attacker = battle.units.find((u) => u.id === targetId && u.hp > 0);
  if (!attacker) return [];

  const attacks: LegalBattleAttack[] = [];
  for (const defender of battle.units) {
    if (defender.hp <= 0 || defender.owner === attacker.owner) continue;
    const dist = manhattanDistance(attacker.col, attacker.row, defender.col, defender.row);
    if (dist <= attacker.attackRange) {
      const est = estimateBattleDamage(battle, attacker, defender);
      attacks.push({
        targetUnitId: defender.id,
        targetName: defender.name,
        targetCol: defender.col,
        targetRow: defender.row,
        estimatedMinDamage: est.min,
        estimatedMaxDamage: est.max,
        terrainNote: est.terrainNote,
        bonusNote: est.bonusNote,
      });
    }
  }

  attacks.sort((a, b) => b.estimatedMaxDamage - a.estimatedMaxDamage || a.targetUnitId.localeCompare(b.targetUnitId));
  return attacks;
}

function hydrateLegalActions(battle: BattleState): BattleState {
  if (battle.status !== 'active' || !battle.activeUnitId) {
    return { ...battle, legalMoves: [], legalAttacks: [] };
  }
  const active = battle.units.find((u) => u.id === battle.activeUnitId && u.hp > 0);
  if (!active || active.owner !== 'player') {
    return { ...battle, legalMoves: [], legalAttacks: [] };
  }
  return {
    ...battle,
    legalMoves: getLegalBattleMoves(battle),
    legalAttacks: getLegalBattleAttacks(battle),
  };
}

function checkBattleOutcome(battle: BattleState): BattleState {
  if (battle.status !== 'active') return battle;
  const playerAlive = battle.units.some((u) => u.owner === 'player' && u.hp > 0);
  const enemyAlive = battle.units.some((u) => u.owner === 'enemy' && u.hp > 0);

  if (!enemyAlive) {
    return {
      ...battle,
      status: 'victory',
      activeUnitId: null,
      hasMovedThisTurn: false,
      legalMoves: [],
      legalAttacks: [],
      log: [...battle.log, `Victory! Your forces conquered ${battle.sectorName}.`],
    };
  }
  if (!playerAlive) {
    return {
      ...battle,
      status: 'defeat',
      activeUnitId: null,
      hasMovedThisTurn: false,
      legalMoves: [],
      legalAttacks: [],
      log: [...battle.log, `Defeat at ${battle.sectorName}. Regroup and try another formation.`],
    };
  }
  return battle;
}

function selectNextActiveUnit(battle: BattleState): BattleState {
  const checked = checkBattleOutcome(battle);
  if (checked.status !== 'active') return checked;

  const findNext = (units: BattleUnit[]): BattleUnit | undefined => {
    // Player units act first each round, then enemy units, ordered by speed (moveRange desc) then id
    const ready = units.filter((u) => u.hp > 0 && !u.hasActedThisRound);
    ready.sort((a, b) => {
      if (a.owner !== b.owner) return a.owner === 'player' ? -1 : 1;
      return b.moveRange - a.moveRange || a.id.localeCompare(b.id);
    });
    return ready[0];
  };

  let next = findNext(checked.units);
  if (next) {
    return {
      ...checked,
      activeUnitId: next.id,
      hasMovedThisTurn: false,
    };
  }

  // Start new round
  const resetUnits = checked.units.map((u) => ({ ...u, hasActedThisRound: false }));
  const nextRound = checked.round + 1;
  next = findNext(resetUnits);
  return {
    ...checked,
    round: nextRound,
    units: resetUnits,
    activeUnitId: next?.id ?? null,
    hasMovedThisTurn: false,
    log: [...checked.log, `— Round ${nextRound} begins —`],
  };
}

function resolveAttack(
  battle: BattleState,
  attackerId: string,
  targetUnitId: string,
  rng: SeededRng,
): BattleState {
  const attacker = battle.units.find((u) => u.id === attackerId && u.hp > 0);
  const defender = battle.units.find((u) => u.id === targetUnitId && u.hp > 0);
  if (!attacker || !defender) return battle;

  const est = estimateBattleDamage(battle, attacker, defender);
  const dmg = est.min + Math.floor(rng.next() * (est.max - est.min + 1));
  const newDefHp = Math.max(0, defender.hp - dmg);
  const logEntries = [...battle.log];
  const bonusStr = est.bonusNote ? ` (${est.bonusNote})` : '';
  logEntries.push(
    `${attacker.owner === 'player' ? 'Your' : 'Enemy'} ${attacker.name} attacks ${defender.name} for ${dmg} dmg${bonusStr} (${newDefHp}/${defender.maxHp} HP).`,
  );

  let newAtkHp = attacker.hp;
  // Melee counter-attack if defender survives and is adjacent & melee capable
  const dist = manhattanDistance(attacker.col, attacker.row, defender.col, defender.row);
  if (newDefHp > 0 && dist <= defender.attackRange && attacker.attackRange === 1) {
    const defUpdated = { ...defender, hp: newDefHp };
    const counterEst = estimateBattleDamage(battle, defUpdated, attacker);
    const counterDmg = Math.max(1, Math.floor((counterEst.min + counterEst.max) / 4));
    newAtkHp = Math.max(0, attacker.hp - counterDmg);
    logEntries.push(
      `${defender.name} retaliates against ${attacker.name} for ${counterDmg} dmg (${newAtkHp}/${attacker.maxHp} HP).`,
    );
  }

  const updatedUnits = battle.units.map((u) => {
    if (u.id === defender.id) return { ...u, hp: newDefHp };
    if (u.id === attacker.id) return { ...u, hp: newAtkHp, hasActedThisRound: true };
    return u;
  });

  return {
    ...battle,
    units: updatedUnits,
    log: logEntries,
    hasMovedThisTurn: false,
  };
}

function runAITurnForUnit(battle: BattleState, rng: SeededRng): BattleState {
  const unit = battle.units.find((u) => u.id === battle.activeUnitId && u.hp > 0);
  if (!unit) return selectNextActiveUnit(battle);

  const enemies = battle.units.filter((u) => u.hp > 0 && u.owner !== unit.owner);
  if (enemies.length === 0) return checkBattleOutcome(battle);

  let current = battle;
  const isRanged = unit.attackRange > 1;

  const scoreTile = (col: number, row: number, terrain: TerrainType): number => {
    const nearestDist = Math.min(
      ...enemies.map((e) => manhattanDistance(col, row, e.col, e.row)),
    );
    const canAttackFromHere = nearestDist <= unit.attackRange;
    const threats = enemies.filter(
      (e) => manhattanDistance(col, row, e.col, e.row) <= e.moveRange + e.attackRange,
    ).length;
    const terrainBonus =
      (isRanged && terrain === 'hills' ? 8 : 0) +
      (!isRanged && terrain === 'forest' ? 6 : 0) -
      (terrain === 'swamp' ? 2 : 0);

    if (isRanged && canAttackFromHere) {
      // Ranged units prefer firing from safe standoff range (2..attackRange) rather than melee adjacency
      const safeRangeBonus = Math.min(nearestDist, unit.attackRange) * 5;
      const meleePenalty = nearestDist === 1 ? -16 : 0;
      return 34 + safeRangeBonus + meleePenalty - threats * 4 + terrainBonus;
    }

    if (canAttackFromHere) {
      return 34 - nearestDist * 3 - threats * 2 + terrainBonus;
    }

    // Cannot attack this turn: advance toward enemy while avoiding a free 2v1 alpha strike early;
    // from round 3 onward, commit aggressively so battles never stalemate.
    const threatPenalty =
      current.round >= 3
        ? 0
        : isRanged
          ? threats * 10
          : terrain === 'forest'
            ? threats * 3
            : threats * 7;
    return -nearestDist * 4 - threatPenalty + terrainBonus;
  };

  // Check if we can already attack before moving
  let attacks = getLegalBattleAttacks(current, unit.id);
  const currentNearestDist = Math.min(
    ...enemies.map((e) => manhattanDistance(unit.col, unit.row, e.col, e.row)),
  );
  const shouldConsiderMove =
    !current.hasMovedThisTurn && (attacks.length === 0 || (isRanged && currentNearestDist === 1));

  // Also consider moving to get into range, kite away from melee, or claim better terrain
  const moves = shouldConsiderMove ? getLegalBattleMoves(current, unit.id) : [];
  if (moves.length > 0) {
    const stayScore = scoreTile(unit.col, unit.row, getTerrainAt(current, unit.col, unit.row));
    let bestMove: LegalBattleMove | null = null;
    let bestScore = attacks.length > 0 || current.round < 3 ? stayScore : -Infinity;

    for (const m of moves) {
      const score = scoreTile(m.col, m.row, m.terrain);
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
    }

    if (bestMove) {
      current = {
        ...current,
        hasMovedThisTurn: true,
        units: current.units.map((u) =>
          u.id === unit.id ? { ...u, col: bestMove.col, row: bestMove.row } : u,
        ),
        log: [
          ...current.log,
          `${unit.owner === 'player' ? 'Your' : 'Enemy'} ${unit.name} moves to (${bestMove.col},${bestMove.row}).`,
        ],
      };
      attacks = getLegalBattleAttacks(current, unit.id);
    }
  }

  if (attacks.length > 0) {
    // Prefer finishing off a low-HP target, else highest damage
    const bestAttack = [...attacks].sort((a, b) => {
      const uA = current.units.find((u) => u.id === a.targetUnitId)!;
      const uB = current.units.find((u) => u.id === b.targetUnitId)!;
      const killA = a.estimatedMinDamage >= uA.hp ? 1 : 0;
      const killB = b.estimatedMinDamage >= uB.hp ? 1 : 0;
      return killB - killA || b.estimatedMaxDamage - a.estimatedMaxDamage;
    })[0]!;
    current = resolveAttack(current, unit.id, bestAttack.targetUnitId, rng);
  } else {
    current = {
      ...current,
      units: current.units.map((u) => (u.id === unit.id ? { ...u, hasActedThisRound: true } : u)),
      log: [
        ...current.log,
        `${unit.owner === 'player' ? 'Your' : 'Enemy'} ${unit.name} holds position.`,
      ],
    };
  }

  return selectNextActiveUnit(current);
}

function advanceEnemyTurns(battle: BattleState, rng: SeededRng): BattleState {
  let current = battle;
  let guard = 0;
  while (current.status === 'active' && guard < 40) {
    guard++;
    const active = current.units.find((u) => u.id === current.activeUnitId && u.hp > 0);
    if (!active) {
      current = selectNextActiveUnit(current);
      continue;
    }
    if (active.owner === 'player') break;
    current = runAITurnForUnit(current, rng);
  }
  return hydrateLegalActions(current);
}

function normalizeArmySlots(
  input: readonly ArmySlot[] | readonly UnitType[],
): ArmySlot[] {
  if (input.length === 0) return [];
  if (typeof input[0] === 'string') {
    const counts = new Map<UnitType, number>();
    for (const u of input as readonly UnitType[]) {
      counts.set(u, (counts.get(u) ?? 0) + 1);
    }
    return [...counts.entries()].map(([unitType, count]) => ({ unitType, count }));
  }
  return [...(input as readonly ArmySlot[])];
}

function spawnArmy(
  slots: readonly ArmySlot[],
  owner: 'player' | 'enemy',
  gridWidth: number,
  gridHeight: number,
  registry: GameDataRegistry,
): BattleUnit[] {
  const units: BattleUnit[] = [];
  let idx = 1;
  const backCol = owner === 'player' ? 0 : gridWidth - 1;
  const frontCol = owner === 'player' ? 1 : gridWidth - 2;
  const preferredRows = [1, 3, 2, 4, 0, 5];

  for (const slot of slots) {
    const def = registry.getUnit(slot.unitType);
    for (let i = 0; i < slot.count; i++) {
      const occupied = (c: number, r: number) => units.some((u) => u.col === c && u.row === r);
      const primaryCol = def.attackRange > 1 ? backCol : frontCol;
      const secondaryCol = primaryCol === backCol ? frontCol : backCol;

      let finalCol = primaryCol;
      let finalRow = preferredRows[units.length % preferredRows.length]!;
      let placed = false;

      if (!occupied(finalCol, finalRow)) {
        placed = true;
      }
      if (!placed) {
        for (const r of preferredRows) {
          if (r < gridHeight && !occupied(primaryCol, r)) {
            finalCol = primaryCol;
            finalRow = r;
            placed = true;
            break;
          }
        }
      }
      if (!placed) {
        for (const r of preferredRows) {
          if (r < gridHeight && !occupied(secondaryCol, r)) {
            finalCol = secondaryCol;
            finalRow = r;
            placed = true;
            break;
          }
        }
      }

      units.push({
        id: `${owner}_${def.id}_${idx++}`,
        owner,
        unitType: def.id,
        name: def.name,
        role: def.role,
        col: finalCol,
        row: finalRow,
        hp: def.maxHp,
        maxHp: def.maxHp,
        attack: def.attack,
        defense: def.defense,
        moveRange: def.moveRange,
        attackRange: def.attackRange,
        bonusAgainst: def.bonusAgainst,
        bonusAttack: def.bonusAttack,
        hasActedThisRound: false,
      });
    }
  }
  return units;
}

export function startBattle(
  sector: CampaignSectorDef,
  playerArmy: readonly ArmySlot[] | readonly UnitType[] = sector.playerArmy,
  seed = 1337,
  battleId = `battle_${sector.id}_${seed}`,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): BattleState {
  const playerSlots = normalizeArmySlots(playerArmy);
  const playerUnits = spawnArmy(playerSlots, 'player', sector.gridWidth, sector.gridHeight, registry);
  const enemyUnits = spawnArmy(
    sector.enemyArmy,
    'enemy',
    sector.gridWidth,
    sector.gridHeight,
    registry,
  );

  const initial: BattleState = {
    id: battleId,
    sectorId: sector.id,
    sectorName: sector.name,
    era: sector.era,
    gridWidth: sector.gridWidth,
    gridHeight: sector.gridHeight,
    terrain: sector.terrainRows.map((row) => [...row]),
    round: 1,
    status: 'active',
    activeUnitId: null,
    hasMovedThisTurn: false,
    units: [...playerUnits, ...enemyUnits],
    legalMoves: [],
    legalAttacks: [],
    log: [
      `Battle for ${sector.name} begins! ${playerUnits.length} allied units vs ${enemyUnits.length} enemy defenders.`,
    ],
    rewards: sector.rewards,
    scoreReward: sector.scoreReward,
    seed,
  };

  const withActive = selectNextActiveUnit(initial);
  return hydrateLegalActions(withActive);
}

export type BattleActionResult =
  | { ok: true; battle: BattleState }
  | { ok: false; error: string };

export function executeBattleAction(
  battle: BattleState,
  action: BattleAction,
): BattleActionResult {
  if (battle.status !== 'active') {
    return { ok: false, error: `Battle has already ended (${battle.status}).` };
  }
  const active = battle.units.find((u) => u.id === battle.activeUnitId && u.hp > 0);
  if (!active || active.owner !== 'player') {
    return { ok: false, error: 'No active player unit available.' };
  }

  // Deterministic RNG derived from battle seed + round + log length
  const rng = createRng((battle.seed + battle.round * 97 + battle.log.length * 31) | 0);
  let next = battle;

  switch (action.type) {
    case 'move': {
      if (battle.hasMovedThisTurn) {
        return { ok: false, error: `${active.name} has already moved this turn.` };
      }
      const legalMoves = getLegalBattleMoves(battle);
      const chosen = legalMoves.find((m) => m.col === action.col && m.row === action.row);
      if (!chosen) {
        return {
          ok: false,
          error: `Tile (${action.col},${action.row}) is not a legal move for ${active.name}.`,
        };
      }

      next = {
        ...battle,
        hasMovedThisTurn: true,
        units: battle.units.map((u) =>
          u.id === active.id ? { ...u, col: chosen.col, row: chosen.row } : u,
        ),
        log: [
          ...battle.log,
          `Your ${active.name} moved to (${chosen.col},${chosen.row}) [${chosen.terrain}].`,
        ],
      };

      // If no targets are in attack range after moving, complete this unit's turn automatically
      const postMoveAttacks = getLegalBattleAttacks(next, active.id);
      if (postMoveAttacks.length === 0) {
        next = {
          ...next,
          units: next.units.map((u) =>
            u.id === active.id ? { ...u, hasActedThisRound: true } : u,
          ),
          hasMovedThisTurn: false,
        };
        next = selectNextActiveUnit(next);
        next = advanceEnemyTurns(next, rng);
        return { ok: true, battle: next };
      }

      return { ok: true, battle: hydrateLegalActions(next) };
    }

    case 'attack': {
      // Support optional move-then-attack in a single action if provided
      if (action.moveToCol !== undefined && action.moveToRow !== undefined) {
        if (battle.hasMovedThisTurn) {
          return { ok: false, error: `${active.name} has already moved this turn.` };
        }
        const legalMoves = getLegalBattleMoves(battle);
        const moveTile = legalMoves.find(
          (m) => m.col === action.moveToCol && m.row === action.moveToRow,
        );
        if (!moveTile) {
          return {
            ok: false,
            error: `Cannot move to (${action.moveToCol},${action.moveToRow}) before attacking.`,
          };
        }
        next = {
          ...battle,
          hasMovedThisTurn: true,
          units: battle.units.map((u) =>
            u.id === active.id ? { ...u, col: moveTile.col, row: moveTile.row } : u,
          ),
          log: [
            ...battle.log,
            `Your ${active.name} advanced to (${moveTile.col},${moveTile.row}).`,
          ],
        };
      }

      const legalAttacks = getLegalBattleAttacks(next, active.id);
      const chosen = legalAttacks.find((a) => a.targetUnitId === action.targetUnitId);
      if (!chosen) {
        return {
          ok: false,
          error: `Target ${action.targetUnitId} is not within attack range of ${active.name}.`,
        };
      }

      next = resolveAttack(next, active.id, chosen.targetUnitId, rng);
      next = selectNextActiveUnit(next);
      next = advanceEnemyTurns(next, rng);
      return { ok: true, battle: next };
    }

    case 'wait': {
      next = {
        ...battle,
        units: battle.units.map((u) =>
          u.id === active.id ? { ...u, hasActedThisRound: true } : u,
        ),
        hasMovedThisTurn: false,
        log: [...battle.log, `Your ${active.name} holds position.`],
      };
      next = selectNextActiveUnit(next);
      next = advanceEnemyTurns(next, rng);
      return { ok: true, battle: next };
    }
  }
}

export function autoResolveBattle(battle: BattleState): BattleState {
  if (battle.status !== 'active') return battle;
  const rng = createRng((battle.seed + battle.round * 131 + battle.log.length * 17) | 0);
  let current: BattleState = {
    ...battle,
    log: [...battle.log, 'Auto-Resolve engaged — commanders take over!'],
  };

  let steps = 0;
  while (current.status === 'active' && steps < 200) {
    steps++;
    current = runAITurnForUnit(current, rng);
  }

  return hydrateLegalActions(current);
}
