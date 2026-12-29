/**
 * Pure 2:1 dimetric/isometric projection, footprint geometry, painter's sort,
 * and hit-testing utilities for Tatara: Ages of Making.
 *
 * Coordinate convention:
 * - Grid (col, row) increases east (+col -> down-right) and south (+row -> down-left).
 * - gridToIso(col, row) returns the north (top) corner of tile (col, row).
 * - Tile (col, row) occupies [col, col + 1] x [row, row + 1].
 */

export const DEFAULT_TILE_WIDTH = 64;
export const DEFAULT_TILE_HEIGHT = 32;
export const DEFAULT_ELEVATION_UNIT = 24;

export interface IsoPoint {
  x: number;
  y: number;
}

export interface GridPoint {
  col: number;
  row: number;
}

export interface IsoCamera {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export interface FootprintDiamond {
  top: IsoPoint;
  right: IsoPoint;
  bottom: IsoPoint;
  left: IsoPoint;
  center: IsoPoint;
}

export interface IsoBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface SortableFootprint {
  id: string;
  col: number;
  row: number;
  width: number;
  height: number;
  isGround?: boolean;
}

/**
 * Projects grid coordinates (col, row) to 2:1 isometric world coordinates (x, y).
 * Integer (col, row) maps to the north (top) vertex of tile (col, row).
 */
export function gridToIso(
  col: number,
  row: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): IsoPoint {
  const halfW = tileWidth / 2;
  const halfH = tileHeight / 2;
  return {
    x: (col - row) * halfW,
    y: (col + row) * halfH,
  };
}

/**
 * Inverse projection from 2:1 isometric world coordinates (x, y) to continuous
 * fractional grid coordinates (col, row).
 */
export function isoToGrid(
  x: number,
  y: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): GridPoint {
  const halfW = tileWidth / 2;
  const halfH = tileHeight / 2;
  const nx = x / halfW;
  const ny = y / halfH;
  return {
    col: (nx + ny) / 2,
    row: (ny - nx) / 2,
  };
}

/**
 * Converts isometric world coordinates (x, y) to integer tile coordinates (col, row).
 */
export function isoToTile(
  x: number,
  y: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): GridPoint {
  const { col, row } = isoToGrid(x, y, tileWidth, tileHeight);
  return {
    col: Math.floor(col),
    row: Math.floor(row),
  };
}

/**
 * Transforms isometric world coordinates into CSS screen pixels given a camera.
 */
export function worldToScreen(point: IsoPoint, camera: IsoCamera): IsoPoint {
  return {
    x: point.x * camera.zoom + camera.offsetX,
    y: point.y * camera.zoom + camera.offsetY,
  };
}

/**
 * Transforms CSS screen pixels into isometric world coordinates given a camera.
 */
export function screenToWorld(point: IsoPoint, camera: IsoCamera): IsoPoint {
  return {
    x: (point.x - camera.offsetX) / camera.zoom,
    y: (point.y - camera.offsetY) / camera.zoom,
  };
}

/**
 * Converts CSS screen pixels directly to integer grid tile coordinates.
 */
export function screenToTile(
  screenX: number,
  screenY: number,
  camera: IsoCamera,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): GridPoint {
  const world = screenToWorld({ x: screenX, y: screenY }, camera);
  return isoToTile(world.x, world.y, tileWidth, tileHeight);
}

/**
 * Returns the 4 diamond vertices [top, right, bottom, left] of a single tile (col, row).
 */
export function getTileDiamond(
  col: number,
  row: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): [IsoPoint, IsoPoint, IsoPoint, IsoPoint] {
  return [
    gridToIso(col, row, tileWidth, tileHeight),
    gridToIso(col + 1, row, tileWidth, tileHeight),
    gridToIso(col + 1, row + 1, tileWidth, tileHeight),
    gridToIso(col, row + 1, tileWidth, tileHeight),
  ];
}

/**
 * Returns the 4 outer diamond corners and center point for a multi-tile footprint
 * occupying [col, col + width] x [row, row + height].
 */
export function getFootprintDiamond(
  col: number,
  row: number,
  width: number,
  height: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): FootprintDiamond {
  const top = gridToIso(col, row, tileWidth, tileHeight);
  const right = gridToIso(col + width, row, tileWidth, tileHeight);
  const bottom = gridToIso(col + width, row + height, tileWidth, tileHeight);
  const left = gridToIso(col, row + height, tileWidth, tileHeight);
  const center = gridToIso(col + width / 2, row + height / 2, tileWidth, tileHeight);
  return { top, right, bottom, left, center };
}

/**
 * Returns the 2D outer silhouette polygon of an extruded 2.5D isometric prism.
 * When elevationPx > 0, this is a 6-point hexagon covering the roof and front walls;
 * when elevationPx <= 0, it is the 4-point ground diamond.
 */
export function getBuildingPrismHull(
  col: number,
  row: number,
  width: number,
  height: number,
  elevationPx: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): IsoPoint[] {
  const { top, right, bottom, left } = getFootprintDiamond(
    col,
    row,
    width,
    height,
    tileWidth,
    tileHeight,
  );
  if (elevationPx <= 0) {
    return [top, right, bottom, left];
  }
  return [
    { x: top.x, y: top.y - elevationPx },
    { x: right.x, y: right.y - elevationPx },
    right,
    bottom,
    left,
    { x: left.x, y: left.y - elevationPx },
  ];
}

/**
 * Returns the axis-aligned isometric world bounding box of an extruded building footprint.
 */
export function getBuildingIsoBounds(
  col: number,
  row: number,
  width: number,
  height: number,
  elevationPx = 0,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): IsoBounds {
  const { top, right, bottom, left } = getFootprintDiamond(
    col,
    row,
    width,
    height,
    tileWidth,
    tileHeight,
  );
  const minX = left.x;
  const maxX = right.x;
  const minY = top.y - Math.max(0, elevationPx);
  const maxY = bottom.y;
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Standard ray-casting point-in-polygon test with inclusive boundary epsilon.
 */
export function isPointInPolygon(
  point: IsoPoint,
  polygon: readonly IsoPoint[],
): boolean {
  const n = polygon.length;
  if (n < 3) return false;

  // Check boundary proximity first so clicking right on an edge counts as inside
  const eps = 1e-6;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = polygon[j]!;
    const b = polygon[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq > 0) {
      const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq;
      if (t >= -eps && t <= 1 + eps) {
        const projX = a.x + t * dx;
        const projY = a.y + t * dy;
        const distSq = (point.x - projX) ** 2 + (point.y - projY) ** 2;
        if (distSq <= eps) {
          return true;
        }
      }
    }
  }

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i]!.x;
    const yi = polygon[i]!.y;
    const xj = polygon[j]!.x;
    const yj = polygon[j]!.y;

