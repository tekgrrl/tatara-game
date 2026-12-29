import type {
  BuildingDef,
  BuildingRotation,
  CityState,
  EntranceFacing,
  Footprint,
  GridCoord,
  PlacedBuilding,
  PlacementCandidate,
  PlotCoord,
} from '@tatara/contracts';
import type { GameDataRegistry } from '@tatara/game-data';

export const ALL_ROTATIONS: readonly BuildingRotation[] = [0, 90, 180, 270];

export function getRotatedFootprint(
  footprint: Footprint,
  rotation: BuildingRotation = 0,
): Footprint {
  if (rotation === 90 || rotation === 270) {
    return { width: footprint.height, height: footprint.width };
  }
  return { width: footprint.width, height: footprint.height };
}

export interface EntranceInfo {
  entranceTile: GridCoord;
  facing: EntranceFacing;
  roadCheckTile: GridCoord;
}

export function formatFacingDirection(facing: EntranceFacing): string {
  switch (facing) {
    case 'S':
      return 'South';
    case 'W':
      return 'West';
    case 'N':
      return 'North';
    case 'E':
      return 'East';
  }
}

/**
 * Computes the exact entrance square, outward facing direction, and road-check tile
 * immediately outside the entrance for a building placed at (col, row) with a clockwise rotation
 * (0=South, 90=West, 180=North, 270=East).
 */
export function getEntranceInfo(
  col: number,
  row: number,
  def: Pick<BuildingDef, 'footprint' | 'entranceOffset'>,
  rotation: BuildingRotation = 0,
): EntranceInfo {
  const { width: W, height: H } = def.footprint;
  const dc = def.entranceOffset?.dc ?? Math.floor(W / 2);
  const dr = def.entranceOffset?.dr ?? H - 1;

  let rotDc: number;
  let rotDr: number;
  let facing: EntranceFacing;
  let outDc: number;
  let outDr: number;

  switch (rotation) {
    case 0:
      rotDc = dc;
      rotDr = dr;
      facing = 'S';
      outDc = 0;
      outDr = 1;
      break;
    case 90:
      rotDc = H - 1 - dr;
      rotDr = dc;
      facing = 'W';
      outDc = -1;
      outDr = 0;
      break;
    case 180:
      rotDc = W - 1 - dc;
      rotDr = H - 1 - dr;
      facing = 'N';
      outDc = 0;
      outDr = -1;
      break;
    case 270:
      rotDc = dr;
      rotDr = W - 1 - dc;
      facing = 'E';
      outDc = 1;
      outDr = 0;
      break;
  }

  const entranceTile: GridCoord = { col: col + rotDc, row: row + rotDr };
  const roadCheckTile: GridCoord = {
    col: entranceTile.col + outDc,
    row: entranceTile.row + outDr,
  };

  return { entranceTile, facing, roadCheckTile };
}

export function encodeTile(col: number, row: number): string {
  return `${col},${row}`;
}

export function encodePlot(px: number, py: number): string {
  return `${px},${py}`;
}

export function decodePlot(key: string): PlotCoord {
  const [pxStr, pyStr] = key.split(',');
  return { px: Number(pxStr), py: Number(pyStr) };
}

export function getGridDimensions(city: CityState): { width: number; height: number } {
  return {
    width: city.gridWidthPlots * city.plotSize,
    height: city.gridHeightPlots * city.plotSize,
  };
}

export function isTileUnlocked(city: CityState, col: number, row: number): boolean {
  const { width, height } = getGridDimensions(city);
  if (col < 0 || row < 0 || col >= width || row >= height) {
    return false;
  }
  const px = Math.floor(col / city.plotSize);
  const py = Math.floor(row / city.plotSize);
  return city.unlockedPlots.includes(encodePlot(px, py));
}

export function getFootprintTiles(
  col: number,
  row: number,
  width: number,
  height: number,
): GridCoord[] {
  const tiles: GridCoord[] = [];
  for (let dc = 0; dc < width; dc++) {
    for (let dr = 0; dr < height; dr++) {
      tiles.push({ col: col + dc, row: row + dr });
    }
  }
  return tiles;
}

export function getOrthogonalNeighbors(col: number, row: number): GridCoord[] {
  return [
    { col: col + 1, row },
    { col: col - 1, row },
    { col, row: row + 1 },
    { col, row: row - 1 },
  ];
}

