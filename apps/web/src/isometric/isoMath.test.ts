import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TILE_HEIGHT,
  DEFAULT_TILE_WIDTH,
  computeCityIsoBounds,
  computeFitCamera,
  getBuildingIsoBounds,
  getBuildingPrismHull,
  getEdgeArrowGeometry,
  getFootprintDiamond,
  getPainterDepth,
  getTileDiamond,
  gridToIso,
  hitTestBuildings,
  isPointInPolygon,
  isoToGrid,
  isoToTile,
  screenToTile,
  screenToWorld,
  sortByPaintersOrder,
  worldToScreen,
  type IsoCamera,
  type SortableFootprint,
} from './isoMath';

describe('isoMath projection round-trips', () => {
  it('projects origin (0, 0) to (0, 0) and maintains exact 2:1 dimetric ratio', () => {
    expect(gridToIso(0, 0)).toEqual({ x: 0, y: 0 });
    expect(gridToIso(1, 0)).toEqual({
      x: DEFAULT_TILE_WIDTH / 2,
      y: DEFAULT_TILE_HEIGHT / 2,
    });
    expect(gridToIso(0, 1)).toEqual({
      x: -DEFAULT_TILE_WIDTH / 2,
      y: DEFAULT_TILE_HEIGHT / 2,
    });
    expect(gridToIso(1, 1)).toEqual({ x: 0, y: DEFAULT_TILE_HEIGHT });
  });

  it('round-trips arbitrary grid coordinates through gridToIso and isoToGrid', () => {
    const samples = [
      { col: 0, row: 0 },
      { col: 5, row: 2 },
      { col: 11, row: 11 },
      { col: 3.25, row: 7.75 },
      { col: 0.5, row: 0.5 },
      { col: 18.4, row: 1.1 },
    ];
    for (const s of samples) {
      const iso = gridToIso(s.col, s.row);
      const back = isoToGrid(iso.x, iso.y);
      expect(back.col).toBeCloseTo(s.col, 8);
      expect(back.row).toBeCloseTo(s.row, 8);
    }
  });

  it('maps any point inside a tile diamond back to the exact integer tile via isoToTile', () => {
    for (let col = 0; col < 12; col++) {
      for (let row = 0; row < 12; row++) {
        const center = gridToIso(col + 0.5, row + 0.5);
        expect(isoToTile(center.x, center.y)).toEqual({ col, row });

        // Slightly offset points inside the tile still resolve to (col, row)
        const nearTop = gridToIso(col + 0.1, row + 0.1);
        expect(isoToTile(nearTop.x, nearTop.y)).toEqual({ col, row });

        const nearBottom = gridToIso(col + 0.9, row + 0.9);
        expect(isoToTile(nearBottom.x, nearBottom.y)).toEqual({ col, row });
      }
    }
  });

  it('round-trips camera worldToScreen, screenToWorld, and screenToTile across zoom levels', () => {
    const cameras: IsoCamera[] = [
      { offsetX: 400, offsetY: 120, zoom: 1 },
      { offsetX: 250, offsetY: -40, zoom: 0.5 },
      { offsetX: 800, offsetY: 300, zoom: 2.5 },
      { offsetX: -120, offsetY: 500, zoom: 4.0 },
    ];

    for (const cam of cameras) {
      const targetTile = { col: 6, row: 4 };
      const worldCenter = gridToIso(targetTile.col + 0.5, targetTile.row + 0.5);
      const screen = worldToScreen(worldCenter, cam);
      const backWorld = screenToWorld(screen, cam);
      expect(backWorld.x).toBeCloseTo(worldCenter.x, 8);
      expect(backWorld.y).toBeCloseTo(worldCenter.y, 8);
      expect(screenToTile(screen.x, screen.y, cam)).toEqual(targetTile);
    }
  });
});