    const intersects =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Scalar depth heuristic for painter's sort based on footprint center (col + row).
 * For 1x1 tiles this equals col + row exactly.
 */
export function getPainterDepth(item: {
  col: number;
  row: number;
  width?: number;
  height?: number;
}): number {
  const w = item.width ?? 1;
  const h = item.height ?? 1;
  return item.col + item.row + (w - 1) * 0.5 + (h - 1) * 0.5;
}

/**
 * Returns true if footprint `a` is strictly behind footprint `b` in isometric
 * (+col, +row) view order and therefore MUST be drawn before `b`.
 */
export function isBehindInIsoOrder(
  a: Pick<SortableFootprint, 'col' | 'row' | 'width' | 'height'>,
  b: Pick<SortableFootprint, 'col' | 'row' | 'width' | 'height'>,
): boolean {
  const aMaxCol = a.col + a.width;
  const aMaxRow = a.row + a.height;
  const bMaxCol = b.col + b.width;
  const bMaxRow = b.row + b.height;

  const aWestOfB = aMaxCol <= b.col && a.row < bMaxRow;
  const aNorthOfB = aMaxRow <= b.row && a.col < bMaxCol;
  // Exclude pairs that are mutually diagonal in screen-X (A west & south of B, or A north & east of B)
  const bNorthOfA = bMaxRow <= a.row;
  const bWestOfA = bMaxCol <= a.col;

  return (aWestOfB && !bNorthOfA) || (aNorthOfB && !bWestOfA);
}

function compareFallbackDepth(a: SortableFootprint, b: SortableFootprint): number {
  const depthDiff = getPainterDepth(a) - getPainterDepth(b);
  if (depthDiff !== 0) return depthDiff;
  const originDiff = a.col + a.row - (b.col + b.row);
  if (originDiff !== 0) return originDiff;
  if (a.row !== b.row) return a.row - b.row;
  if (a.col !== b.col) return a.col - b.col;
  return a.id.localeCompare(b.id);
}

/**
 * Sorts buildings/items in exact back-to-front isometric painter's draw order:
 * 1. Ground-layer items (roads) are drawn first, sorted by col + row.
 * 2. Elevated buildings are topologically sorted by isometric occlusion constraints
 *    with deterministic (col + row) depth tie-breaking, preventing multi-tile clipping.
 */
export function sortByPaintersOrder<T extends SortableFootprint>(items: readonly T[]): T[] {
  const ground: T[] = [];
  const elevated: T[] = [];

  for (const item of items) {
    if (item.isGround) {
      ground.push(item);
    } else {
      elevated.push(item);
    }
  }

  ground.sort(compareFallbackDepth);

  const n = elevated.length;
  if (n <= 1) {
    return [...ground, ...elevated];
  }

  // Build DAG of strict isometric behind-relations
  const adj: number[][] = Array.from({ length: n }, () => []);
  const inDegree = new Int32Array(n);

  for (let i = 0; i < n; i++) {
    const a = elevated[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = elevated[j]!;
      if (isBehindInIsoOrder(a, b)) {
        adj[i]!.push(j);
        inDegree[j]!++;
      } else if (isBehindInIsoOrder(b, a)) {
        adj[j]!.push(i);
        inDegree[i]!++;
      }
    }
  }

  // Kahn's algorithm with deterministic smallest-depth selection
  const ready: number[] = [];
  for (let i = 0; i < n; i++) {
    if (inDegree[i] === 0) {
      ready.push(i);
    }
  }

  const orderedElevated: T[] = [];
  const visited = new Uint8Array(n);

  while (ready.length > 0) {
    // Pick the ready item with smallest fallback depth
    let bestIdx = 0;
    for (let k = 1; k < ready.length; k++) {
      if (compareFallbackDepth(elevated[ready[k]!]!, elevated[ready[bestIdx]!]!) < 0) {
        bestIdx = k;
      }
    }
    const u = ready.splice(bestIdx, 1)[0]!;
    visited[u] = 1;
    orderedElevated.push(elevated[u]!);

    for (const v of adj[u]!) {
      inDegree[v]!--;
      if (inDegree[v] === 0) {
        ready.push(v);
      }
    }
  }

  // Safety fallback in case overlapping footprints ever created a cycle
  if (orderedElevated.length < n) {
    const remaining: T[] = [];
    for (let i = 0; i < n; i++) {
      if (!visited[i]) {
        remaining.push(elevated[i]!);
      }
    }
    remaining.sort(compareFallbackDepth);
    orderedElevated.push(...remaining);
  }

  return [...ground, ...orderedElevated];
}

/**
 * Hit-tests an isometric world point against painter-sorted buildings (front-to-back),
 * checking each building's extruded 2.5D prism silhouette.
 * Returns the topmost hit building, or null if none match.
 */
export function hitTestBuildings<T extends SortableFootprint & { elevationPx: number }>(
  worldPoint: IsoPoint,
  sortedBuildings: readonly T[],
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): T | null {
  for (let i = sortedBuildings.length - 1; i >= 0; i--) {
    const b = sortedBuildings[i]!;
    const bounds = getBuildingIsoBounds(
      b.col,
      b.row,
      b.width,
      b.height,
      b.elevationPx,
      tileWidth,
      tileHeight,
    );
    if (
      worldPoint.x < bounds.minX ||
      worldPoint.x > bounds.maxX ||
      worldPoint.y < bounds.minY ||
      worldPoint.y > bounds.maxY
    ) {
      continue;
    }
    const hull = getBuildingPrismHull(
      b.col,
      b.row,
      b.width,
      b.height,
      b.elevationPx,
      tileWidth,
      tileHeight,
    );
    if (isPointInPolygon(worldPoint, hull)) {
      return b;
    }
  }
  return null;
}

/**
 * Computes isometric world bounds encompassing all unlocked plots (and optional extra plots).
 */
export function computeCityIsoBounds(
  unlockedPlots: readonly string[],
  plotSize: number,
  extraPlots: readonly { px: number; py: number }[] = [],
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
  topElevationMargin = 72,
  bottomMargin = 20,
): IsoBounds {
  const coords: { px: number; py: number }[] = [];
  for (const key of unlockedPlots) {
    const [pxStr, pyStr] = key.split(',');
    const px = Number(pxStr);
    const py = Number(pyStr);
    if (!Number.isNaN(px) && !Number.isNaN(py)) {
      coords.push({ px, py });
    }
  }
  for (const p of extraPlots) {
    coords.push(p);
  }

  if (coords.length === 0) {
    const b = getBuildingIsoBounds(0, 0, plotSize, plotSize, topElevationMargin, tileWidth, tileHeight);
    return {
      ...b,
      maxY: b.maxY + bottomMargin,
      height: b.height + bottomMargin,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const { px, py } of coords) {
    const b = getBuildingIsoBounds(
      px * plotSize,
      py * plotSize,
      plotSize,
      plotSize,
      topElevationMargin,
      tileWidth,
      tileHeight,
    );
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  const finalMaxY = maxY + Math.max(0, bottomMargin);

  return {
    minX,
    maxX,
    minY,
    maxY: finalMaxY,
    width: maxX - minX,
    height: finalMaxY - minY,
  };
}

export interface EdgeArrowGeometry {
  edgeMid: IsoPoint;
  start: IsoPoint;
  tip: IsoPoint;
  dirX: number;
  dirY: number;
}

/**
 * Computes isometric world-space geometry for a directional entrance arrow pointing
 * from `fromTile` across the shared edge into adjacent orthogonal `toTile`.
 */
export function getEdgeArrowGeometry(
  fromCol: number,
  fromRow: number,
  toCol: number,
  toRow: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): EdgeArrowGeometry {
  const fromCenter = gridToIso(fromCol + 0.5, fromRow + 0.5, tileWidth, tileHeight);
  const toCenter = gridToIso(toCol + 0.5, toRow + 0.5, tileWidth, tileHeight);
  const edgeMid: IsoPoint = {
    x: (fromCenter.x + toCenter.x) / 2,
    y: (fromCenter.y + toCenter.y) / 2,
  };
  const dx = toCenter.x - fromCenter.x;
  const dy = toCenter.y - fromCenter.y;
  const len = Math.hypot(dx, dy) || 1;
  const dirX = dx / len;
  const dirY = dy / len;

  // Arrow starts slightly inside the entrance tile and points cleanly into the road-check tile
  const start: IsoPoint = {
    x: edgeMid.x - dx * 0.14,
    y: edgeMid.y - dy * 0.14,
  };
  const tip: IsoPoint = {
    x: edgeMid.x + dx * 0.42,
    y: edgeMid.y + dy * 0.42,
  };
  return { edgeMid, start, tip, dirX, dirY };
}

/**
 * Computes a camera that centers and fits `bounds` cleanly inside a viewport,
 * reserving optional `bottomClearance` pixels for bottom overlay bars.
 */
export function computeFitCamera(
  bounds: IsoBounds,
  viewportWidth: number,
  viewportHeight: number,
  padding = 48,
  minZoom = 0.5,
  maxZoom = 4.0,
  bottomClearance = 0,
): IsoCamera {
  const safeBottom = Math.max(0, bottomClearance);
  const usableW = Math.max(100, viewportWidth - padding * 2);
  const usableH = Math.max(100, viewportHeight - padding * 2 - safeBottom);
  const rawZoom = Math.min(usableW / Math.max(1, bounds.width), usableH / Math.max(1, bounds.height));
  // Clamp default fit zoom gently so tiny cities aren't over-zoomed while still filling the frame
  const zoom = Math.max(minZoom, Math.min(Math.min(maxZoom, 1.45), rawZoom));
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    zoom,
    offsetX: viewportWidth / 2 - centerX * zoom,
    offsetY: (viewportHeight - safeBottom) / 2 - centerY * zoom,
  };
}
