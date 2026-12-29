import {
  LLMActionChoiceSchema,
  type BuildingDef,
  type BuildingStatusSummary,
  type GameCommand,
  type LegalAction,
  type LLMActionChoice,
  type PlayerState,
  type SemanticObservation,
  type TechProgressSummary,
} from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import {
  applyLazyResearchRegen,
  canAfford,
  computeCityMetrics,
  formatResourceBundle,
  getBuildingStatus,
} from './economy.js';
import { isBuildingUnlockedForPlayer } from './engine.js';
import {
  countBoxedInTiles,
  findPlacementCandidates,
  formatFacingDirection,
  getAvailableExpansionPlots,
  getEntranceInfo,
  getRotatedFootprint,
  planRoadExtension,
  planRoadToBuilding,
  planUnboxingMove,
} from './grid.js';

/** Road actions at or above EXTEND_ROAD_PRIORITY are planned routes, not decorative paving. */
export const EXTEND_ROAD_PRIORITY = 72;
export const RECONNECT_ROAD_PRIORITY = 95;

export interface SemanticObservationOptions {
  /** Keeps action list concise (ideal for 3B-8B local LLM context windows). Default: true. */
  compactActions?: boolean;
  /** Maximum build candidates per building definition. Default: 1. */
  maxSlotsPerBuilding?: number;
}