describe('isoMath diamond & bounding geometry', () => {
  it('generates a valid 4-vertex tile diamond containing its center and excluding neighbors', () => {
    const diamond = getTileDiamond(3, 2);
    expect(diamond).toHaveLength(4);
    const center = gridToIso(3.5, 2.5);
    expect(isPointInPolygon(center, diamond)).toBe(true);

    const eastNeighbor = gridToIso(4.5, 2.5);
    const southNeighbor = gridToIso(3.5, 3.5);
    expect(isPointInPolygon(eastNeighbor, diamond)).toBe(false);
    expect(isPointInPolygon(southNeighbor, diamond)).toBe(false);
  });

  it('computes footprint diamond and extruded prism bounds accurately', () => {
    const fp = getFootprintDiamond(0, 0, 4, 4);
    expect(fp.top).toEqual(gridToIso(0, 0));
    expect(fp.right).toEqual(gridToIso(4, 0));
    expect(fp.bottom).toEqual(gridToIso(4, 4));
    expect(fp.left).toEqual(gridToIso(0, 4));
    expect(fp.center).toEqual(gridToIso(2, 2));

    const bounds = getBuildingIsoBounds(0, 0, 4, 4, 48);
    expect(bounds.minX).toBe(fp.left.x);
    expect(bounds.maxX).toBe(fp.right.x);
    expect(bounds.minY).toBe(fp.top.y - 48);
    expect(bounds.maxY).toBe(fp.bottom.y);

    const hull = getBuildingPrismHull(0, 0, 4, 4, 48);
    expect(hull).toHaveLength(6);
    expect(getBuildingPrismHull(0, 0, 1, 1, 0)).toHaveLength(4);
  });

  it('computes city bounds and centered fit camera', () => {
    const plots = ['0,0', '1,0', '0,1', '1,1'];
    const bounds = computeCityIsoBounds(plots, 4);
    expect(bounds.width).toBeGreaterThan(0);
    expect(bounds.height).toBeGreaterThan(0);

    const cam = computeFitCamera(bounds, 1000, 600);
    expect(cam.zoom).toBeGreaterThanOrEqual(0.5);
    expect(cam.zoom).toBeLessThanOrEqual(4.0);
    // City center should project directly to viewport center
    const centerScreen = worldToScreen(
      { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 },
      cam,
    );
    expect(centerScreen.x).toBeCloseTo(500, 5);
    expect(centerScreen.y).toBeCloseTo(300, 5);

    // With bottomClearance reserved for an overlay status strip, the bottom corner stays cleanly above it
    const camWithStrip = computeFitCamera(bounds, 1000, 600, 44, 0.5, 4.0, 48);
    const bottomScreen = worldToScreen({ x: 0, y: bounds.maxY }, camWithStrip);
    expect(bottomScreen.y).toBeLessThanOrEqual(600 - 48);
  });
});

