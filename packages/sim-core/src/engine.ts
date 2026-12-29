import {
  GameCommandSchema,
  type DomainEvent,
  type GameCommand,
  type PlacedBuilding,
  type PlayerState,
} from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import {
  addResources,
  applyLazyResearchRegen,
  canAfford,
  computeCityMetrics,
  deductCost,
  getBuildingStatus,
  isBuildingConstructed,
} from './economy.js';
import { canPlaceBuildingAt, canPlaceExpansionAt, encodePlot } from './grid.js';

export type CommandResult =
  | {
      ok: true;
      state: PlayerState;
      events: DomainEvent[];
    }
  | {
      ok: false;
      code:
        | 'INVALID_COMMAND'
        | 'UNKNOWN_ENTITY'
        | 'TECH_LOCKED'
        | 'PREREQUISITE_MISSING'
        | 'INSUFFICIENT_RESOURCES'
        | 'INSUFFICIENT_POPULATION'
        | 'INVALID_PLACEMENT'
        | 'BUILDING_BUSY'
        | 'NOT_READY'
        | 'DISCONNECTED'
        | 'NOT_ALLOWED';
      error: string;
    };

function makeEvent(
  playerId: string,
  seq: number,
  type: DomainEvent['type'],
  timestampMs: number,
  summary: string,
  payload: Record<string, unknown>,
): DomainEvent {
  return {
    id: `ev_${playerId}_${timestampMs}_${seq}`,
    type,
    playerId,
    timestampMs,
    summary,
    payload,
  };
}

export function isBuildingUnlockedForPlayer(
  player: PlayerState,
  defId: string,
  registry: GameDataRegistry,
): boolean {
  const def = registry.getBuilding(defId);
  if (!def.unlockedByTech) return true;
  return player.research.unlockedTechs.includes(def.unlockedByTech);
}

/**
 * Pure, deterministic command executor for all actors (humans, utility-AI, and local LLMs).
 */
