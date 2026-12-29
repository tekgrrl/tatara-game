import type {
  AutoBattleClash,
  AutoBattleForecast,
  AutoBattleOutcomeLabel,
  AutoBattlePhase,
  AutoBattleReport,
  CampaignSectorDef,
  TerrainType,
  UnitDef,
  UnitType,
} from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import { createRng, type SeededRng } from './rng.js';

export const MAX_SQUAD_SIZE = 8;

interface TerrainProfile {
  hillsPct: number;
  forestPct: number;
  swampPct: number;
  plainsPct: number;
  dominant: TerrainType;
}

function analyzeSectorTerrain(sector: CampaignSectorDef): TerrainProfile {
  let hills = 0;
  let forest = 0;
  let swamp = 0;
  let plains = 0;
  let total = 0;

  for (const row of sector.terrainRows) {
    for (const tile of row) {
      total++;
      if (tile === 'hills') hills++;
      else if (tile === 'forest') forest++;
      else if (tile === 'swamp') swamp++;
      else plains++;
    }
  }

  const denom = Math.max(1, total);
  const hillsPct = hills / denom;
  const forestPct = forest / denom;
  const swampPct = swamp / denom;
  const plainsPct = plains / denom;

  let dominant: TerrainType = 'plains';
  if (hillsPct >= 0.14 && hillsPct >= forestPct && hillsPct >= swampPct) dominant = 'hills';
  else if (forestPct >= 0.14 && forestPct >= swampPct) dominant = 'forest';
  else if (swampPct >= 0.10) dominant = 'swamp';

  return { hillsPct, forestPct, swampPct, plainsPct, dominant };
}

function getCounterMultiplier(attacker: UnitDef, defender: UnitDef): number {
  if (attacker.id === 'archer' && defender.role === 'heavy') return 1.25;
  if (attacker.id === 'slinger' && defender.role === 'heavy') return 1.2;
  if (attacker.id === 'spearfighter' && defender.role === 'fast') return 1.3;
  if (attacker.id === 'warrior' && defender.role === 'light') return 1.25;
  if (attacker.id === 'horseman' && defender.role === 'ranged') return 1.3;
  if (attacker.bonusAgainst && attacker.bonusAgainst === defender.id) return 1.25;
  return 1.0;
}

function getTerrainMultiplier(
  attacker: UnitDef,
  defender: UnitDef,
  terrain: TerrainProfile,
): number {
  let mult = 1.0;
  if (attacker.id === 'archer' && terrain.hillsPct >= 0.08) {
    mult *= 1.2;
  } else if (attacker.role === 'ranged' && terrain.hillsPct >= 0.08) {
    mult *= 1.15;
  }
  if (attacker.role === 'fast' && terrain.swampPct >= 0.1) {
    mult *= 0.88;
  }
  if ((defender.role === 'light' || defender.role === 'heavy') && terrain.forestPct >= 0.12) {
    mult *= 0.9;
  }
  return Number(mult.toFixed(2));
}