function formatDurationShort(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  const hrs = Math.floor(sec / 3600);
  const mins = Math.round((sec % 3600) / 60);
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

/**
 * Builds the shared Semantic Observation & Legal-Action space.
 * Serves BOTH the Accessible UI (screen readers, keyboard dashboard, smart placement)
 * and local / harnessed small LLM agents.
 */
export function buildSemanticObservation(
  player: PlayerState,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  options: SemanticObservationOptions = {},
): SemanticObservation {
  const compactActions = options.compactActions ?? true;
  const maxSlotsPerBuilding = options.maxSlotsPerBuilding ?? 1;

  const { research, nextRpInSec } = applyLazyResearchRegen(player.research, nowMs);
  const hydratedPlayer: PlayerState = { ...player, research };
  const metrics = computeCityMetrics(hydratedPlayer, registry, nowMs);
  const eraDef = registry.getEra(player.era);

  let readyToCollect = 0;
  let idleProduction = 0;
  let constructing = 0;
  let disconnected = 0;

  const buildings: BuildingStatusSummary[] = [];
  const legalActions: LegalAction[] = [];

  for (const b of hydratedPlayer.city.buildings) {
    const def = registry.getBuilding(b.defId);
    const connected = metrics.connectivity.connectedBuildingIds.has(b.instanceId);
    const statusInfo = getBuildingStatus(b, def, connected, nowMs);

    if (statusInfo.status === 'ready') readyToCollect++;
    if (statusInfo.status === 'idle' && def.productionOptions?.length) idleProduction++;
    if (statusInfo.status === 'constructing') constructing++;
    if (def.requiresRoad && !connected) disconnected++;

    let statusText: string;
    if (def.requiresRoad && !connected) {
      statusText = 'Disconnected from road';
    } else if (statusInfo.status === 'constructing') {
      statusText = `Constructing (${formatDurationShort(statusInfo.readyInSec ?? 0)} left)`;
    } else if (statusInfo.status === 'ready') {
      statusText = 'Ready to collect';
    } else if (statusInfo.status === 'producing') {
      statusText = `Producing (${formatDurationShort(statusInfo.readyInSec ?? 0)} left)`;
    } else if (statusInfo.status === 'idle') {
      statusText = 'Idle (needs production order)';
    } else {
      statusText = 'Active';
    }

    const rotation = b.rotation ?? 0;
    const rotFootprint = getRotatedFootprint(def.footprint, rotation);
    const entranceInfo = def.requiresRoad ? getEntranceInfo(b.col, b.row, def, rotation) : null;
    const motivated = Boolean(b.motivatedBy);
    const isPolished = Boolean(b.polishedUntilMs && nowMs < b.polishedUntilMs);
    const polishedUntilMs = isPolished ? (b.polishedUntilMs ?? null) : null;
    const buffTags: string[] = [];
    if (motivated) buffTags.push('[Motivated 2x]');
    if (isPolished) buffTags.push('[Polished 2x]');
    const buffSuffix = buffTags.length > 0 ? ` ${buffTags.join(' ')}` : '';
    const facingSuffix = entranceInfo
      ? `, entrance facing ${formatFacingDirection(entranceInfo.facing)}`
      : '';

    buildings.push({
      instanceId: b.instanceId,
      defId: b.defId,
      name: def.name,
      category: def.category,
      col: b.col,
      row: b.row,
      width: rotFootprint.width,
      height: rotFootprint.height,
      rotation,
      entranceFacing: entranceInfo?.facing,
      connected,
      status: statusInfo.status,
      readyInSec: statusInfo.readyInSec,
      motivated,
      polishedUntilMs,
      summary: `${def.name} at (${b.col},${b.row}) [${rotFootprint.width}x${rotFootprint.height}${facingSuffix}] — ${statusText}${buffSuffix}`,
    });

    // Legal production orders for idle connected production/goods buildings
    if (
      statusInfo.status === 'idle' &&
      connected &&
      def.productionOptions &&
      def.productionOptions.length > 0
    ) {
      const affordableOptions = def.productionOptions.filter(
        (opt) => !opt.cost || canAfford(hydratedPlayer.inventory, opt.cost),
      );
      const selectedOptions =
        compactActions && affordableOptions.length > 3
          ? [
              affordableOptions[0]!,
              affordableOptions[Math.floor(affordableOptions.length / 2)]!,
              affordableOptions[affordableOptions.length - 1]!,
            ]
          : affordableOptions;

      for (const opt of selectedOptions) {
        legalActions.push({
          actionId: `produce_${b.instanceId}_${opt.id}`,
          category: 'produce',
          label: `Start ${opt.name} at ${def.name} (${b.instanceId})`,
          description: `Produces ${formatResourceBundle(opt.outputs)} in ${formatDurationShort(opt.durationSec)}${opt.cost ? ` (costs ${formatResourceBundle(opt.cost)})` : ''}.`,
          command: {
            type: 'start_production',
            instanceId: b.instanceId,
            optionId: opt.id,
          },
          priorityHint: 85,
        });
      }
    }
  }

  // Collect All action
  if (readyToCollect > 0) {
    legalActions.push({
      actionId: 'collect_all',
      category: 'collect',
      label: `Collect all ready buildings (${readyToCollect})`,
      description: `Collects coins, supplies, and goods from all ${readyToCollect} ready building${readyToCollect === 1 ? '' : 's'}.`,
      command: { type: 'collect_all' },
      priorityHint: 98,
    });
  }

  // Available Technologies
  const availableTechs: TechProgressSummary[] = [];
  for (const tech of registry.technologies.values()) {
    if (research.unlockedTechs.includes(tech.id)) continue;
    const prereqsMet = tech.prerequisites.every((p) => research.unlockedTechs.includes(p));
    if (!prereqsMet) continue;

    const invested = research.investedByTech[tech.id] ?? 0;
    const remainingRp = Math.max(0, tech.researchPointsCost - invested);
    const canUnlockNow =
      remainingRp === 0 && canAfford(hydratedPlayer.inventory, tech.unlockCost);

    const unlocksParts: string[] = tech.unlocksBuildings.map(
      (bId) => registry.getBuilding(bId).name,
    );
    if (tech.grantsExpansions > 0) {
      unlocksParts.push(`+${tech.grantsExpansions} City Expansion`);
    }

    availableTechs.push({
      id: tech.id,
      name: tech.name,
      era: tech.era,
      invested,
      required: tech.researchPointsCost,
      canUnlockNow,
      unlockCostSummary: formatResourceBundle(tech.unlockCost),
      unlocksSummary: unlocksParts.join(', ') || 'Era progress',
    });

    if (canUnlockNow) {
      legalActions.push({
        actionId: `unlock_tech_${tech.id}`,
        category: 'research',
        label: `Unlock ${tech.name}`,
        description: `Spend ${formatResourceBundle(tech.unlockCost)} to unlock ${unlocksParts.join(', ')}.`,
        command: { type: 'unlock_tech', techId: tech.id },
        priorityHint: 95,
      });
    } else if (remainingRp > 0 && research.points > 0) {
      const spend = Math.min(research.points, remainingRp);
      legalActions.push({
        actionId: `invest_rp_${tech.id}`,
        category: 'research',
        label: `Invest ${spend} RP in ${tech.name}`,
        description: `Brings ${tech.name} to ${invested + spend}/${tech.researchPointsCost} RP.`,
        command: { type: 'invest_research', techId: tech.id, points: spend },
        priorityHint: 88,
      });
    }
  }

  // Available Expansions
  if (hydratedPlayer.city.availableExpansions > 0) {
    const plots = getAvailableExpansionPlots(hydratedPlayer.city);
    const topPlots = compactActions ? plots.slice(0, 2) : plots;
    for (const p of topPlots) {
      legalActions.push({
        actionId: `expand_${p.px}_${p.py}`,
        category: 'expand',
        label: `Place city expansion at plot (${p.px},${p.py})`,
        description: `Unlocks a new 4x4 land area (tiles ${p.px * 4}..${p.px * 4 + 3}, ${p.py * 4}..${p.py * 4 + 3}).`,
        command: { type: 'place_expansion', px: p.px, py: p.py },
        priorityHint: 90,
      });
    }
  }

  // Buildable buildings via Smart Placement Solver
  const roadBlockedDefs: BuildingDef[] = [];
  for (const def of registry.buildings.values()) {
    if (def.category === 'town_hall') continue;
    if (!isBuildingUnlockedForPlayer(hydratedPlayer, def.id, registry)) continue;
    if (def.isUnique && hydratedPlayer.city.buildings.some((b) => b.defId === def.id)) continue;
    if (!canAfford(hydratedPlayer.inventory, def.buildCost)) continue;
    if (def.populationRequired > 0 && def.populationRequired > metrics.populationAvailable) continue;

    const candidates = findPlacementCandidates(
      hydratedPlayer.city,
      registry,
      def,
      maxSlotsPerBuilding,
    ).filter((c) => !c.blocksRoadGrowth);
    if (candidates.length === 0) {
      if (def.requiresRoad) roadBlockedDefs.push(def);
      continue;
    }

    // In compact mode, plain roads are only offered as planned extensions below
    if (compactActions && def.category === 'road' && def.happinessProvided === 0) {
      continue;
    }

    for (const cand of candidates) {
      const rotSuffix = cand.rotation ? `_r${cand.rotation}` : '';
      const facingLabel = cand.facing ? ` (${formatFacingDirection(cand.facing)})` : '';
      legalActions.push({
        actionId: `build_${def.id}_${cand.col}_${cand.row}${rotSuffix}`,
        category: 'build',
        label: `Build ${def.name} at (${cand.col},${cand.row})${facingLabel}`,
        description: `${def.accessibleSummary} Cost: ${formatResourceBundle(def.buildCost)}. Spot: ${cand.summary}.`,
        command: {
          type: 'place_building',
          defId: def.id,
          col: cand.col,
          row: cand.row,
          rotation: cand.rotation,
        },
        priorityHint: def.category === 'road' ? 40 : 65,
      });
    }
  }

  // Offer the next road tile toward a usable spot, or toward a building that lost its connection
  const offline = hydratedPlayer.city.buildings.find((b) => {
    const def = registry.getBuilding(b.defId);
    return def.requiresRoad && !metrics.connectivity.connectedBuildingIds.has(b.instanceId);
  });
  const reconnectPath = offline
    ? planRoadToBuilding(hydratedPlayer.city, registry, offline)
    : null;
  let roadTile = reconnectPath?.[0];
  for (const def of roadBlockedDefs) {
    if (roadTile) break;
    roadTile = planRoadExtension(hydratedPlayer.city, registry, def)?.path[0];
  }
  if (roadTile) {
    const { col, row } = roadTile;
    const bestRoad = [...registry.buildings.values()]
      .filter(
        (d) =>
          d.category === 'road' &&
          isBuildingUnlockedForPlayer(hydratedPlayer, d.id, registry) &&
          canAfford(hydratedPlayer.inventory, d.buildCost),
      )
      .sort((a, b) => b.happinessProvided - a.happinessProvided)[0];
    if (bestRoad) {
      const actionId = `build_${bestRoad.id}_${col}_${row}`;
      const duplicate = legalActions.findIndex((a) => a.actionId === actionId);
      if (duplicate >= 0) legalActions.splice(duplicate, 1);
      legalActions.push({
        actionId,
        category: 'build',
        label: `Extend ${bestRoad.name} at (${col},${row})`,
        description: reconnectPath
          ? `Reconnects ${registry.getBuilding(offline!.defId).name} to the Town Hall road network.`
          : 'Opens new road-connected building space.',
        command: { type: 'place_building', defId: bestRoad.id, col, row },
        priorityHint: reconnectPath ? RECONNECT_ROAD_PRIORITY : EXTEND_ROAD_PRIORITY,
      });
    }
  }

  // A walled-in city can only grow again by moving a building out of the road's way
  const boxedInTiles = countBoxedInTiles(hydratedPlayer.city, registry);
  const unboxing = boxedInTiles > 0 ? planUnboxingMove(hydratedPlayer.city, registry) : null;
  if (unboxing) {
    const { building, col, row, rotation } = unboxing;
    const name = registry.getBuilding(building.defId).name;
    legalActions.push({
      actionId: `move_${building.instanceId}_${col}_${row}${rotation ? `_r${rotation}` : ''}`,
      category: 'manage',
      label: `Move ${name} (${building.instanceId}) to (${col},${row})`,
      description: `Free move that reopens road access to ${boxedInTiles} walled-off tiles. It may need a road to reconnect.`,
      command: { type: 'move_building', instanceId: building.instanceId, col, row, rotation },
      priorityHint: 88,
    });
  }

  legalActions.sort((a, b) => b.priorityHint - a.priorityHint || a.actionId.localeCompare(b.actionId));

  // Plain-language alerts (great for screen-reader live summaries & LLM focus)
  const alerts: string[] = [];
  if (disconnected > 0) {
    alerts.push(
      `${disconnected} building${disconnected === 1 ? ' is' : 's are'} disconnected from the Town Hall road network.`,
    );
  }
  if (boxedInTiles > 0) {
    alerts.push(
      `Roads are walled in: ${boxedInTiles} free tiles cannot be reached. Move or sell a building beside a road to grow again.`,
    );
  }
  if (readyToCollect > 0) {
    alerts.push(`${readyToCollect} building${readyToCollect === 1 ? ' is' : 's are'} ready to collect.`);
  }
  if (idleProduction > 0) {
    alerts.push(`${idleProduction} workshop${idleProduction === 1 ? ' is' : 's are'} idle.`);
  }
  if (metrics.happinessTier === 'unhappy') {
    alerts.push(
      `Citizens are UNHAPPY (50% output). Add +${metrics.happinessRequired - metrics.happinessProvided} happiness for Content, or +${metrics.deltaToEnthusiastic} for Enthusiastic (120%).`,
    );
  } else if (metrics.happinessTier === 'content' && metrics.deltaToEnthusiastic > 0) {
    alerts.push(
      `Add +${metrics.deltaToEnthusiastic} happiness to reach Enthusiastic (120% coin & supply output).`,
    );
  }
  if (metrics.staffingMultiplier < 1) {
    alerts.push(
      `Citizen levy drafted workers from workshops — supply output temporarily at ${Math.round(metrics.staffingMultiplier * 100)}%. Build housing or dismiss squad units to restore 100%.`,
    );
  }
  if (metrics.populationAvailable < 20) {
    alerts.push(
      `Low available population (${metrics.populationAvailable}). Build residential housing before adding workshops.`,
    );
  }
  if (research.points >= research.maxRegenPoints) {
    alerts.push(
      `Research Points bar is full (${research.points}/${research.maxRegenPoints}) — spend RP so hourly regeneration resumes.`,
    );
  }
  if (hydratedPlayer.city.availableExpansions > 0) {
    alerts.push(
      `${hydratedPlayer.city.availableExpansions} city expansion${hydratedPlayer.city.availableExpansions === 1 ? ' is' : 's are'} ready to place.`,
    );
  }

  return {
    timestampMs: nowMs,
    playerId: hydratedPlayer.id,
    playerName: hydratedPlayer.name,
    cityName: hydratedPlayer.city.name,
    era: hydratedPlayer.era,
    eraName: eraDef.name,
    score: hydratedPlayer.score,
    resources: {
      coins: hydratedPlayer.inventory.coins,
      supplies: hydratedPlayer.inventory.supplies,
      researchPoints: research.points,
      maxRegenPoints: research.maxRegenPoints,
      nextRpInSec,
      goods: { ...hydratedPlayer.inventory.goods },
    },
    population: {
      total: metrics.populationTotal,
      used: metrics.populationUsed,
      available: metrics.populationAvailable,
      levied: metrics.populationLevy,
      staffingMultiplier: metrics.staffingMultiplier,
    },
    happiness: {
      provided: metrics.happinessProvided,
      required: metrics.happinessRequired,
      tier: metrics.happinessTier,
      productivityMultiplier: metrics.productivityMultiplier,
      deltaToEnthusiastic: metrics.deltaToEnthusiastic,
    },
    counts: {
      totalBuildings: hydratedPlayer.city.buildings.length,
      readyToCollect,
      idleProduction,
      constructing,
      disconnected,
      unlockedPlots: hydratedPlayer.city.unlockedPlots.length,
      availableExpansions: hydratedPlayer.city.availableExpansions,
    },
    alerts,
    buildings,
    availableTechs,
    agentNotes: hydratedPlayer.agentNotes,
    legalActions,
  };
}

/**
 * Formats a SemanticObservation into a compact, token-efficient Markdown prompt
 * suitable for small local LLMs (3B-8B parameter models).
 */
export function formatObservationForLLM(obs: SemanticObservation, maxActions = 18): string {
  const goodsEntries = Object.entries(obs.resources.goods).filter(([, v]) => v > 0);
  const goodsStr =
    goodsEntries.length > 0
      ? goodsEntries.map(([g, v]) => `${g}: ${v}`).join(', ')
      : 'none';

  const lines: string[] = [
    `# Tatara: Ages of Making — ${obs.cityName} (${obs.eraName}, Score ${obs.score})`,
    `Resources: ${obs.resources.coins} coins | ${obs.resources.supplies} supplies | ${obs.resources.researchPoints}/${obs.resources.maxRegenPoints} RP | Goods: ${goodsStr}`,
    `Population: ${obs.population.available} available (${obs.population.used}/${obs.population.total} used)`,
    `Happiness: ${obs.happiness.provided}/${obs.happiness.required} (${obs.happiness.tier.toUpperCase()} — ${Math.round(obs.happiness.productivityMultiplier * 100)}% output; +${obs.happiness.deltaToEnthusiastic} to Enthusiastic)`,
    `City: ${obs.counts.totalBuildings} buildings (${obs.counts.readyToCollect} ready, ${obs.counts.idleProduction} idle, ${obs.counts.disconnected} disconnected), ${obs.counts.unlockedPlots} plots unlocked`,
  ];

  if (obs.alerts.length > 0) {
    lines.push('', '## Alerts');
    for (const a of obs.alerts) {
      lines.push(`- ${a}`);
    }
  }

  if (obs.availableTechs.length > 0) {
    lines.push('', '## Available Technologies');
    for (const t of obs.availableTechs) {
      lines.push(
        `- ${t.name} (${t.era}): ${t.invested}/${t.required} RP | Unlock cost: ${t.unlockCostSummary} | Unlocks: ${t.unlocksSummary}${t.canUnlockNow ? ' [READY TO UNLOCK]' : ''}`,
      );
    }
  }

  if (obs.agentNotes) {
    lines.push('', '## Your Saved Plan Notes', obs.agentNotes);
  }

  lines.push('', '## Legal Actions (choose ONE actionId, or "wait")');
  const shown = obs.legalActions.slice(0, maxActions);
  for (const a of shown) {
    lines.push(`- [${a.actionId}] ${a.label} — ${a.description}`);
  }
  lines.push('- [wait] Wait / end turn without taking further action.');
  lines.push(
    '',
    'Respond ONLY with JSON: {"actionId": "<id>", "reasoning": "<short reason>", "notes": "<optional updated plan>"}',
  );

  return lines.join('\n');
}

export type ResolvedLLMDecision =
  | { ok: true; wait: true; notesCommand?: GameCommand }
  | { ok: true; wait: false; action: LegalAction; notesCommand?: GameCommand }
  | { ok: false; error: string };

/**
 * Validates and resolves a small local LLM's structured JSON output against the
 * current SemanticObservation's legal actions.
 */
export function resolveLLMActionChoice(
  obs: SemanticObservation,
  rawChoice: unknown,
): ResolvedLLMDecision {
  const parsed = LLMActionChoiceSchema.safeParse(rawChoice);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid LLM choice JSON: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    };
  }
  const choice: LLMActionChoice = parsed.data;
  const notesCommand: GameCommand | undefined =
    choice.notes !== undefined && choice.notes !== obs.agentNotes
      ? { type: 'update_agent_notes', notes: choice.notes }
      : undefined;

  if (choice.actionId === 'wait') {
    return { ok: true, wait: true, notesCommand };
  }

  const found = obs.legalActions.find((a) => a.actionId === choice.actionId);
  if (!found) {
    return {
      ok: false,
      error: `Action "${choice.actionId}" is not in the current legalActions list.`,
    };
  }

  return { ok: true, wait: false, action: found, notesCommand };
}