describe('isoMath painter sort order', () => {
  it('sorts 1x1 items back-to-front by col + row', () => {
    const items: SortableFootprint[] = [
      { id: 'c', col: 3, row: 3, width: 1, height: 1 },
      { id: 'a', col: 0, row: 0, width: 1, height: 1 },
      { id: 'b', col: 1, row: 1, width: 1, height: 1 },
    ];
    const sorted = sortByPaintersOrder(items);
    expect(sorted.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(getPainterDepth(items[1]!)).toBe(0);
    expect(getPainterDepth(items[0]!)).toBe(6);
  });

  it('draws ground-layer roads before elevated buildings', () => {
    const items: SortableFootprint[] = [
      { id: 'hall', col: 0, row: 0, width: 4, height: 4, isGround: false },
      { id: 'road_front', col: 4, row: 4, width: 1, height: 1, isGround: true },
      { id: 'road_back', col: 4, row: 0, width: 1, height: 1, isGround: true },
      { id: 'hunter', col: 5, row: 4, width: 3, height: 3, isGround: false },
    ];
    const sorted = sortByPaintersOrder(items);
    expect(sorted.map((x) => x.id)).toEqual(['road_back', 'road_front', 'hall', 'hunter']);
  });

  it('handles asymmetric multi-tile footprints without occlusion inversion', () => {
    // Building B at (3, 2) 1x1 is strictly north of wide Building A at (0, 3) 4x1,
    // so B MUST be drawn before A even though B.col + B.row (5) > A.col + A.row (3)!
    const items: SortableFootprint[] = [
      { id: 'wide_south', col: 0, row: 3, width: 4, height: 1 },
      { id: 'small_north', col: 3, row: 2, width: 1, height: 1 },
    ];
    const sorted = sortByPaintersOrder(items);
    expect(sorted.map((x) => x.id)).toEqual(['small_north', 'wide_south']);
  });

  it('draws a 4x4 Town Hall at (0,0) before buildings to its east and south', () => {
    const items: SortableFootprint[] = [
      { id: 'hut_east', col: 5, row: 0, width: 2, height: 2 },
      { id: 'obelisk_south', col: 0, row: 5, width: 1, height: 1 },
      { id: 'town_hall', col: 0, row: 0, width: 4, height: 4 },
      { id: 'hunter_se', col: 5, row: 4, width: 3, height: 3 },
    ];
    const sorted = sortByPaintersOrder(items);
    const idx = (id: string) => sorted.findIndex((b) => b.id === id);
    expect(idx('town_hall')).toBeLessThan(idx('hut_east'));
    expect(idx('town_hall')).toBeLessThan(idx('obelisk_south'));
    expect(idx('hut_east')).toBeLessThan(idx('hunter_se'));
  });
});

describe('isoMath 2.5D building hit-testing', () => {
  it('selects the front-most building when elevated roof overlaps a rear building', () => {
    const buildings = sortByPaintersOrder([
      { id: 'back', col: 1, row: 1, width: 2, height: 2, elevationPx: 30 },
      { id: 'front', col: 2, row: 3, width: 2, height: 2, elevationPx: 60 },
    ]);

    // Click near the elevated roof peak of the front building, which projects upward
    // over the south portion of the back building
    const frontTop = gridToIso(2, 3);
    const roofPoint = { x: frontTop.x, y: frontTop.y - 45 };
    const hit = hitTestBuildings(roofPoint, buildings);
    expect(hit?.id).toBe('front');

    // Click on the upper north roof of the back building where front does not reach
    const backTop = gridToIso(1, 1);
    const backRoofPoint = { x: backTop.x, y: backTop.y - 15 };
    expect(hitTestBuildings(backRoofPoint, buildings)?.id).toBe('back');

    // Click far away in empty space
    expect(hitTestBuildings({ x: 9999, y: 9999 }, buildings)).toBeNull();
  });

  it('sorts and hit-tests rotated asymmetric 4x3 and 3x4 footprints accurately', () => {
    // 3x4 rotated kiln at (1, 1) next to 4x3 kiln at (4, 1)
    const buildings = sortByPaintersOrder([
      { id: 'kiln_east_4x3', col: 4, row: 1, width: 4, height: 3, elevationPx: 36 },
      { id: 'kiln_west_3x4', col: 1, row: 1, width: 3, height: 4, elevationPx: 36 },
    ]);
    expect(buildings.map((b) => b.id)).toEqual(['kiln_west_3x4', 'kiln_east_4x3']);

    // Tile (2, 4) belongs only to the rotated 3x4 west kiln (rows 1..4)
    const westTileCenter = gridToIso(2.5, 4.5);
    expect(hitTestBuildings(westTileCenter, buildings)?.id).toBe('kiln_west_3x4');

    // Tile (7, 2) belongs only to the 4x3 east kiln (cols 4..7)
    const eastTileCenter = gridToIso(7.5, 2.5);
    expect(hitTestBuildings(eastTileCenter, buildings)?.id).toBe('kiln_east_4x3');
  });

  it('computes outward entrance arrow geometry for all four cardinal directions', () => {
    const cases = [
      { toCol: 5, toRow: 6, expectedMid: gridToIso(5.5, 6) }, // South (+row)
      { toCol: 4, toRow: 5, expectedMid: gridToIso(5, 5.5) }, // West (-col)
      { toCol: 5, toRow: 4, expectedMid: gridToIso(5.5, 5) }, // North (-row)
      { toCol: 6, toRow: 5, expectedMid: gridToIso(6, 5.5) }, // East (+col)
    ];

    for (const c of cases) {
      const arrow = getEdgeArrowGeometry(5, 5, c.toCol, c.toRow);
      expect(arrow.edgeMid.x).toBeCloseTo(c.expectedMid.x, 6);
      expect(arrow.edgeMid.y).toBeCloseTo(c.expectedMid.y, 6);
      // Tip must lie inside the road-check target tile
      expect(isoToTile(arrow.tip.x, arrow.tip.y)).toEqual({ col: c.toCol, row: c.toRow });
    }
  });
});