export function executeCommand(
  inputState: PlayerState,
  rawCommand: GameCommand,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
): CommandResult {
  const parsed = GameCommandSchema.safeParse(rawCommand);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_COMMAND',
      error: parsed.error.issues.map((i) => i.message).join('; '),
    };
  }
  const command = parsed.data;

  // Apply lazy research point regeneration before executing any command
  const { research: regenedResearch } = applyLazyResearchRegen(inputState.research, nowMs);
  const state: PlayerState = {
    ...inputState,
    lastActiveAtMs: Math.max(inputState.lastActiveAtMs, nowMs),
    research: regenedResearch,
  };

  let eventSeq = 1;

  switch (command.type) {
    case 'place_building': {
      const def = registry.buildings.get(command.defId);
      if (!def) {
        return { ok: false, code: 'UNKNOWN_ENTITY', error: `Unknown building: ${command.defId}` };
      }
      if (!isBuildingUnlockedForPlayer(state, def.id, registry)) {
        return {
          ok: false,
          code: 'TECH_LOCKED',
          error: `${def.name} requires researching ${def.unlockedByTech}.`,
        };
      }
      if (def.isUnique && state.city.buildings.some((b) => b.defId === def.id)) {
        return {
          ok: false,
          code: 'NOT_ALLOWED',
          error: `Only one ${def.name} may exist in a city.`,
        };
      }
      const rotation = command.rotation ?? 0;
      const placement = canPlaceBuildingAt(
        state.city,
        registry,
        def,
        command.col,
        command.row,
        undefined,
        rotation,
      );
      if (!placement.ok) {
        return { ok: false, code: 'INVALID_PLACEMENT', error: placement.reason };
      }
      if (!canAfford(state.inventory, def.buildCost)) {
        return {
          ok: false,
          code: 'INSUFFICIENT_RESOURCES',
          error: `Not enough resources to build ${def.name}.`,
        };
      }
      const metrics = computeCityMetrics(state, registry, nowMs);
      if (def.populationRequired > metrics.populationAvailable) {
        return {
          ok: false,
          code: 'INSUFFICIENT_POPULATION',
          error: `${def.name} requires ${def.populationRequired} available population (have ${metrics.populationAvailable}).`,
        };
      }

      const instanceId = `b_${state.nextInstanceSeq}`;
      const completesAt = nowMs + def.buildTimeSec * 1000;
      const newBuilding: PlacedBuilding = {
        instanceId,
        defId: def.id,
        col: command.col,
        row: command.row,
        rotation,
        placedAtMs: nowMs,
        constructionCompletesAtMs: completesAt,
        lastCollectedAtMs: completesAt,
        activeProduction: null,
      };

      const scoreGain =
        Math.max(5, Math.round(((def.buildCost.coins ?? 0) + (def.buildCost.supplies ?? 0)) / 10));

      const nextState: PlayerState = {
        ...state,
        score: state.score + scoreGain,
        nextInstanceSeq: state.nextInstanceSeq + 1,
        inventory: deductCost(state.inventory, def.buildCost),
        city: {
          ...state.city,
          buildings: [...state.city.buildings, newBuilding],
        },
      };

      const events = [
        makeEvent(
          state.id,
          eventSeq++,
          'building_placed',
          nowMs,
          `Placed ${def.name} at (${command.col}, ${command.row}).`,
          { instanceId, defId: def.id, col: command.col, row: command.row, rotation },
        ),
      ];
      return { ok: true, state: nextState, events };
    }

    case 'move_building': {
      const target = state.city.buildings.find((b) => b.instanceId === command.instanceId);
      if (!target) {
        return {
          ok: false,
          code: 'UNKNOWN_ENTITY',
          error: `Building ${command.instanceId} not found.`,
        };
      }
      const def = registry.getBuilding(target.defId);
      const nextRotation = command.rotation ?? target.rotation ?? 0;
      const placement = canPlaceBuildingAt(
        state.city,
        registry,
        def,
        command.col,
        command.row,
        target.instanceId,
        nextRotation,
      );
      if (!placement.ok) {
        return { ok: false, code: 'INVALID_PLACEMENT', error: placement.reason };
      }

      const nextBuildings = state.city.buildings.map((b) =>
        b.instanceId === target.instanceId
          ? { ...b, col: command.col, row: command.row, rotation: nextRotation }
          : b,
      );
      const nextState: PlayerState = {
        ...state,
        city: { ...state.city, buildings: nextBuildings },
      };
      return {
        ok: true,
        state: nextState,
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'building_moved',
            nowMs,
            `Moved ${def.name} to (${command.col}, ${command.row}).`,
            { instanceId: target.instanceId, col: command.col, row: command.row, rotation: nextRotation },
          ),
        ],
      };
    }

    case 'sell_building': {
      const target = state.city.buildings.find((b) => b.instanceId === command.instanceId);
      if (!target) {
        return {
          ok: false,
          code: 'UNKNOWN_ENTITY',
          error: `Building ${command.instanceId} not found.`,
        };
      }
      const def = registry.getBuilding(target.defId);
      if (!def.canSell) {
        return { ok: false, code: 'NOT_ALLOWED', error: `${def.name} cannot be sold.` };
      }
      if (def.populationProvided > 0 && isBuildingConstructed(target, nowMs)) {
        const metrics = computeCityMetrics(state, registry, nowMs);
        if (metrics.populationAvailable - def.populationProvided < 0) {
          return {
            ok: false,
            code: 'INSUFFICIENT_POPULATION',
            error: `Cannot sell ${def.name}: its ${def.populationProvided} population is currently employed.`,
          };
        }
      }

      const refundCoins = Math.floor((def.buildCost.coins ?? 0) * 0.25);
      const refundSupplies = Math.floor((def.buildCost.supplies ?? 0) * 0.25);
      const nextState: PlayerState = {
        ...state,
        inventory: {
          ...state.inventory,
          coins: state.inventory.coins + refundCoins,
          supplies: state.inventory.supplies + refundSupplies,
        },
        city: {
          ...state.city,
          buildings: state.city.buildings.filter((b) => b.instanceId !== target.instanceId),
        },
      };
      return {
        ok: true,
        state: nextState,
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'building_sold',
            nowMs,
            `Sold ${def.name} (refunded ${refundCoins} coins, ${refundSupplies} supplies).`,
            { instanceId: target.instanceId, defId: def.id, refundCoins, refundSupplies },
          ),
        ],
      };
    }

    case 'start_production': {
      const target = state.city.buildings.find((b) => b.instanceId === command.instanceId);
      if (!target) {
        return {
          ok: false,
          code: 'UNKNOWN_ENTITY',
          error: `Building ${command.instanceId} not found.`,
        };
      }
      const def = registry.getBuilding(target.defId);
      if (!def.productionOptions || def.productionOptions.length === 0) {
        return {
          ok: false,
          code: 'NOT_ALLOWED',
          error: `${def.name} does not run manual production cycles.`,
        };
      }
      if (!isBuildingConstructed(target, nowMs)) {
        return {
          ok: false,
          code: 'BUILDING_BUSY',
          error: `${def.name} is still under construction.`,
        };
      }
      if (target.activeProduction) {
        return {
          ok: false,
          code: 'BUILDING_BUSY',
          error: `${def.name} already has an active or ready production.`,
        };
      }
      const metrics = computeCityMetrics(state, registry, nowMs);
      if (def.requiresRoad && !metrics.connectivity.connectedBuildingIds.has(target.instanceId)) {
        return {
          ok: false,
          code: 'DISCONNECTED',
          error: `${def.name} must be connected to the Town Hall by a road to produce.`,
        };
      }
      const option = def.productionOptions.find((o) => o.id === command.optionId);
      if (!option) {
        return {
          ok: false,
          code: 'UNKNOWN_ENTITY',
          error: `Unknown production option ${command.optionId} for ${def.name}.`,
        };
      }
      if (option.cost && !canAfford(state.inventory, option.cost)) {
        return {
          ok: false,
          code: 'INSUFFICIENT_RESOURCES',
          error: `Not enough resources to start ${option.name} at ${def.name}.`,
        };
      }

      const nextInventory = option.cost ? deductCost(state.inventory, option.cost) : state.inventory;
      const nextBuildings = state.city.buildings.map((b) =>
        b.instanceId === target.instanceId
          ? {
              ...b,
              activeProduction: {
                optionId: option.id,
                startedAtMs: nowMs,
                completesAtMs: nowMs + option.durationSec * 1000,
              },
            }
          : b,
      );

      return {
        ok: true,
        state: {
          ...state,
          inventory: nextInventory,
          city: { ...state.city, buildings: nextBuildings },
        },
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'production_started',
            nowMs,
            `Started ${option.name} at ${def.name}.`,
            { instanceId: target.instanceId, defId: def.id, optionId: option.id },
          ),
        ],
      };
    }

    case 'collect_building': {
      const target = state.city.buildings.find((b) => b.instanceId === command.instanceId);
      if (!target) {
        return {
          ok: false,
          code: 'UNKNOWN_ENTITY',
          error: `Building ${command.instanceId} not found.`,
        };
      }
      const def = registry.getBuilding(target.defId);
      const metrics = computeCityMetrics(state, registry, nowMs);
      const connected = metrics.connectivity.connectedBuildingIds.has(target.instanceId);
      if (def.requiresRoad && !connected) {
        return {
          ok: false,
          code: 'DISCONNECTED',
          error: `${def.name} is disconnected from the road network.`,
        };
      }
      const status = getBuildingStatus(target, def, connected, nowMs);
      if (status.status !== 'ready') {
        return {
          ok: false,
          code: 'NOT_READY',
          error: `${def.name} is not ready to collect (status: ${status.status}).`,
        };
      }

      let rewardInventory = state.inventory;
      let actualCoins = 0;
      let actualSupplies = 0;
      let actualGoods: Record<string, number> = {};
      let updatedBuilding: PlacedBuilding = target;

      if (def.coinCycle) {
        const isTownHall = def.category === 'town_hall';
        const isMotivated = !isTownHall && Boolean(target.motivatedBy);
        const baseCoins = isTownHall
          ? registry.getEra(state.era).townHallDailyCoins
          : def.coinCycle.coins;
        const mult = isTownHall ? 1 : metrics.productivityMultiplier * (isMotivated ? 2 : 1);
        const added = addResources(state.inventory, { coins: baseCoins }, mult);
        rewardInventory = added.inventory;
        actualCoins = added.actualCoins;
        updatedBuilding = {
          ...target,
          lastCollectedAtMs: nowMs,
          motivatedBy: isMotivated ? null : target.motivatedBy,
        };
      } else if (target.activeProduction && def.productionOptions) {
        const option = def.productionOptions.find(
          (o) => o.id === target.activeProduction!.optionId,
        );
        if (!option) {
          return { ok: false, code: 'UNKNOWN_ENTITY', error: 'Active production option missing.' };
        }
        const isMotivated = def.category === 'production' && Boolean(target.motivatedBy);
        const mult =
          def.category === 'production'
            ? metrics.productivityMultiplier * (isMotivated ? 2 : 1)
            : 1;
        const added = addResources(state.inventory, option.outputs, mult);
        rewardInventory = added.inventory;
        actualCoins = added.actualCoins;
        actualSupplies = added.actualSupplies;
        actualGoods = added.actualGoods;
        updatedBuilding = {
          ...target,
          activeProduction: null,
          motivatedBy: isMotivated ? null : target.motivatedBy,
        };
      }

      const goodsTotal = Object.values(actualGoods).reduce((a, b) => a + b, 0);
      const scoreGain = Math.max(
        1,
        Math.floor((actualCoins + actualSupplies) / 20) + goodsTotal * 4,
      );

      return {
        ok: true,
        state: {
          ...state,
          score: state.score + scoreGain,
          inventory: rewardInventory,
          city: {
            ...state.city,
            buildings: state.city.buildings.map((b) =>
              b.instanceId === target.instanceId ? updatedBuilding : b,
            ),
          },
        },
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'resources_collected',
            nowMs,
            `Collected from ${def.name}: ${[
              actualCoins ? `${actualCoins} coins` : '',
              actualSupplies ? `${actualSupplies} supplies` : '',
              ...Object.entries(actualGoods).map(([g, n]) => `${n} ${g.replace(/_/g, ' ')}`),
            ]
              .filter(Boolean)
              .join(', ')}.`,
            { instanceId: target.instanceId, actualCoins, actualSupplies, actualGoods },
          ),
        ],
      };
    }

    case 'collect_all': {
      const metrics = computeCityMetrics(state, registry, nowMs);
      let nextInventory = state.inventory;
      let totalCoins = 0;
      let totalSupplies = 0;
      const totalGoods: Record<string, number> = {};
      let collectedCount = 0;

      const nextBuildings = state.city.buildings.map((b) => {
        const def = registry.getBuilding(b.defId);
        const connected = metrics.connectivity.connectedBuildingIds.has(b.instanceId);
        if (def.requiresRoad && !connected) return b;
        const status = getBuildingStatus(b, def, connected, nowMs);
        if (status.status !== 'ready') return b;

        if (def.coinCycle) {
          const isTownHall = def.category === 'town_hall';
          const isMotivated = !isTownHall && Boolean(b.motivatedBy);
          const baseCoins = isTownHall
            ? registry.getEra(state.era).townHallDailyCoins
            : def.coinCycle.coins;
          const mult = isTownHall ? 1 : metrics.productivityMultiplier * (isMotivated ? 2 : 1);
          const added = addResources(nextInventory, { coins: baseCoins }, mult);
          nextInventory = added.inventory;
          totalCoins += added.actualCoins;
          collectedCount++;
          return {
            ...b,
            lastCollectedAtMs: nowMs,
            motivatedBy: isMotivated ? null : b.motivatedBy,
          };
        }

        if (b.activeProduction && def.productionOptions) {
          const option = def.productionOptions.find(
            (o) => o.id === b.activeProduction!.optionId,
          );
          if (!option) return b;
          const isMotivated = def.category === 'production' && Boolean(b.motivatedBy);
          const mult =
            def.category === 'production'
              ? metrics.productivityMultiplier * (isMotivated ? 2 : 1)
              : 1;
          const added = addResources(nextInventory, option.outputs, mult);
          nextInventory = added.inventory;
          totalCoins += added.actualCoins;
          totalSupplies += added.actualSupplies;
          for (const [g, amt] of Object.entries(added.actualGoods)) {
            totalGoods[g] = (totalGoods[g] ?? 0) + amt;
          }
          collectedCount++;
          return {
            ...b,
            activeProduction: null,
            motivatedBy: isMotivated ? null : b.motivatedBy,
          };
        }

        return b;
      });

      if (collectedCount === 0) {
        return { ok: false, code: 'NOT_READY', error: 'No buildings are ready to collect.' };
      }

      const goodsTotal = Object.values(totalGoods).reduce((a, b) => a + b, 0);
      const scoreGain = Math.max(
        1,
        Math.floor((totalCoins + totalSupplies) / 20) + goodsTotal * 4,
      );

      return {
        ok: true,
        state: {
          ...state,
          score: state.score + scoreGain,
          inventory: nextInventory,
          city: { ...state.city, buildings: nextBuildings },
        },
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'resources_collected',
            nowMs,
            `Collected from ${collectedCount} building${collectedCount === 1 ? '' : 's'}: ${[
              totalCoins ? `${totalCoins} coins` : '',
              totalSupplies ? `${totalSupplies} supplies` : '',
              ...Object.entries(totalGoods).map(([g, n]) => `${n} ${g.replace(/_/g, ' ')}`),
            ]
              .filter(Boolean)
              .join(', ')}.`,
            { collectedCount, totalCoins, totalSupplies, totalGoods },
          ),
        ],
      };
    }

    case 'invest_research': {
      const tech = registry.technologies.get(command.techId);
      if (!tech) {
        return { ok: false, code: 'UNKNOWN_ENTITY', error: `Unknown technology: ${command.techId}` };
      }
      if (state.research.unlockedTechs.includes(tech.id)) {
        return { ok: false, code: 'NOT_ALLOWED', error: `${tech.name} is already unlocked.` };
      }
      const missingPrereqs = tech.prerequisites.filter(
        (p) => !state.research.unlockedTechs.includes(p),
      );
      if (missingPrereqs.length > 0) {
        return {
          ok: false,
          code: 'PREREQUISITE_MISSING',
          error: `${tech.name} requires unlocking: ${missingPrereqs.join(', ')}.`,
        };
      }
      const alreadyInvested = state.research.investedByTech[tech.id] ?? 0;
      const remaining = tech.researchPointsCost - alreadyInvested;
      if (remaining <= 0) {
        return {
          ok: false,
          code: 'NOT_ALLOWED',
          error: `${tech.name} already has all required Research Points invested; ready to unlock.`,
        };
      }
      if (state.research.points < 1) {
        return {
          ok: false,
          code: 'INSUFFICIENT_RESOURCES',
          error: 'No Research Points available to invest.',
        };
      }

      const spent = Math.min(command.points, remaining, state.research.points);
      const nextInvested = alreadyInvested + spent;
      const nextState: PlayerState = {
        ...state,
        score: state.score + spent * 5,
        research: {
          ...state.research,
          points: state.research.points - spent,
          investedByTech: {
            ...state.research.investedByTech,
            [tech.id]: nextInvested,
          },
        },
      };
      return {
        ok: true,
        state: nextState,
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'research_invested',
            nowMs,
            `Invested ${spent} RP in ${tech.name} (${nextInvested}/${tech.researchPointsCost}).`,
            { techId: tech.id, spent, invested: nextInvested, required: tech.researchPointsCost },
          ),
        ],
      };
    }

    case 'unlock_tech': {
      const tech = registry.technologies.get(command.techId);
      if (!tech) {
        return { ok: false, code: 'UNKNOWN_ENTITY', error: `Unknown technology: ${command.techId}` };
      }
      if (state.research.unlockedTechs.includes(tech.id)) {
        return { ok: false, code: 'NOT_ALLOWED', error: `${tech.name} is already unlocked.` };
      }
      const missingPrereqs = tech.prerequisites.filter(
        (p) => !state.research.unlockedTechs.includes(p),
      );
      if (missingPrereqs.length > 0) {
        return {
          ok: false,
          code: 'PREREQUISITE_MISSING',
          error: `${tech.name} requires unlocking: ${missingPrereqs.join(', ')}.`,
        };
      }
      const invested = state.research.investedByTech[tech.id] ?? 0;
      if (invested < tech.researchPointsCost) {
        return {
          ok: false,
          code: 'INSUFFICIENT_RESOURCES',
          error: `${tech.name} needs ${tech.researchPointsCost - invested} more Research Points before unlocking.`,
        };
      }
      if (!canAfford(state.inventory, tech.unlockCost)) {
        return {
          ok: false,
          code: 'INSUFFICIENT_RESOURCES',
          error: `Not enough resources to unlock ${tech.name}.`,
        };
      }

      const currentOrder = registry.getEraOrder(state.era);
      const techOrder = registry.getEraOrder(tech.era);
      const advancedEra = techOrder > currentOrder;
      const nextEra = advancedEra ? tech.era : state.era;

      const nextState: PlayerState = {
        ...state,
        era: nextEra,
        score: state.score + 50 + (advancedEra ? 200 : 0),
        inventory: deductCost(state.inventory, tech.unlockCost),
        research: {
          ...state.research,
          unlockedTechs: [...state.research.unlockedTechs, tech.id],
        },
        city: {
          ...state.city,
          availableExpansions: state.city.availableExpansions + tech.grantsExpansions,
        },
      };

      const events: DomainEvent[] = [
        makeEvent(
          state.id,
          eventSeq++,
          'tech_unlocked',
          nowMs,
          `Unlocked technology: ${tech.name}.`,
          {
            techId: tech.id,
            unlocksBuildings: tech.unlocksBuildings,
            grantsExpansions: tech.grantsExpansions,
          },
        ),
      ];
      if (advancedEra) {
        const eraDef = registry.getEra(nextEra);
        events.push(
          makeEvent(
            state.id,
            eventSeq++,
            'era_advanced',
            nowMs,
            `${state.city.name} has entered the ${eraDef.name}!`,
            { fromEra: state.era, toEra: nextEra },
          ),
        );
      }

      return { ok: true, state: nextState, events };
    }

    case 'place_expansion': {
      if (state.city.availableExpansions < 1) {
        return {
          ok: false,
          code: 'INSUFFICIENT_RESOURCES',
          error: 'No city expansions available to place.',
        };
      }
      const check = canPlaceExpansionAt(state.city, command.px, command.py);
      if (!check.ok) {
        return { ok: false, code: 'INVALID_PLACEMENT', error: check.reason };
      }
      const plotKey = encodePlot(command.px, command.py);
      const nextPlots = [...state.city.unlockedPlots, plotKey].sort();
      const nextState: PlayerState = {
        ...state,
        score: state.score + 40,
        city: {
          ...state.city,
          unlockedPlots: nextPlots,
          availableExpansions: state.city.availableExpansions - 1,
        },
      };
      return {
        ok: true,
        state: nextState,
        events: [
          makeEvent(
            state.id,
            eventSeq++,
            'expansion_placed',
            nowMs,
            `Expanded city land to plot (${command.px}, ${command.py}).`,
            { px: command.px, py: command.py },
          ),
        ],
      };
    }

    case 'update_agent_notes': {
      return {
        ok: true,
        state: { ...state, agentNotes: command.notes },
        events: [
          makeEvent(state.id, eventSeq++, 'agent_notes_updated', nowMs, 'Updated agent notes.', {
            length: command.notes.length,
          }),
        ],
      };
    }
  }
}
