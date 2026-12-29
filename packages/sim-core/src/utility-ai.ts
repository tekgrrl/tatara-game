import type {
  DomainEvent,
  LegalAction,
  PersonaDef,
  PlayerState,
  SemanticObservation,
} from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import { executeCommand } from './engine.js';
import { createRng, type SeededRng } from './rng.js';
import {
  buildSemanticObservation,
  EXTEND_ROAD_PRIORITY,
  RECONNECT_ROAD_PRIORITY,
} from './semantic.js';

const DEFAULT_PERSONA: PersonaDef = {
  id: 'default_balanced',
  name: 'Settler',
  archetype: 'builder',
  bio: 'Balanced settlement steward.',
  weights: {
    growth: 7,
    production: 7,
    research: 7,
    happiness: 7,
    expansion: 7,
    goods: 6,
  },
  preferredProductionSec: 3600,
  dialogueTemplates: {},
};

/**
 * Scores a LegalAction for a Utility-AI emulated player based on persona weights and city state.
 */
export function scoreActionForPersona(
  action: LegalAction,
  obs: SemanticObservation,
  persona: PersonaDef,
  registry: GameDataRegistry,
  rng: SeededRng,
): number {
  const w = persona.weights;
  const jitter = rng.next() * 3;
  const cmd = action.command;

  switch (cmd.type) {
    case 'collect_all':
      return 120 + jitter;

    case 'unlock_tech':
      return 100 + w.research * 2 + jitter;

    case 'place_expansion':
      return 92 + w.expansion * 2 + jitter;

    case 'invest_research':
      return 84 + w.research * 2.5 + jitter;

    case 'start_production': {
      const building = obs.buildings.find((b) => b.instanceId === cmd.instanceId);
      const def = building ? registry.getBuilding(building.defId) : undefined;
      const opt = def?.productionOptions?.find((o) => o.id === cmd.optionId);
      if (!opt) return 50 + jitter;
      // Prefer production cycle closest to persona's preferred rhythm
      const ratio =
        Math.max(opt.durationSec, persona.preferredProductionSec) /
        Math.max(1, Math.min(opt.durationSec, persona.preferredProductionSec));
      const rhythmBonus = Math.max(0, 20 - Math.log2(ratio) * 6);
      const goodsBonus = def?.category === 'goods' ? w.goods * 2 : w.production * 1.5;
      return 72 + rhythmBonus + goodsBonus + jitter;
    }

    case 'place_building': {
      const def = registry.getBuilding(cmd.defId);
      const eraOrder = registry.getEraOrder(def.era);
      const existingSameCat = obs.buildings.filter((b) => b.category === def.category).length;

      if (def.category === 'road') {
        // Finish reconnecting first, follow planned extensions, and don't pave the city for happiness
        if (action.priorityHint >= RECONNECT_ROAD_PRIORITY) return 135 + jitter;
        return (action.priorityHint >= EXTEND_ROAD_PRIORITY ? 58 : 10) + jitter;
      }

      if (def.category === 'cultural' || def.category === 'decoration') {
        if (obs.happiness.tier === 'unhappy') {
          return 96 + w.happiness * 3 + eraOrder * 4 + jitter;
        }
        if (obs.happiness.tier === 'content' && obs.happiness.deltaToEnthusiastic > 0) {
          return 55 + w.happiness * 3 + eraOrder * 4 + jitter;
        }
        // Already enthusiastic — don't spam decorations
        return 10 + jitter;
      }

      if (def.category === 'residential') {
        const popNeedBonus = obs.population.available < 30 ? 35 : obs.population.available < 60 ? 15 : -10;
        return 48 + popNeedBonus + w.growth * 2 + eraOrder * 8 + jitter;
      }

      if (def.category === 'production') {
        const targetCount = obs.era === 'stone_age' ? 2 : obs.era === 'bronze_age' ? 3 : 4;
        const needBonus = existingSameCat < targetCount ? 28 : -15;
        return 45 + needBonus + w.production * 2 + eraOrder * 8 + jitter;
      }

      if (def.category === 'goods') {
        const existingSameDef = obs.buildings.filter((b) => b.defId === def.id).length;
        const needBonus = existingSameDef === 0 ? 32 : existingSameDef === 1 ? 8 : -20;
        return 46 + needBonus + w.goods * 2.5 + eraOrder * 6 + jitter;
      }

      return 25 + jitter;
    }

    case 'move_building':
      // Only offered when the city is walled in
      return 125 + jitter;

    default:
      return 10 + jitter;
  }
}

export function chooseUtilityAction(
  obs: SemanticObservation,
  persona: PersonaDef = DEFAULT_PERSONA,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  rng: SeededRng = createRng(42),
  minScoreThreshold = 45,
): LegalAction | null {
  let bestAction: LegalAction | null = null;
  let bestScore = minScoreThreshold;

  for (const action of obs.legalActions) {
    const score = scoreActionForPersona(action, obs, persona, registry, rng);
    if (score > bestScore) {
      bestScore = score;
      bestAction = action;
    }
  }

  return bestAction;
}

export interface UtilityTurnResult {
  state: PlayerState;
  events: DomainEvent[];
  actionsTaken: LegalAction[];
}

/**
 * Executes a simulated "login session" for a Utility-AI emulated community member,
 * taking up to `maxActions` prioritized legal commands.
 */
export function runUtilityAgentTurn(
  player: PlayerState,
  nowMs: number,
  registry: GameDataRegistry = DEFAULT_GAME_DATA,
  rng: SeededRng = createRng(player.score + nowMs),
  maxActions = 5,
): UtilityTurnResult {
  const persona = (player.personaId ? registry.getPersona(player.personaId) : undefined) ?? DEFAULT_PERSONA;
  let current = player;
  const allEvents: DomainEvent[] = [];
  const actionsTaken: LegalAction[] = [];

  for (let i = 0; i < maxActions; i++) {
    const obs = buildSemanticObservation(current, nowMs, registry, { compactActions: true });
    const chosen = chooseUtilityAction(obs, persona, registry, rng);
    if (!chosen) break;

    const result = executeCommand(current, chosen.command, nowMs, registry);
    if (!result.ok) break;

    current = result.state;
    allEvents.push(...result.events);
    actionsTaken.push(chosen);
  }

  return { state: current, events: allEvents, actionsTaken };
}

/**
 * Renders a pre-generated CAPEX persona dialogue line for a community event.
 */
export function renderPersonaDialogue(
  persona: PersonaDef,
  eventType: string,
  slots: Record<string, string>,
  rng: SeededRng = createRng(1),
): string | null {
  const templates = persona.dialogueTemplates[eventType];
  if (!templates || templates.length === 0) return null;
  const template = rng.pick(templates);
  return template.replace(/\{(\w+)\}/g, (_, key: string) => slots[key] ?? `{${key}}`);
}