export function getFootprintAdjacentTiles(
  col: number,
  row: number,
  width: number,
  height: number,
): GridCoord[] {
  const inside = new Set<string>();
  const seen = new Set<string>();
  const adj: GridCoord[] = [];

  for (let dc = 0; dc < width; dc++) {
    for (let dr = 0; dr < height; dr++) {
      inside.add(encodeTile(col + dc, row + dr));
    }
  }

  for (let dc = 0; dc < width; dc++) {
    for (let dr = 0; dr < height; dr++) {
      for (const n of getOrthogonalNeighbors(col + dc, row + dr)) {
        const key = encodeTile(n.col, n.row);
        if (!inside.has(key) && !seen.has(key)) {
          seen.add(key);
          adj.push(n);
        }
      }
    }
  }

  return adj;
}

export function buildOccupancyMap(
  city: CityState,
  registry: GameDataRegistry,
  excludeInstanceId?: string,
): Map<string, PlacedBuilding> {
  const map = new Map<string, PlacedBuilding>();
  for (const b of city.buildings) {
    if (b.instanceId === excludeInstanceId) continue;
    const def = registry.getBuilding(b.defId);
    const { width, height } = getRotatedFootprint(def.footprint, b.rotation ?? 0);
    for (const tile of getFootprintTiles(b.col, b.row, width, height)) {
      map.set(encodeTile(tile.col, tile.row), b);
    }
  }
  return map;
}

export function canPlaceBuildingAt(
  city: CityState,
  registry: GameDataRegistry,
  def: BuildingDef,
  col: number,
  row: number,
  excludeInstanceId?: string,
  rotation: BuildingRotation = 0,
): { ok: true } | { ok: false; reason: string } {
  const occupancy = buildOccupancyMap(city, registry, excludeInstanceId);
  const { width, height } = getRotatedFootprint(def.footprint, rotation);
  const tiles = getFootprintTiles(col, row, width, height);

  for (const tile of tiles) {
    if (!isTileUnlocked(city, tile.col, tile.row)) {
      return {
        ok: false,
        reason: `Tile (${tile.col}, ${tile.row}) is outside unlocked city land.`,
      };
    }
    const existing = occupancy.get(encodeTile(tile.col, tile.row));
    if (existing) {
      const existingDef = registry.getBuilding(existing.defId);
      return {
        ok: false,
        reason: `Tile (${tile.col}, ${tile.row}) is occupied by ${existingDef.name}.`,
      };
    }
  }

  return { ok: true };
}

export interface RoadConnectivity {
  connectedRoadTiles: Set<string>;
  connectedBuildingIds: Set<string>;
}

/**
 * Computes road connectivity via orthogonal BFS starting from the Town Hall.
 * - A road tile is connected if it is adjacent to the Town Hall or another connected road tile.
 * - A building with `requiresRoad: true` is connected if at least one tile adjacent to its footprint
 *   is a connected road tile.
 * - Buildings with `requiresRoad: false` (Town Hall, decorations) are always connected,
 *   while road tiles themselves use `connectedRoadTiles`.
 */