function pickRngReason(
  deltaPct: number,
  attacker: UnitDef,
  terrain: TerrainProfile,
  rng: SeededRng,
): string {
  const sign = deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`;

  if (deltaPct >= 8) {
    const pool =
      attacker.role === 'ranged'
        ? terrain.hillsPct >= 0.08
          ? ['Sharp high-ground volley', 'Clean downhill arc']
          : ['Precision volley found a gap', 'Focused ranged barrage']
        : attacker.role === 'fast'
          ? ['Decisive flank charge', 'Lightning wedge strike']
          : ['Well-timed shield breach', 'Coordinated spear thrust'];
    return `${rng.pick(pool)} (${sign})`;
  }

  if (deltaPct >= 3) {
    const pool =
      attacker.role === 'ranged'
        ? ['Steady ranged pressure', 'Crisp arrow release']
        : ['Coordinated formation push', 'Solid footing on advance'];
    return `${rng.pick(pool)} (${sign})`;
  }

  if (deltaPct >= -2) {
    const pool = [
      'Disciplined shield wall exchange',
      'Measured tactical trading',
      'Even frontline contest',
    ];
    return `${rng.pick(pool)} (${sign})`;
  }

  if (deltaPct >= -7) {
    const pool = [
      'Uneven footing softened impact',
      'Glancing blow off shields',
      'Tight cover dulled the strike',
    ];
    return `${rng.pick(pool)} (${sign})`;
  }

  const lowPool =
    terrain.swampPct >= 0.1
      ? ['Boggy ground slowed the strike', 'Muddy footing broke momentum']
      : terrain.forestPct >= 0.12
        ? ['Dense brush blunted the strike', 'Tree cover deflected the volley']
        : ['Stiff defensive brace absorbed the blow', 'Crosswind threw off timing'];
  return `${rng.pick(lowPool)} (${sign})`;
}

interface SimCombatant {
  id: string;
  side: 'player' | 'enemy';
  def: UnitDef;
  hp: number;
  maxHp: number;
}

function expandEnemySquad(sector: CampaignSectorDef): UnitType[] {
  const list: UnitType[] = [];
  for (const slot of sector.enemyArmy) {
    for (let i = 0; i < slot.count; i++) {
      list.push(slot.unitType);
    }
  }
  return list;
}

function computeUnitPower(
  unit: UnitDef,
  opponents: readonly UnitDef[],
  terrain: TerrainProfile,
): number {
  const avgCounter =
    opponents.length > 0
      ? opponents.reduce((sum, opp) => sum + getCounterMultiplier(unit, opp), 0) / opponents.length
      : 1.0;
  const avgTerrain =
    opponents.length > 0
      ? opponents.reduce((sum, opp) => sum + getTerrainMultiplier(unit, opp, terrain), 0) /
        opponents.length
      : 1.0;
  const rangeFactor = unit.attackRange >= 4 ? 1.15 : unit.attackRange >= 3 ? 1.08 : 1.0;
  return Number(
    ((unit.maxHp * 1.1 + unit.attack * 2.2 + unit.defense * 1.2) * avgCounter * avgTerrain * rangeFactor).toFixed(
      1,
    ),
  );
}

function outcomeLabelFromProb(prob: number): AutoBattleOutcomeLabel {
  if (prob >= 85) return 'Decisive Victory';
  if (prob >= 65) return 'Favorable';
  if (prob >= 45) return 'Close Fight';
  if (prob >= 25) return 'Risky';
  return 'Unfavorable';
}

function selectTarget(attacker: SimCombatant, foes: SimCombatant[]): SimCombatant | undefined {
  const alive = foes.filter((f) => f.hp > 0);
  if (alive.length === 0) return undefined;
  return [...alive].sort((a, b) => {
    const cA = getCounterMultiplier(attacker.def, a.def);
    const cB = getCounterMultiplier(attacker.def, b.def);
    if (cB !== cA) return cB - cA;
    // Prefer finishing wounded targets, then lower defense
    if (a.hp !== b.hp) return a.hp - b.hp;
    return a.def.defense - b.def.defense;
  })[0];
}

function runSingleClash(
  attacker: SimCombatant,
  defender: SimCombatant,
  terrain: TerrainProfile,
  rng: SeededRng,
): AutoBattleClash {
  const hpFactor = 0.55 + 0.45 * (attacker.hp / attacker.maxHp);
  const rawBase = Math.max(1.5, attacker.def.attack * hpFactor - defender.def.defense * 0.4);
  const baseDamage = Number(rawBase.toFixed(2));
  const counterMultiplier = getCounterMultiplier(attacker.def, defender.def);
  const terrainMultiplier = getTerrainMultiplier(attacker.def, defender.def, terrain);

  // Bell-curved bounded triangular RNG in [0.85, 1.15] (-15% to +15%)
  const triangular = (rng.next() + rng.next()) / 2;
  const rngMultiplier = Number((0.85 + triangular * 0.3).toFixed(3));
  const rngDeltaPct = Math.round((rngMultiplier - 1) * 100);
  const rngReason = pickRngReason(rngDeltaPct, attacker.def, terrain, rng);

  const finalDamage = Math.max(
    1,
    Math.round(baseDamage * counterMultiplier * terrainMultiplier * rngMultiplier),
  );
  const defenderHpBefore = defender.hp;
  const defenderHpAfter = Math.max(0, defender.hp - finalDamage);
  defender.hp = defenderHpAfter;
  const eliminated = defenderHpAfter === 0;

  const sidePrefix = attacker.side === 'player' ? 'Your' : 'Enemy';
  const targetPrefix = defender.side === 'player' ? 'your' : 'enemy';
  const counterTag = counterMultiplier > 1 ? ' [Class Counter]' : '';
  const resultTag = eliminated
    ? ` — ${defender.def.name} defeated!`
    : ` (${defenderHpAfter}/${defender.maxHp} HP left).`;

  const narrative = `${sidePrefix} ${attacker.def.name} struck ${targetPrefix} ${defender.def.name} for ${finalDamage} dmg${counterTag}: ${rngReason}${resultTag}`;

  return {
    attackerSide: attacker.side,
    attackerName: attacker.def.name,
    attackerType: attacker.def.id,
    defenderName: defender.def.name,
    defenderType: defender.def.id,
    baseDamage,
    counterMultiplier,
    terrainMultiplier,
    rngMultiplier,
    rngDeltaPct,
    rngReason,
    finalDamage,
    defenderHpBefore,
    defenderHpAfter,
    eliminated,
    narrative,
  };
}

function runCoreSimulation(
  sector: CampaignSectorDef,
  squad: readonly UnitType[],
  seed: number,
  registry: GameDataRegistry,
): {
  outcome: 'victory' | 'defeat';
  phases: AutoBattlePhase[];
  playerSurvivors: UnitType[];
  playerCasualties: UnitType[];
  enemyTotalCount: number;
  enemyEliminatedCount: number;
} {
  const rng = createRng(seed);
  const terrain = analyzeSectorTerrain(sector);
  const enemyTypes = expandEnemySquad(sector);

  const playerUnits: SimCombatant[] = squad.map((t, idx) => {
    const def = registry.getUnit(t);
    return { id: `p_${idx}`, side: 'player', def, hp: def.maxHp, maxHp: def.maxHp };
  });
  const enemyUnits: SimCombatant[] = enemyTypes.map((t, idx) => {
    const def = registry.getUnit(t);
    return { id: `e_${idx}`, side: 'enemy', def, hp: def.maxHp, maxHp: def.maxHp };
  });

  const phases: AutoBattlePhase[] = [];

  // Phase 1: Opening Volley (ranged units exchange fire first)
  const rangedPlayers = playerUnits.filter((u) => u.def.attackRange > 1);
  const rangedEnemies = enemyUnits.filter((u) => u.def.attackRange > 1);
  if (rangedPlayers.length > 0 || rangedEnemies.length > 0) {
    const volleyClashes: AutoBattleClash[] = [];
    for (const u of rangedPlayers) {
      if (u.hp <= 0) continue;
      const target = selectTarget(u, enemyUnits);
      if (!target) break;
      volleyClashes.push(runSingleClash(u, target, terrain, rng));
    }
    for (const u of rangedEnemies) {
      if (u.hp <= 0) continue;
      const target = selectTarget(u, playerUnits);
      if (!target) break;
      volleyClashes.push(runSingleClash(u, target, terrain, rng));
    }
    if (volleyClashes.length > 0) {
      const pLeft = playerUnits.filter((u) => u.hp > 0).length;
      const eLeft = enemyUnits.filter((u) => u.hp > 0).length;
      phases.push({
        phaseNumber: phases.length + 1,
        title: 'Opening Volley',
        summary: `Ranged units traded fire before lines closed (${pLeft}/${playerUnits.length} allies vs ${eLeft}/${enemyUnits.length} enemies standing).`,
        clashes: volleyClashes,
      });
    }
  }

  const phaseTitles = [
    'Frontline Clash',
    'Flanking & Press',
    'Decisive Push',
    'Final Rout',
    'Last Stand',
  ];

  for (let round = 0; round < phaseTitles.length; round++) {
    const pAlive = playerUnits.filter((u) => u.hp > 0);
    const eAlive = enemyUnits.filter((u) => u.hp > 0);
    if (pAlive.length === 0 || eAlive.length === 0) break;

    const clashes: AutoBattleClash[] = [];
    // Order actors: faster & player initiative first
    const ordered: SimCombatant[] = [...pAlive, ...eAlive].sort((a, b) => {
      if (a.side !== b.side) return a.side === 'player' ? -1 : 1;
      return b.def.moveRange - a.def.moveRange || a.id.localeCompare(b.id);
    });

    for (const actor of ordered) {
      if (actor.hp <= 0) continue;
      const foes = actor.side === 'player' ? enemyUnits : playerUnits;
      const target = selectTarget(actor, foes);
      if (!target) break;
      clashes.push(runSingleClash(actor, target, terrain, rng));
    }

    if (clashes.length > 0) {
      const pRem = playerUnits.filter((u) => u.hp > 0).length;
      const eRem = enemyUnits.filter((u) => u.hp > 0).length;
      phases.push({
        phaseNumber: phases.length + 1,
        title: phaseTitles[round]!,
        summary: `${clashes.length} engagements resolved (${pRem}/${playerUnits.length} allies vs ${eRem}/${enemyUnits.length} enemies remaining).`,
        clashes,
      });
    }
  }

  const pAliveEnd = playerUnits.filter((u) => u.hp > 0);
  const eAliveEnd = enemyUnits.filter((u) => u.hp > 0);

  let outcome: 'victory' | 'defeat';
  if (eAliveEnd.length === 0) {
    outcome = 'victory';
  } else if (pAliveEnd.length === 0) {
    outcome = 'defeat';
  } else {
    const pHpRatio =
      pAliveEnd.reduce((s, u) => s + u.hp, 0) /
      Math.max(1, playerUnits.reduce((s, u) => s + u.maxHp, 0));
    const eHpRatio =
      eAliveEnd.reduce((s, u) => s + u.hp, 0) /
      Math.max(1, enemyUnits.reduce((s, u) => s + u.maxHp, 0));
    outcome = pHpRatio >= eHpRatio ? 'victory' : 'defeat';
  }

  const playerSurvivors = playerUnits.filter((u) => u.hp > 0).map((u) => u.def.id);
  const playerCasualties = playerUnits.filter((u) => u.hp <= 0).map((u) => u.def.id);
  const enemyEliminatedCount = enemyUnits.filter((u) => u.hp <= 0).length;

  return {
    outcome,
    phases,
    playerSurvivors,
    playerCasualties,
    enemyTotalCount: enemyUnits.length,
    enemyEliminatedCount,
  };
}

export function forecastAutoBattle(
  sector: CampaignSectorDef,
  squad: readonly UnitType[],
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): AutoBattleForecast {
  const terrain = analyzeSectorTerrain(sector);
  const enemyTypes = expandEnemySquad(sector);
  const enemyDefs = enemyTypes.map((t) => registry.getUnit(t));
  const playerDefs = squad.map((t) => registry.getUnit(t));

  const enemyEffectivePower = Number(
    enemyDefs
      .reduce((sum, u) => sum + computeUnitPower(u, playerDefs.length > 0 ? playerDefs : enemyDefs, terrain), 0)
      .toFixed(1),
  );
  const playerEffectivePower = Number(
    playerDefs.reduce((sum, u) => sum + computeUnitPower(u, enemyDefs, terrain), 0).toFixed(1),
  );

  const terrainNotes: string[] = [];
  if (terrain.hillsPct >= 0.08) {
    terrainNotes.push('Hills vantage: Archers gain +20% damage; Slingers gain +15%.');
  }
  if (terrain.forestPct >= 0.12) {
    terrainNotes.push('Forest cover: Light & Heavy melee defenders take 10% less damage.');
  }
  if (terrain.swampPct >= 0.1) {
    terrainNotes.push('Swamp ford: Horsemen lose 12% charge power; ranged fire excels across the marsh.');
  }
  if (terrainNotes.length === 0) {
    terrainNotes.push('Open Plains: Balanced terrain favoring straightforward unit counters.');
  }

  const matchupNotes: string[] = [];
  const hasEnemyHeavy = enemyDefs.some((d) => d.role === 'heavy');
  const hasEnemyFast = enemyDefs.some((d) => d.role === 'fast');
  const hasEnemyLight = enemyDefs.some((d) => d.role === 'light');
  const hasEnemyRanged = enemyDefs.some((d) => d.role === 'ranged');

  const hasPlayerArcher = playerDefs.some((d) => d.id === 'archer');
  const hasPlayerSpear = playerDefs.some((d) => d.id === 'spearfighter');
  const hasPlayerWarrior = playerDefs.some((d) => d.id === 'warrior');
  const hasPlayerHorse = playerDefs.some((d) => d.id === 'horseman');

  if (hasPlayerArcher && hasEnemyHeavy) {
    matchupNotes.push('Your Archers counter Enemy Heavy Warriors (+25% damage).');
  }
  if (hasPlayerSpear && hasEnemyFast) {
    matchupNotes.push('Your Spearfighters counter Enemy Horsemen (+30% damage).');
  }
  if (hasPlayerWarrior && hasEnemyLight) {
    matchupNotes.push('Your Bronze Warriors counter Enemy Spearfighters (+25% damage).');
  }
  if (hasPlayerHorse && hasEnemyRanged) {
    matchupNotes.push('Your Horsemen counter Enemy Ranged units (+30% damage).');
  }
  if (matchupNotes.length === 0 && squad.length > 0) {
    matchupNotes.push(
      `Balanced engagement: ${squad.length} allied unit${squad.length === 1 ? '' : 's'} vs ${enemyDefs.length} defenders.`,
    );
  }

  let tacticalTip: string;
  if (squad.length === 0) {
    if (terrain.hillsPct >= 0.08) {
      tacticalTip =
        'Levy 2 Spearfighters + 1–2 Archers/Slingers to hold the frontline and claim the Hills bonus.';
    } else if (hasEnemyHeavy) {
      tacticalTip = 'Levy Archers (+25% vs Heavy) behind Spearfighters before attacking.';
    } else {
      tacticalTip = `Levy at least ${Math.max(2, enemyDefs.length)} citizen units to outnumber ${sector.name}'s garrison.`;
    }
    return {
      sectorId: sector.id,
      squadSize: 0,
      maxSquadSize: MAX_SQUAD_SIZE,
      canFight: false,
      blockReason: 'Levy at least 1 citizen unit to form a Strike Squad.',
      winProbability: 0,
      outcomeLabel: 'Unfavorable',
      projectedCasualtiesMin: 0,
      projectedCasualtiesMax: 0,
      playerEffectivePower: 0,
      enemyEffectivePower,
      matchupNotes,
      terrainNotes,
      tacticalTip,
    };
  }

  // Calibrate win probability & projected casualty range with 9 deterministic sample seeds
  const sampleSeeds = [101, 203, 307, 409, 521, 631, 743, 857, 971];
  let sampleWins = 0;
  let minCas = squad.length;
  let maxCas = 0;

  for (const s of sampleSeeds) {
    const sim = runCoreSimulation(sector, squad, s, registry);
    if (sim.outcome === 'victory') sampleWins++;
    minCas = Math.min(minCas, sim.playerCasualties.length);
    maxCas = Math.max(maxCas, sim.playerCasualties.length);
  }

  const powerRatio = playerEffectivePower / Math.max(1, enemyEffectivePower);
  // Smooth logistic estimate blended with direct deterministic simulation rate
  const powerProb = Math.round(100 / (1 + Math.exp(-(powerRatio - 0.92) * 4.8)));
  const sampleProb = Math.round((sampleWins / sampleSeeds.length) * 100);
  const winProbability = Math.max(
    5,
    Math.min(98, Math.round(sampleProb * 0.65 + powerProb * 0.35)),
  );
  const outcomeLabel = outcomeLabelFromProb(winProbability);

  if (winProbability >= 85) {
    tacticalTip =
      'Overwhelming edge! Auto-Battle is safe and fast, with minimal projected casualties.';
  } else if (winProbability >= 65) {
    tacticalTip =
      terrain.hillsPct >= 0.08 && !hasPlayerArcher
        ? 'Favorable odds — adding an Archer (+20% on Hills) will further cut casualties.'
        : 'Solid advantage! Add 1 more unit if you want to minimize casualties.';
  } else if (winProbability >= 45) {
    tacticalTip =
      'Close fight! Levy 1–2 extra units for Auto-Battle or take Command Manually for terrain play.';
  } else {
    tacticalTip =
      squad.length < MAX_SQUAD_SIZE
        ? 'Outmatched right now — levy additional units (especially Archers/Spearfighters) before attacking.'
        : 'Tough garrison! Consider advancing to Bronze Age Warriors or Commanding Manually.';
  }

  return {
    sectorId: sector.id,
    squadSize: squad.length,
    maxSquadSize: MAX_SQUAD_SIZE,
    canFight: true,
    winProbability,
    outcomeLabel,
    projectedCasualtiesMin: minCas,
    projectedCasualtiesMax: maxCas,
    playerEffectivePower,
    enemyEffectivePower,
    matchupNotes,
    terrainNotes,
    tacticalTip,
  };
}

