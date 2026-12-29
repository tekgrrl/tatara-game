import type { BuildingRotation, ControllerType, PlacedBuilding, PlayerState } from '@tatara/contracts';
import { DEFAULT_GAME_DATA, type GameDataRegistry } from '@tatara/game-data';
import { encodePlot } from './grid.js';

export interface CreateStarterPlayerOptions {
  id: string;
  name: string;
  cityName?: string;
  controller?: ControllerType;
  personaId?: string;
  llmConfig?: { model: string; endpoint?: string };
  starterGoods?: Record<string, number>;
  nowMs?: number;
}

const PERSONA_STARTER_GOODS: Record<string, Record<string, number>> = {
  kenji_builder: { lumber: 15 },
  elena_scholar: { dye: 15 },
  maren_artisan: { copper: 15 },
  soren_harmonizer: { stone: 15 },
  tomas_casual: { clay: 15 },
};

const DEFAULT_HUMAN_STARTER_GOODS: Record<string, number> = {
  lumber: 10,
  stone: 10,
  copper: 5,
};

/**
 * Creates a balanced Stone Age starter settlement inside a 24x24 (6x6 plot) world grid,
 * with the initial 3x3 plots (12x12 tiles) unlocked and a tidy road spine around the Town Hall.
 */
export function createStarterPlayer(
  options: CreateStarterPlayerOptions,
  _registry: GameDataRegistry = DEFAULT_GAME_DATA,
): PlayerState {
  const nowMs = options.nowMs ?? Date.now();
  let seq = 1;
  const makeBuilding = (
    defId: string,
    col: number,
    row: number,
    rotation: BuildingRotation = 0,
  ): PlacedBuilding => ({
    instanceId: `b_${seq++}`,
    defId,
    col,
    row,
    rotation,
    placedAtMs: nowMs,
    constructionCompletesAtMs: nowMs,
    lastCollectedAtMs: nowMs,
    activeProduction: null,
  });

  const unlockedPlots: string[] = [];
  for (let py = 0; py < 3; py++) {
    for (let px = 0; px < 3; px++) {
      unlockedPlots.push(encodePlot(px, py));
    }
  }

  const buildings: PlacedBuilding[] = [
    // Town Hall (4x4) in the northwest corner (0..3, 0..3)
    makeBuilding('town_hall', 0, 0),
    // Connected Dirt Trail spine running south along col=4 (rows 0..6) and west along row=4
    makeBuilding('dirt_trail', 4, 0),
    makeBuilding('dirt_trail', 4, 1),
    makeBuilding('dirt_trail', 4, 2),
    makeBuilding('dirt_trail', 4, 3),
    makeBuilding('dirt_trail', 4, 4),
    makeBuilding('dirt_trail', 4, 5),
    makeBuilding('dirt_trail', 4, 6),
    makeBuilding('dirt_trail', 3, 4),
    makeBuilding('dirt_trail', 2, 4),
    makeBuilding('dirt_trail', 1, 4),
    makeBuilding('dirt_trail', 0, 4),
    // Starter Residential (2 Huts = +28 population), rotated 90° (facing West onto col=4 trail)
    makeBuilding('hut', 5, 0, 90),
    makeBuilding('hut', 5, 2, 90),
    // Starter Production (1 Hunter Camp = 28 population), rotated 90° (entrance at 5,5 facing West onto 4,5)
    makeBuilding('hunter', 5, 4, 90),
    // Starter Decorations (2 Stone Obelisks = +36 happiness)
    makeBuilding('stone_obelisk', 0, 5),
    makeBuilding('stone_obelisk', 1, 5),
  ];

  return {
    id: options.id,
    name: options.name,
    controller: options.controller ?? 'human',
    personaId: options.personaId,
    llmConfig: options.llmConfig,
    era: 'stone_age',
    score: 100,
    createdAtMs: nowMs,
    lastActiveAtMs: nowMs,
    nextInstanceSeq: seq,
    inventory: {
      coins: 200,
      supplies: 120,
      goods: {
        ...(options.starterGoods ??
          (options.personaId && PERSONA_STARTER_GOODS[options.personaId]
            ? PERSONA_STARTER_GOODS[options.personaId]
            : DEFAULT_HUMAN_STARTER_GOODS)),
      },
    },
    research: {
      points: 5,
      maxRegenPoints: 10,
      lastRegenAtMs: nowMs,
      investedByTech: {},
      unlockedTechs: [],
    },
    city: {
      name: options.cityName ?? `${options.name}'s Hearth`,
      gridWidthPlots: 6,
      gridHeightPlots: 6,
      plotSize: 4,
      unlockedPlots,
      availableExpansions: 0,
      buildings,
    },
    army: {
      squad: [],
    },
  };
}