export function computeRoadConnectivity(
  city: CityState,
  registry: GameDataRegistry,
): RoadConnectivity {
  const roadTiles = new Map<string, PlacedBuilding>();
  let townHall: PlacedBuilding | undefined;

  for (const b of city.buildings) {
    const def = registry.getBuilding(b.defId);
    if (def.category === 'town_hall') {
      townHall = b;
    } else if (def.category === 'road') {
      roadTiles.set(encodeTile(b.col, b.row), b);
    }
  }

  const connectedRoadTiles = new Set<string>();
  const queue: GridCoord[] = [];

  if (townHall) {
    const thDef = registry.getBuilding(townHall.defId);
    const thFootprint = getRotatedFootprint(thDef.footprint, townHall.rotation ?? 0);
    for (const adj of getFootprintAdjacentTiles(
      townHall.col,
      townHall.row,
      thFootprint.width,
      thFootprint.height,
    )) {
      const key = encodeTile(adj.col, adj.row);
      if (roadTiles.has(key) && !connectedRoadTiles.has(key)) {
        connectedRoadTiles.add(key);
        queue.push(adj);
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++]!;
    for (const n of getOrthogonalNeighbors(curr.col, curr.row)) {
      const key = encodeTile(n.col, n.row);
      if (roadTiles.has(key) && !connectedRoadTiles.has(key)) {
        connectedRoadTiles.add(key);
        queue.push(n);
      }
    }
  }

  const connectedBuildingIds = new Set<string>();
  for (const b of city.buildings) {
    const def = registry.getBuilding(b.defId);
    if (def.category === 'road') {
      if (connectedRoadTiles.has(encodeTile(b.col, b.row))) {
        connectedBuildingIds.add(b.instanceId);
      }
      continue;
    }
    if (!def.requiresRoad) {
      connectedBuildingIds.add(b.instanceId);
      continue;
    }
    // A road-requiring building is active/connected iff its entrance square opens onto a connected road tile
    const { roadCheckTile } = getEntranceInfo(b.col, b.row, def, b.rotation ?? 0);
    if (connectedRoadTiles.has(encodeTile(roadCheckTile.col, roadCheckTile.row))) {
      connectedBuildingIds.add(b.instanceId);
    }
  }

  return { connectedRoadTiles, connectedBuildingIds };
}

export function canPlaceExpansionAt(
  city: CityState,
  px: number,
  py: number,
): { ok: true } | { ok: false; reason: string } {
  if (px < 0 || py < 0 || px >= city.gridWidthPlots || py >= city.gridHeightPlots) {
    return { ok: false, reason: `Expansion plot (${px}, ${py}) is out of bounds.` };
  }
  const key = encodePlot(px, py);
  if (city.unlockedPlots.includes(key)) {
    return { ok: false, reason: `Expansion plot (${px}, ${py}) is already unlocked.` };
  }
  const unlockedSet = new Set(city.unlockedPlots);
  const adjacent = [
    encodePlot(px + 1, py),
    encodePlot(px - 1, py),
    encodePlot(px, py + 1),
    encodePlot(px, py - 1),
  ];
  if (!adjacent.some((k) => unlockedSet.has(k))) {
    return {
      ok: false,
      reason: `Expansion plot (${px}, ${py}) must be adjacent to an unlocked plot.`,
    };
  }
  return { ok: true };
}

export function getAvailableExpansionPlots(city: CityState): PlotCoord[] {
  const results: PlotCoord[] = [];
  for (let py = 0; py < city.gridHeightPlots; py++) {
    for (let px = 0; px < city.gridWidthPlots; px++) {
      if (canPlaceExpansionAt(city, px, py).ok) {
        results.push({ px, py });
      }
    }
  }
  return results;
}

function describeDirectionFromTownHall(
  city: CityState,
  registry: GameDataRegistry,
  col: number,
  row: number,
): string {
  const th = city.buildings.find((b) => registry.getBuilding(b.defId).category === 'town_hall');
  if (!th) return `at (${col}, ${row})`;
  const thDef = registry.getBuilding(th.defId);
  const thCenterCol = th.col + thDef.footprint.width / 2;
  const thCenterRow = th.row + thDef.footprint.height / 2;
  const dCol = col - thCenterCol;
  const dRow = row - thCenterRow;
  const ns = dRow < -1 ? 'north' : dRow > 1 ? 'south' : '';
  const ew = dCol < -1 ? 'west' : dCol > 1 ? 'east' : '';
  const dir = [ns, ew].filter(Boolean).join('-');
  return dir ? `${dir} of Town Hall` : 'near Town Hall';
}

/**
 * Smart Placement Solver used by both the Accessible UI's Smart Placement Assistant
 * and small local LLM agents so neither has to search coordinates blindly.
 */
export function findPlacementCandidates(
  city: CityState,
  registry: GameDataRegistry,
  def: BuildingDef,
  maxCandidates = 5,
): PlacementCandidate[] {
  const { width, height } = getGridDimensions(city);
  const occupancy = buildOccupancyMap(city, registry);
  const { connectedRoadTiles } = computeRoadConnectivity(city, registry);
  const th = city.buildings.find((b) => registry.getBuilding(b.defId).category === 'town_hall');
  const thTiles = new Set<string>();
  if (th) {
    const thDef = registry.getBuilding(th.defId);
    for (const t of getFootprintTiles(th.col, th.row, thDef.footprint.width, thDef.footprint.height)) {
      thTiles.add(encodeTile(t.col, t.row));
    }
  }

  const unlockedSet = new Set(city.unlockedPlots);
  const candidates: PlacementCandidate[] = [];
  const rotationsToTry: readonly BuildingRotation[] = def.requiresRoad
    ? ALL_ROTATIONS
    : def.footprint.width === def.footprint.height
      ? [0]
      : [0, 90];

  for (const rotation of rotationsToTry) {
    const rotFootprint = getRotatedFootprint(def.footprint, rotation);

    for (let row = 0; row <= height - rotFootprint.height; row++) {
      for (let col = 0; col <= width - rotFootprint.width; col++) {
        // Fast unlocked & unoccupied check
        let valid = true;
        for (let dc = 0; dc < rotFootprint.width && valid; dc++) {
          for (let dr = 0; dr < rotFootprint.height && valid; dr++) {
            const tc = col + dc;
            const tr = row + dr;
            const px = Math.floor(tc / city.plotSize);
            const py = Math.floor(tr / city.plotSize);
            if (!unlockedSet.has(encodePlot(px, py))) {
              valid = false;
              break;
            }
            if (occupancy.has(encodeTile(tc, tr))) {
              valid = false;
              break;
            }
          }
        }
        if (!valid) continue;

        const adj = getFootprintAdjacentTiles(col, row, rotFootprint.width, rotFootprint.height);
        const adjacentConnectedRoads = adj.filter((t) =>
          connectedRoadTiles.has(encodeTile(t.col, t.row)),
        ).length;
        const touchesTownHall = adj.some((t) => thTiles.has(encodeTile(t.col, t.row)));

        let connectedToRoad = !def.requiresRoad;
        let score = 0;
        let facing: EntranceFacing | undefined;

        if (def.category === 'road') {
          connectedToRoad = adjacentConnectedRoads > 0 || touchesTownHall;
          if (!connectedToRoad) continue;
          const emptyUnlockedNeighbors = adj.filter((t) => {
            if (t.col < 0 || t.row < 0 || t.col >= width || t.row >= height) return false;
            const px = Math.floor(t.col / city.plotSize);
            const py = Math.floor(t.row / city.plotSize);
            return unlockedSet.has(encodePlot(px, py)) && !occupancy.has(encodeTile(t.col, t.row));
          }).length;
          score =
            emptyUnlockedNeighbors * 12 +
            (adjacentConnectedRoads === 1 ? 20 : -adjacentConnectedRoads * 8) -
            (col + row) * 0.5;
        } else if (def.requiresRoad) {
          const entrance = getEntranceInfo(col, row, def, rotation);
          facing = entrance.facing;
          connectedToRoad = connectedRoadTiles.has(
            encodeTile(entrance.roadCheckTile.col, entrance.roadCheckTile.row),
          );
          if (!connectedToRoad) continue;
          const adjacentBuildings = adj.filter((t) =>
            occupancy.has(encodeTile(t.col, t.row)),
          ).length;
          score =
            50 +
            adjacentBuildings * 4 -
            Math.max(0, adjacentConnectedRoads - 2) * 3 -
            (col + row) * 0.8;
        } else {
          // Decorations: prefer spots that DO NOT waste prime road-adjacent tiles!
          connectedToRoad = true;
          score = 30 - adjacentConnectedRoads * 10 - (col + row) * 0.5;
        }

        const dir = describeDirectionFromTownHall(city, registry, col, row);
        const roadNote =
          def.category === 'road'
            ? 'extends road network'
            : def.requiresRoad && facing
              ? `facing ${formatFacingDirection(facing)} toward road`
              : adjacentConnectedRoads === 0
                ? 'off-road spot (saves road frontage)'
                : 'near road';

        candidates.push({
          col,
          row,
          rotation,
          facing,
          connectedToRoad,
          score,
          summary: `(${col},${row}) ${roadNote}, ${dir}`,
        });
      }
    }
  }

  candidates.sort(
    (a, b) => b.score - a.score || a.row - b.row || a.col - b.col || a.rotation - b.rotation,
  );
  return candidates.slice(0, maxCandidates);
}