export function resolveAlgorithmicAutoBattle(
  sector: CampaignSectorDef,
  squad: readonly UnitType[],
  seed: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  options: { alreadyConquered?: boolean; rewardsOnCooldown?: boolean } = {},
): AutoBattleReport {
  const forecast = forecastAutoBattle(sector, squad, registry);
  const sim = runCoreSimulation(sector, squad, seed, registry);
  const isVictory = sim.outcome === 'victory';

  const paysOut = isVictory && !options.rewardsOnCooldown;

  const rewards = paysOut
    ? options.alreadyConquered
      ? {
          coins: Math.round((sector.rewards.coins ?? 0) * 0.25),
          supplies: Math.round((sector.rewards.supplies ?? 0) * 0.25),
        }
      : sector.rewards
    : undefined;
  const scoreReward = paysOut ? (options.alreadyConquered ? 10 : sector.scoreReward) : 0;

  return {
    seed,
    sectorId: sector.id,
    sectorName: sector.name,
    outcome: sim.outcome,
    forecastWinProbability: forecast.winProbability,
    phases: sim.phases,
    playerInitialCount: squad.length,
    playerSurvivors: sim.playerSurvivors,
    playerCasualties: sim.playerCasualties,
    enemyTotalCount: sim.enemyTotalCount,
    enemyEliminatedCount: sim.enemyEliminatedCount,
    rewardsGranted: paysOut,
    rewards,
    scoreReward,
  };
}
