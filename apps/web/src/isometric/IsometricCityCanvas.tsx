import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BuildingDef,
  BuildingRotation,
  BuildingStatusSummary,
  GameCommand,
  PlacedBuilding,
  PlacementCandidate,
  PlotCoord,
  ResourceBundle,
  VisualHint,
} from '@tatara/contracts';
import {
  canAfford,
  encodePlot,
  encodeTile,
  formatFacingDirection,
  formatResourceBundle,
  getAvailableExpansionPlots,
  getEntranceInfo,
  getFootprintAdjacentTiles,
  getFootprintTiles,
  getGridDimensions,
  getRotatedFootprint,
  isTileUnlocked,
  type EntranceInfo,
} from '@tatara/sim-core';
import type { CityViewProps } from '../types';
import {
  DEFAULT_ELEVATION_UNIT,
  DEFAULT_TILE_HEIGHT,
  DEFAULT_TILE_WIDTH,
  computeCityIsoBounds,
  computeFitCamera,
  getEdgeArrowGeometry,
  getFootprintDiamond,
  getTileDiamond,
  gridToIso,
  hitTestBuildings,
  screenToTile,
  screenToWorld,
  sortByPaintersOrder,
  worldToScreen,
  type GridPoint,
  type IsoCamera,
  type IsoPoint,
  type SortableFootprint,
} from './isoMath';
import './IsometricCityCanvas.css';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.0;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD_PX = 5;
const MAGNIFIER_LONG_PRESS_MS = 450;
const MAGNIFIER_LEVELS = [0, 2, 3, 4] as const;
type MagnifierLevel = (typeof MAGNIFIER_LEVELS)[number];

type AidAwarePlacedBuilding = PlacedBuilding & {
  motivatedBy?: string | null;
  polishedUntilMs?: number | null;
};

type AidAwareBuildingSummary = BuildingStatusSummary & {
  motivated?: boolean;
  polishedUntilMs?: number | null;
};

type IsometricCityCanvasProps = CityViewProps & {
  readOnly?: boolean;
  visitingLabel?: string;
};

interface RenderableBuilding extends SortableFootprint {
  instanceId: string;
  placed: AidAwarePlacedBuilding;
  def: BuildingDef;
  summary: AidAwareBuildingSummary | undefined;
  elevationPx: number;
  rotation: BuildingRotation;
  entranceInfo: EntranceInfo | null;
  isMotivated: boolean;
  motivatedBy: string | null;
  isPolished: boolean;
  polishedRemainingSec: number;
}

interface PlacementCheck {
  ok: boolean;
  reason: string;
  connectedToRoad: boolean;
  entrance: EntranceInfo | null;
}

interface CanvasPalette {
  bgTop: string;
  bgBottom: string;
  tileEven: string;
  tileOdd: string;
  tileStroke: string;
  plotBorder: string;
  cliffLeft: string;
  cliffRight: string;
  cliffStroke: string;
  expansionFill: string;
  expansionHoverFill: string;
  expansionStroke: string;
  expansionText: string;
  buildingStroke: string;
  buildingOutlineWidth: number;
  selectedStroke: string;
  cursorStroke: string;
  validFill: string;
  validHatch: string;
  validStroke: string;
  warnFill: string;
  warnHatch: string;
  warnStroke: string;
  invalidFill: string;
  invalidHatch: string;
  invalidStroke: string;
  entranceConnected: string;
  entranceDisconnected: string;
  shadowFill: string;
  labelBg: string;
  labelText: string;
  labelBorder: string;
}

const STANDARD_PALETTE: CanvasPalette = {
  bgTop: '#DDD0B8',
  bgBottom: '#CBBAA0',
  tileEven: '#BFC98F',
  tileOdd: '#B5BF85',
  tileStroke: 'rgba(72, 82, 46, 0.3)',
  plotBorder: 'rgba(102, 78, 46, 0.58)',
  cliffLeft: '#8B6D4B',
  cliffRight: '#6E5336',
  cliffStroke: '#523C25',
  expansionFill: 'rgba(218, 179, 98, 0.28)',
  expansionHoverFill: 'rgba(232, 185, 76, 0.52)',
  expansionStroke: '#9D6A14',
  expansionText: '#4D3204',
  buildingStroke: '#2E2620',
  buildingOutlineWidth: 1.25,
  selectedStroke: '#1D4ED8',
  cursorStroke: '#A63D1F',
  validFill: 'rgba(28, 132, 74, 0.34)',
  validHatch: 'rgba(16, 102, 54, 0.72)',
  validStroke: '#146C3A',
  warnFill: 'rgba(217, 119, 6, 0.32)',
  warnHatch: 'rgba(180, 83, 9, 0.76)',
  warnStroke: '#B45309',
  invalidFill: 'rgba(186, 36, 36, 0.34)',
  invalidHatch: 'rgba(150, 20, 20, 0.75)',
  invalidStroke: '#A61C1C',
  entranceConnected: '#15803D',
  entranceDisconnected: '#DC2626',
  shadowFill: 'rgba(28, 22, 14, 0.22)',
  labelBg: 'rgba(25, 29, 34, 0.88)',
  labelText: '#F8F5EE',
  labelBorder: '#D4B475',
};

const HIGH_CONTRAST_PALETTE: CanvasPalette = {
  bgTop: '#050507',
  bgBottom: '#0B0D12',
  tileEven: '#1A241E',
  tileOdd: '#121A15',
  tileStroke: 'rgba(255, 255, 255, 0.42)',
  plotBorder: '#FFE600',
  cliffLeft: '#3A3A3A',
  cliffRight: '#242424',
  cliffStroke: '#FFFFFF',
  expansionFill: 'rgba(0, 240, 255, 0.24)',
  expansionHoverFill: 'rgba(0, 240, 255, 0.46)',
  expansionStroke: '#00F0FF',
  expansionText: '#FFFFFF',
  buildingStroke: '#FFFFFF',
  buildingOutlineWidth: 2.4,
  selectedStroke: '#00F0FF',
  cursorStroke: '#FFE600',
  validFill: 'rgba(0, 240, 255, 0.32)',
  validHatch: '#00F0FF',
  validStroke: '#00F0FF',
  warnFill: 'rgba(255, 230, 0, 0.3)',
  warnHatch: '#FFE600',
  warnStroke: '#FFE600',
  invalidFill: 'rgba(255, 70, 140, 0.36)',
  invalidHatch: '#FF5CA8',
  invalidStroke: '#FF5CA8',
  entranceConnected: '#00F0FF',
  entranceDisconnected: '#FF5CA8',
  shadowFill: 'rgba(0, 0, 0, 0.55)',
  labelBg: '#000000',
  labelText: '#FFFFFF',
  labelBorder: '#FFE600',
};

// ============================================================================
// Pure Color & Canvas Drawing Helpers
// ============================================================================

function parseHexColor(color: string): [number, number, number] {
  const trimmed = color.trim();
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  const clean = trimmed.replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return [
      Number.isNaN(r) ? 128 : r,
      Number.isNaN(g) ? 128 : g,
      Number.isNaN(b) ? 128 : b,
    ];
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isNaN(r) ? 128 : r,
    Number.isNaN(g) ? 128 : g,
    Number.isNaN(b) ? 128 : b,
  ];
}

function shadeHex(color: string, factor: number): string {
  const [r, g, b] = parseHexColor(color);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0');
  if (factor >= 0) {
    return `#${toHex(r + (255 - r) * factor)}${toHex(g + (255 - g) * factor)}${toHex(b + (255 - b) * factor)}`;
  }
  const mult = 1 + factor;
  return `#${toHex(r * mult)}${toHex(g * mult)}${toHex(b * mult)}`;
}

function formatDurationShort(sec: number): string {
  if (sec <= 0) return 'now';
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s > 0 && m < 10 ? `${m}m ${s}s` : `${m}m`;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatCategoryLabel(category: BuildingDef['category']): string {
  switch (category) {
    case 'town_hall':
      return 'Town Hall';
    case 'road':
      return 'Road';
    case 'residential':
      return 'Residential';
    case 'production':
      return 'Production';
    case 'goods':
      return 'Goods';
    case 'cultural':
      return 'Cultural';
    case 'decoration':
      return 'Decoration';
  }
}

function drawWallDoorway(
  ctx: CanvasRenderingContext2D,
  face: 'S' | 'E',
  leftPt: IsoPoint,
  bottomPt: IsoPoint,
  rightPt: IsoPoint,
  baseZ: number,
  doorHalfW: number,
  doorH: number,
  fill: string,
  stroke: string,
  lineWidth = 0.9,
): void {
  if (face === 'S') {
    // Front-left wall (left -> bottom, slope +2:+1)
    const cx = (leftPt.x + bottomPt.x) / 2;
    const cy = (leftPt.y + bottomPt.y) / 2 - baseZ;
    const dy = doorHalfW * 0.5;
    drawPolygon(
      ctx,
      [
        { x: cx - doorHalfW, y: cy - dy },
        { x: cx + doorHalfW, y: cy + dy },
        { x: cx + doorHalfW, y: cy + dy - doorH },
        { x: cx - doorHalfW, y: cy - dy - doorH },
      ],
      fill,
      stroke,
      lineWidth,
    );
  } else {
    // Front-right wall (bottom -> right, slope +2:-1)
    const cx = (bottomPt.x + rightPt.x) / 2;
    const cy = (bottomPt.y + rightPt.y) / 2 - baseZ;
    const dy = doorHalfW * 0.5;
    drawPolygon(
      ctx,
      [
        { x: cx - doorHalfW, y: cy + dy },
        { x: cx + doorHalfW, y: cy - dy },
        { x: cx + doorHalfW, y: cy - dy - doorH },
        { x: cx - doorHalfW, y: cy + dy - doorH },
      ],
      fill,
      stroke,
      lineWidth,
    );
  }
}

function drawBackThresholdMat(
  ctx: CanvasRenderingContext2D,
  face: 'W' | 'N',
  topPt: IsoPoint,
  rightPt: IsoPoint,
  leftPt: IsoPoint,
  fill: string,
  stroke: string,
): void {
  if (face === 'W') {
    // Back-left edge (top -> left)
    const mx = (topPt.x + leftPt.x) / 2;
    const my = (topPt.y + leftPt.y) / 2;
    drawPolygon(
      ctx,
      [
        { x: mx - 5, y: my - 2.5 },
        { x: mx + 5, y: my - 7.5 },
        { x: mx + 1, y: my + 2.5 },
        { x: mx - 9, y: my + 1.5 },
      ],
      fill,
      stroke,
      1,
    );
  } else {
    // Back-right edge (top -> right)
    const mx = (topPt.x + rightPt.x) / 2;
    const my = (topPt.y + rightPt.y) / 2;
    drawPolygon(
      ctx,
      [
        { x: mx - 5, y: my - 7.5 },
        { x: mx + 5, y: my - 2.5 },
        { x: mx + 9, y: my + 1.5 },
        { x: mx - 1, y: my + 2.5 },
      ],
      fill,
      stroke,
      1,
    );
  }
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  points: readonly IsoPoint[],
  fill?: string,
  stroke?: string,
  lineWidth = 1,
): void {
  if (points.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i]!.x, points[i]!.y);
  }
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function drawExtrudedPrism(
  ctx: CanvasRenderingContext2D,
  top: IsoPoint,
  right: IsoPoint,
  bottom: IsoPoint,
  left: IsoPoint,
  baseZ: number,
  heightPx: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  stroke: string,
  lineWidth: number,
): void {
  const bTop = { x: top.x, y: top.y - baseZ };
  const bRight = { x: right.x, y: right.y - baseZ };
  const bBottom = { x: bottom.x, y: bottom.y - baseZ };
  const bLeft = { x: left.x, y: left.y - baseZ };

  const tTop = { x: bTop.x, y: bTop.y - heightPx };
  const tRight = { x: bRight.x, y: bRight.y - heightPx };
  const tBottom = { x: bBottom.x, y: bBottom.y - heightPx };
  const tLeft = { x: bLeft.x, y: bLeft.y - heightPx };

  // Left (SW) face
  drawPolygon(ctx, [tLeft, tBottom, bBottom, bLeft], leftColor, stroke, lineWidth);
  // Right (SE) face
  drawPolygon(ctx, [tBottom, tRight, bRight, bBottom], rightColor, stroke, lineWidth);
  // Top face
  drawPolygon(ctx, [tTop, tRight, tBottom, tLeft], topColor, stroke, lineWidth);
}

function insetDiamond(
  col: number,
  row: number,
  width: number,
  height: number,
  inset: number,
) {
  return getFootprintDiamond(
    col + inset,
    row + inset,
    Math.max(0.2, width - inset * 2),
    Math.max(0.2, height - inset * 2),
  );
}

function drawRoadTile(
  ctx: CanvasRenderingContext2D,
  building: RenderableBuilding,
  roadAndHallTiles: ReadonlySet<string>,
  highContrast: boolean,
  palette: CanvasPalette,
): void {
  const { col, row, def } = building;
  const diamond = getTileDiamond(col, row);
  const primary = highContrast ? '#4E5A65' : def.visualHint.primaryColor;
  const accent = highContrast ? '#DCE5EE' : def.visualHint.accentColor;

  // Base road pad
  const pad = insetDiamond(col, row, 1, 1, 0.08);
  drawPolygon(
    ctx,
    [pad.top, pad.right, pad.bottom, pad.left],
    shadeHex(primary, -0.06),
    highContrast ? '#FFFFFF' : shadeHex(accent, -0.15),
    highContrast ? 1.8 : 0.9,
  );

  // Draw road arms connecting to adjacent roads / Town Hall
  const center = pad.center;
  const dirs: Array<{ dc: number; dr: number; edgeMid: IsoPoint }> = [
    { dc: 0, dr: -1, edgeMid: { x: (diamond[0].x + diamond[1].x) / 2, y: (diamond[0].y + diamond[1].y) / 2 } },
    { dc: 1, dr: 0, edgeMid: { x: (diamond[1].x + diamond[2].x) / 2, y: (diamond[1].y + diamond[2].y) / 2 } },
    { dc: 0, dr: 1, edgeMid: { x: (diamond[2].x + diamond[3].x) / 2, y: (diamond[2].y + diamond[3].y) / 2 } },
    { dc: -1, dr: 0, edgeMid: { x: (diamond[3].x + diamond[0].x) / 2, y: (diamond[3].y + diamond[0].y) / 2 } },
  ];

  ctx.save();
  ctx.strokeStyle = highContrast ? '#FFE600' : shadeHex(primary, 0.16);
  ctx.lineWidth = def.id === 'dirt_trail' ? 9 : 11;
  ctx.lineCap = 'round';
  let hasNeighbor = false;
  for (const d of dirs) {
    if (roadAndHallTiles.has(encodeTile(col + d.dc, row + d.dr))) {
      hasNeighbor = true;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(d.edgeMid.x, d.edgeMid.y);
      ctx.stroke();
    }
  }
  if (!hasNeighbor) {
    ctx.beginPath();
    ctx.arc(center.x, center.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = highContrast ? '#FFE600' : shadeHex(primary, 0.16);
    ctx.fill();
  }

  // Texture details per road era
  if (def.id === 'cobbled_path' || def.id === 'gravel_road') {
    ctx.fillStyle = highContrast ? '#000000' : accent;
    const stones = [
      { dx: -6, dy: -2 },
      { dx: 5, dy: -1 },
      { dx: -1, dy: 4 },
      { dx: 7, dy: 3 },
    ];
    for (const s of stones) {
      ctx.beginPath();
      ctx.ellipse(center.x + s.dx, center.y + s.dy, 2.4, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Dirt trail pebbles
    ctx.fillStyle = highContrast ? '#000000' : accent;
    ctx.fillRect(center.x - 5, center.y - 1, 2, 1.5);
    ctx.fillRect(center.x + 4, center.y + 2, 2, 1.5);
  }
  ctx.restore();

  if (building.summary && !building.summary.connected) {
    drawPolygon(
      ctx,
      diamond,
      undefined,
      palette.invalidStroke,
      highContrast ? 2.5 : 1.5,
    );
  }
}

function drawProceduralBuilding(
  ctx: CanvasRenderingContext2D,
  building: RenderableBuilding,
  palette: CanvasPalette,
  highContrast: boolean,
  reducedMotion: boolean,
  timeMs: number,
  isSelected: boolean,
  isHovered: boolean,
): void {
  const { col, row, width, height, def, summary, elevationPx } = building;
  const visual: VisualHint = def.visualHint;
  const isConstructing = summary?.status === 'constructing';
  const isProducing = summary?.status === 'producing';
  const isDisconnected = summary ? !summary.connected : false;

  const base = insetDiamond(col, row, width, height, 0.08);
  const fullDiamond = getFootprintDiamond(col, row, width, height);

  // Subtle drop shadow under the building
  ctx.save();
  drawPolygon(
    ctx,
    [
      { x: base.top.x + 4, y: base.top.y + 3 },
      { x: base.right.x + 6, y: base.right.y + 3 },
      { x: base.bottom.x + 4, y: base.bottom.y + 4 },
      { x: base.left.x + 2, y: base.left.y + 3 },
    ],
    palette.shadowFill,
  );

  // Selection / hover footprint halo
  if (isSelected || isHovered) {
    drawPolygon(
      ctx,
      [fullDiamond.top, fullDiamond.right, fullDiamond.bottom, fullDiamond.left],
      isSelected
        ? highContrast
          ? 'rgba(0, 240, 255, 0.25)'
          : 'rgba(29, 78, 216, 0.16)'
        : highContrast
          ? 'rgba(255, 230, 0, 0.2)'
          : 'rgba(255, 255, 255, 0.22)',
      isSelected ? palette.selectedStroke : palette.cursorStroke,
      isSelected ? (highContrast ? 3.2 : 2.4) : 1.5,
    );
  }

  // Disconnected warning border on ground footprint
  if (isDisconnected) {
    ctx.save();
    ctx.setLineDash([5, 4]);
    drawPolygon(
      ctx,
      [fullDiamond.top, fullDiamond.right, fullDiamond.bottom, fullDiamond.left],
      undefined,
      palette.invalidStroke,
      highContrast ? 3 : 2,
    );
    ctx.restore();
  }

  const primary = highContrast ? shadeHex(visual.primaryColor, 0.15) : visual.primaryColor;
  const accent = highContrast ? shadeHex(visual.accentColor, 0.2) : visual.accentColor;
  const stroke = palette.buildingStroke;
  const lw = palette.buildingOutlineWidth;

  if (isConstructing) {
    ctx.globalAlpha = 0.78;
    // Draw low foundation + wooden scaffolding poles
    drawExtrudedPrism(
      ctx,
      base.top,
      base.right,
      base.bottom,
      base.left,
      0,
      Math.max(10, elevationPx * 0.42),
      shadeHex(primary, 0.12),
      shadeHex(primary, -0.15),
      shadeHex(primary, -0.32),
      stroke,
      lw,
    );
    // Scaffolding poles & crossbars
    const scaffoldH = Math.max(18, elevationPx * 0.8);
    ctx.strokeStyle = highContrast ? '#FFE600' : '#A8743B';
    ctx.lineWidth = highContrast ? 2.6 : 1.8;
    for (const corner of [base.top, base.right, base.bottom, base.left]) {
      ctx.beginPath();
      ctx.moveTo(corner.x, corner.y);
      ctx.lineTo(corner.x, corner.y - scaffoldH);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(base.left.x, base.left.y - scaffoldH * 0.72);
    ctx.lineTo(base.bottom.x, base.bottom.y - scaffoldH * 0.72);
    ctx.lineTo(base.right.x, base.right.y - scaffoldH * 0.72);
    ctx.stroke();
    ctx.restore();
    return;
  }

  switch (visual.silhouette) {
    case 'hall': {
      // Grand stepped plaza + main keep + golden pitched roof + spire
      drawExtrudedPrism(
        ctx,
        base.top,
        base.right,
        base.bottom,
        base.left,
        0,
        7,
        shadeHex(accent, 0.1),
        shadeHex(accent, -0.2),
        shadeHex(accent, -0.35),
        stroke,
        lw,
      );
      const keep = insetDiamond(col, row, width, height, 0.45);
      const keepH = elevationPx * 0.52;
      drawExtrudedPrism(
        ctx,
        keep.top,
        keep.right,
        keep.bottom,
        keep.left,
        7,
        keepH,
        shadeHex(primary, 0.14),
        shadeHex(primary, -0.08),
        shadeHex(primary, -0.26),
        stroke,
        lw,
      );
      // Upper clerestory tier
      const upper = insetDiamond(col, row, width, height, 0.95);
      const upperBaseZ = 7 + keepH;
      const upperH = elevationPx * 0.28;
      drawExtrudedPrism(
        ctx,
        upper.top,
        upper.right,
        upper.bottom,
        upper.left,
        upperBaseZ,
        upperH,
        shadeHex(accent, 0.12),
        shadeHex(accent, -0.14),
        shadeHex(accent, -0.3),
        stroke,
        lw,
      );
      // Pyramid hip roof crowning the clerestory
      const roofBaseZ = upperBaseZ + upperH;
      const apex = { x: upper.center.x, y: upper.center.y - roofBaseZ - elevationPx * 0.38 };
      const rTop = { x: upper.top.x, y: upper.top.y - roofBaseZ };
      const rRight = { x: upper.right.x, y: upper.right.y - roofBaseZ };
      const rBottom = { x: upper.bottom.x, y: upper.bottom.y - roofBaseZ };
      const rLeft = { x: upper.left.x, y: upper.left.y - roofBaseZ };
      drawPolygon(ctx, [rLeft, rBottom, apex], shadeHex(primary, 0.08), stroke, lw);
      drawPolygon(ctx, [rBottom, rRight, apex], shadeHex(primary, -0.18), stroke, lw);
      drawPolygon(ctx, [rTop, rRight, apex], shadeHex(primary, 0.22), stroke, lw);
      drawPolygon(ctx, [rTop, rLeft, apex], shadeHex(primary, 0.16), stroke, lw);

      // Spire & golden banner
      ctx.strokeStyle = highContrast ? '#FFE600' : '#D49B2A';
      ctx.lineWidth = highContrast ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y);
      ctx.lineTo(apex.x, apex.y - 16);
      ctx.stroke();
      drawPolygon(
        ctx,
        [
          { x: apex.x, y: apex.y - 16 },
          { x: apex.x + 11, y: apex.y - 12 },
          { x: apex.x, y: apex.y - 8 },
        ],
        highContrast ? '#FFE600' : '#E85D2A',
        stroke,
        1,
      );

      // Front arched doorway on SE wall
      const doorMidX = (keep.bottom.x + keep.right.x) / 2;
      const doorMidY = (keep.bottom.y + keep.right.y) / 2 - 7;
      drawPolygon(
        ctx,
        [
          { x: doorMidX - 5, y: doorMidY + 2 },
          { x: doorMidX + 5, y: doorMidY - 3 },
          { x: doorMidX + 5, y: doorMidY - 14 },
          { x: doorMidX - 5, y: doorMidY - 9 },
        ],
        highContrast ? '#000000' : '#3A2312',
        stroke,
        1,
      );
      break;
    }

    case 'hut': {
      // Cozy Stone Age hut: low wall base + steep conical thatched roof
      const body = insetDiamond(col, row, width, height, 0.22);
      const wallH = elevationPx * 0.42;
      drawExtrudedPrism(
        ctx,
        body.top,
        body.right,
        body.bottom,
        body.left,
        0,
        wallH,
        shadeHex(primary, 0.1),
        shadeHex(primary, -0.1),
        shadeHex(primary, -0.28),
        stroke,
        lw,
      );
      // Overhanging thatched roof pyramid
      const eaves = insetDiamond(col, row, width, height, 0.08);
      const apex = { x: eaves.center.x, y: eaves.center.y - wallH - elevationPx * 0.82 };
      const eTop = { x: eaves.top.x, y: eaves.top.y - wallH };
      const eRight = { x: eaves.right.x, y: eaves.right.y - wallH };
      const eBottom = { x: eaves.bottom.x, y: eaves.bottom.y - wallH };
      const eLeft = { x: eaves.left.x, y: eaves.left.y - wallH };
      drawPolygon(ctx, [eTop, eLeft, apex], shadeHex(primary, 0.22), stroke, lw);
      drawPolygon(ctx, [eTop, eRight, apex], shadeHex(primary, 0.14), stroke, lw);
      drawPolygon(ctx, [eLeft, eBottom, apex], shadeHex(accent, 0.14), stroke, lw);
      drawPolygon(ctx, [eBottom, eRight, apex], shadeHex(accent, -0.14), stroke, lw);

      // Align doorway/threshold with building entranceFacing (S/W/N/E)
      const hutFacing = building.entranceInfo?.facing ?? 'S';
      if (hutFacing === 'S' || hutFacing === 'E') {
        drawWallDoorway(
          ctx,
          hutFacing,
          body.left,
          body.bottom,
          body.right,
          0,
          4,
          9,
          '#2C1D11',
          stroke,
          0.9,
        );
      } else {
        drawBackThresholdMat(
          ctx,
          hutFacing,
          base.top,
          base.right,
          base.left,
          shadeHex(accent, 0.12),
          stroke,
        );
        // Side window on visible wall so back-facing huts still look detailed
        drawWallDoorway(
          ctx,
          hutFacing === 'W' ? 'S' : 'E',
          body.left,
          body.bottom,
          body.right,
          wallH * 0.35,
          3,
          4.5,
          highContrast ? '#FFE600' : '#FFE39C',
          stroke,
          0.9,
        );
      }
      break;
    }

    case 'house': {
      // Bronze/Iron Age residential house with optional stilts + gabled pitched roof + windows
      const isStilt = def.id === 'stilt_house';
      const stiltH = isStilt ? 9 : 0;
      const body = insetDiamond(col, row, width, height, 0.18);

      if (isStilt) {
        ctx.strokeStyle = highContrast ? '#FFE600' : shadeHex(accent, -0.1);
        ctx.lineWidth = highContrast ? 3 : 2.4;
        for (const p of [body.left, body.bottom, body.right]) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x, p.y - stiltH);
          ctx.stroke();
        }
      }

      const wallH = elevationPx * 0.58;
      drawExtrudedPrism(
        ctx,
        body.top,
        body.right,
        body.bottom,
        body.left,
        stiltH,
        wallH,
        shadeHex(primary, 0.15),
        shadeHex(primary, -0.05),
        shadeHex(primary, -0.25),
        stroke,
        lw,
      );

      // Gabled roof oriented by building rotation
      const roofZ = stiltH + wallH;
      const ridgeH = elevationPx * 0.48;
      const rTop = { x: body.top.x, y: body.top.y - roofZ };
      const rRight = { x: body.right.x, y: body.right.y - roofZ };
      const rBottom = { x: body.bottom.x, y: body.bottom.y - roofZ };
      const rLeft = { x: body.left.x, y: body.left.y - roofZ };

      if (building.rotation === 90 || building.rotation === 270) {
        // Ridge runs NE -> SW
        const ridgeNE = {
          x: (body.top.x + body.right.x) / 2,
          y: (body.top.y + body.right.y) / 2 - roofZ - ridgeH,
        };
        const ridgeSW = {
          x: (body.left.x + body.bottom.x) / 2,
          y: (body.left.y + body.bottom.y) / 2 - roofZ - ridgeH,
        };
        drawPolygon(ctx, [rTop, rLeft, ridgeSW, ridgeNE], shadeHex(accent, 0.16), stroke, lw);
        drawPolygon(ctx, [rRight, rBottom, ridgeSW, ridgeNE], shadeHex(accent, -0.1), stroke, lw);
        drawPolygon(ctx, [rLeft, rBottom, ridgeSW], shadeHex(primary, -0.14), stroke, lw);
      } else {
        // Ridge runs NW -> SE
        const ridgeNW = {
          x: (body.top.x + body.left.x) / 2,
          y: (body.top.y + body.left.y) / 2 - roofZ - ridgeH,
        };
        const ridgeSE = {
          x: (body.right.x + body.bottom.x) / 2,
          y: (body.right.y + body.bottom.y) / 2 - roofZ - ridgeH,
        };
        // North-east roof slope
        drawPolygon(ctx, [rTop, rRight, ridgeSE, ridgeNW], shadeHex(accent, 0.18), stroke, lw);
        // South-west roof slope
        drawPolygon(ctx, [rLeft, rBottom, ridgeSE, ridgeNW], shadeHex(accent, -0.08), stroke, lw);
        // Front-right gable triangle
        drawPolygon(ctx, [rBottom, rRight, ridgeSE], shadeHex(primary, -0.18), stroke, lw);
      }

      // Align front door & glowing windows with entranceFacing
      const houseFacing = building.entranceInfo?.facing ?? 'S';
      const winColor = highContrast ? '#FFE600' : '#FFE39C';
      if (houseFacing === 'S') {
        drawWallDoorway(ctx, 'S', body.left, body.bottom, body.right, stiltH, 4, 10, '#332013', stroke, 1);
        drawWallDoorway(ctx, 'E', body.left, body.bottom, body.right, stiltH + wallH * 0.38, 3.5, 5, winColor, stroke, 1);
      } else if (houseFacing === 'E') {
        drawWallDoorway(ctx, 'E', body.left, body.bottom, body.right, stiltH, 4, 10, '#332013', stroke, 1);
        drawWallDoorway(ctx, 'S', body.left, body.bottom, body.right, stiltH + wallH * 0.38, 3.5, 5, winColor, stroke, 1);
      } else {
        drawBackThresholdMat(ctx, houseFacing, base.top, base.right, base.left, shadeHex(accent, 0.15), stroke);
        drawWallDoorway(ctx, 'S', body.left, body.bottom, body.right, stiltH + wallH * 0.38, 3.5, 5, winColor, stroke, 1);
        drawWallDoorway(ctx, 'E', body.left, body.bottom, body.right, stiltH + wallH * 0.38, 3.5, 5, winColor, stroke, 1);
      }
      break;
    }

    case 'kiln': {
      // Forge / Pottery Kiln / Tatara Furnace with stepped masonry body, glowing hearth, & chimney stack
      const body = insetDiamond(col, row, width, height, 0.16);
      const wallH = elevationPx * 0.5;
      drawExtrudedPrism(
        ctx,
        body.top,
        body.right,
        body.bottom,
        body.left,
        0,
        wallH,
        shadeHex(primary, 0.12),
        shadeHex(primary, -0.1),
        shadeHex(primary, -0.28),
        stroke,
        lw,
      );

      // Secondary upper furnace housing
      const core = insetDiamond(col, row, width, height, 0.55);
      const coreH = elevationPx * 0.32;
      drawExtrudedPrism(
        ctx,
        core.top,
        core.right,
        core.bottom,
        core.left,
        wallH,
        coreH,
        shadeHex(primary, 0.2),
        shadeHex(primary, -0.05),
        shadeHex(primary, -0.22),
        stroke,
        lw,
      );

      // Tapered chimney stack rising from center-back
      const chimX = core.center.x - 4;
      const chimBaseY = core.center.y - wallH - coreH;
      const chimTopY = chimBaseY - elevationPx * 0.52;
      drawPolygon(
        ctx,
        [
          { x: chimX - 9, y: chimBaseY },
          { x: chimX + 9, y: chimBaseY },
          { x: chimX + 6, y: chimTopY },
          { x: chimX - 6, y: chimTopY },
        ],
        shadeHex(primary, -0.18),
        stroke,
        lw,
      );
      // Chimney rim
      drawPolygon(
        ctx,
        [
          { x: chimX - 7, y: chimTopY },
          { x: chimX, y: chimTopY - 3.5 },
          { x: chimX + 7, y: chimTopY },
          { x: chimX, y: chimTopY + 3.5 },
        ],
        '#221E1B',
        stroke,
        1,
      );

      // Glowing ember hearth aligned with entranceFacing (pulses softly when producing)
      const glowPulse =
        isProducing && !reducedMotion ? 0.8 + 0.2 * Math.sin(timeMs * 0.006) : 0.85;
      const kilnFacing = building.entranceInfo?.facing ?? 'E';
      const emberColor = highContrast ? '#FFE600' : accent;
      ctx.save();
      ctx.globalAlpha = glowPulse;
      if (kilnFacing === 'S' || kilnFacing === 'E') {
        drawWallDoorway(ctx, kilnFacing, body.left, body.bottom, body.right, 2, 6.5, 10, emberColor, stroke, 1);
      } else {
        drawBackThresholdMat(ctx, kilnFacing, base.top, base.right, base.left, emberColor, stroke);
        // Secondary ember vent window on visible side wall
        drawWallDoorway(
          ctx,
          kilnFacing === 'W' ? 'S' : 'E',
          body.left,
          body.bottom,
          body.right,
          wallH * 0.28,
          4.5,
          5.5,
          emberColor,
          stroke,
          1,
        );
      }
      ctx.restore();

      // Smoke puffs rising from chimney when active or for Tatara Furnace
      if (isProducing || def.id === 'tatara_furnace') {
        const phase = reducedMotion ? 0.35 : (timeMs * 0.0007) % 1;
        for (let i = 0; i < 3; i++) {
          const t = (phase + i * 0.33) % 1;
          const sx = chimX + Math.sin(t * 5 + i) * 4 + t * 8;
          const sy = chimTopY - 5 - t * 24;
          const r = 3.5 + t * 4.5;
          ctx.save();
          ctx.globalAlpha = (1 - t) * (highContrast ? 0.85 : 0.5);
          ctx.fillStyle = highContrast ? '#E6E6E6' : '#F3EDE2';
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      break;
    }

    case 'workshop': {
      // Craftsman compound: courtyard foundation + main shed placed opposite entranceFacing,
      // with open entry yard & welcome porch/doorway aligned directly toward entranceFacing!
      const wsFacing = building.entranceInfo?.facing ?? 'S';
      drawExtrudedPrism(
        ctx,
        base.top,
        base.right,
        base.bottom,
        base.left,
        0,
        5,
        shadeHex(primary, 0.22),
        shadeHex(primary, -0.15),
        shadeHex(primary, -0.32),
        stroke,
        lw,
      );

      // Position main shed away from the entrance edge so the open entry yard faces the road
      const shedW = wsFacing === 'W' || wsFacing === 'E' ? Math.max(1, width * 0.58) : Math.max(1, width * 0.72);
      const shedH = wsFacing === 'N' || wsFacing === 'S' ? Math.max(1, height * 0.58) : Math.max(1, height * 0.72);
      let shedCol = col + (width - shedW) / 2;
      let shedRow = row + (height - shedH) / 2;
      if (wsFacing === 'S') {
        shedRow = row + 0.16;
      } else if (wsFacing === 'N') {
        shedRow = row + height - shedH - 0.16;
      } else if (wsFacing === 'W') {
        shedCol = col + width - shedW - 0.16;
      } else if (wsFacing === 'E') {
        shedCol = col + 0.16;
      }

      const shed = getFootprintDiamond(shedCol, shedRow, shedW, shedH);
      const wallH = elevationPx * 0.56;

      // Entry apron / welcome mat on the entrance side of the courtyard (drawn before/under shed for W/N)
      const entTile = building.entranceInfo?.entranceTile ?? {
        col: col + Math.floor(width / 2),
        row: row + height - 1,
      };
      const porch = insetDiamond(entTile.col, entTile.row, 1, 1, 0.2);
      drawPolygon(
        ctx,
        [
          { x: porch.top.x, y: porch.top.y - 5 },
          { x: porch.right.x, y: porch.right.y - 5 },
          { x: porch.bottom.x, y: porch.bottom.y - 5 },
          { x: porch.left.x, y: porch.left.y - 5 },
        ],
        shadeHex(accent, 0.18),
        stroke,
        1,
      );

      drawExtrudedPrism(
        ctx,
        shed.top,
        shed.right,
        shed.bottom,
        shed.left,
        5,
        wallH,
        shadeHex(primary, 0.14),
        shadeHex(primary, -0.06),
        shadeHex(primary, -0.24),
        stroke,
        lw,
      );

      // Doorway on the shed wall facing the entrance courtyard (when visible on S or E)
      if (wsFacing === 'S' || wsFacing === 'E') {
        drawWallDoorway(ctx, wsFacing, shed.left, shed.bottom, shed.right, 5, 4.5, 10, '#2B1B10', stroke, 1);
      }

      // Pitched shed roof
      const rZ = 5 + wallH;
      const apex = { x: shed.center.x, y: shed.center.y - rZ - elevationPx * 0.38 };
      drawPolygon(
        ctx,
        [
          { x: shed.top.x, y: shed.top.y - rZ },
          { x: shed.left.x, y: shed.left.y - rZ },
          apex,
        ],
        shadeHex(accent, 0.2),
        stroke,
        lw,
      );
      drawPolygon(
        ctx,
        [
          { x: shed.left.x, y: shed.left.y - rZ },
          { x: shed.bottom.x, y: shed.bottom.y - rZ },
          apex,
        ],
        shadeHex(accent, 0.04),
        stroke,
        lw,
      );
      drawPolygon(
        ctx,
        [
          { x: shed.bottom.x, y: shed.bottom.y - rZ },
          { x: shed.right.x, y: shed.right.y - rZ },
          apex,
        ],
        shadeHex(accent, -0.18),
        stroke,
        lw,
      );

      // Yard craft table / canopy bench positioned cleanly on the entrance side next to the doorway
      let benchCol = entTile.col + 0.18;
      let benchRow = entTile.row + 0.18;
      if (wsFacing === 'W' || wsFacing === 'E') {
        benchRow = entTile.row > row ? row + 0.2 : row + height - 0.85;
      } else {
        benchCol = entTile.col > col ? col + 0.2 : col + width - 0.85;
      }
      const yard = getFootprintDiamond(benchCol, benchRow, 0.62, 0.62);
      drawExtrudedPrism(
        ctx,
        yard.top,
        yard.right,
        yard.bottom,
        yard.left,
        5,
        7,
        shadeHex(accent, 0.25),
        shadeHex(accent, -0.1),
        shadeHex(accent, -0.25),
        stroke,
        1,
      );
      break;
    }

    case 'monument': {
      // Stepped stone pedestal + tall tapered obelisk spire
      drawExtrudedPrism(
        ctx,
        base.top,
        base.right,
        base.bottom,
        base.left,
        0,
        7,
        shadeHex(primary, 0.15),
        shadeHex(primary, -0.1),
        shadeHex(primary, -0.28),
        stroke,
        lw,
      );
      const cx = base.center.x;
      const cy = base.center.y - 7;
      const spireH = elevationPx * 1.05;
      const halfBase = width >= 2 ? 12 : 7;
      const halfTop = width >= 2 ? 5.5 : 3;

      // Left face of tapered obelisk
      drawPolygon(
        ctx,
        [
          { x: cx - halfBase, y: cy },
          { x: cx, y: cy + halfBase * 0.5 },
          { x: cx, y: cy - spireH + halfTop * 0.5 },
          { x: cx - halfTop, y: cy - spireH },
        ],
        shadeHex(primary, 0.18),
        stroke,
        lw,
      );
      // Right face of tapered obelisk
      drawPolygon(
        ctx,
        [
          { x: cx, y: cy + halfBase * 0.5 },
          { x: cx + halfBase, y: cy },
          { x: cx + halfTop, y: cy - spireH },
          { x: cx, y: cy - spireH + halfTop * 0.5 },
        ],
        shadeHex(primary, -0.18),
        stroke,
        lw,
      );
      // Pyramidion golden/accent tip
      const tip = { x: cx, y: cy - spireH - 10 };
      drawPolygon(
        ctx,
        [
          { x: cx - halfTop, y: cy - spireH },
          { x: cx, y: cy - spireH + halfTop * 0.5 },
          tip,
        ],
        shadeHex(accent, 0.2),
        stroke,
        lw,
      );
      drawPolygon(
        ctx,
        [
          { x: cx, y: cy - spireH + halfTop * 0.5 },
          { x: cx + halfTop, y: cy - spireH },
          tip,
        ],
        shadeHex(accent, -0.1),
        stroke,
        lw,
      );
      break;
    }

    case 'garden': {
      // Cultural sanctuary: Stone Circle or Public Bathhouse
      drawExtrudedPrism(
        ctx,
        base.top,
        base.right,
        base.bottom,
        base.left,
        0,
        7,
        def.id === 'public_bath' ? shadeHex(accent, 0.08) : shadeHex(primary, 0.12),
        shadeHex(primary, -0.12),
        shadeHex(primary, -0.28),
        stroke,
        lw,
      );

      if (def.id === 'public_bath') {
        // Shimmering reflecting pool inside marble colonnade
        const pool = insetDiamond(col, row, width, height, 0.75);
        drawPolygon(
          ctx,
          [
            { x: pool.top.x, y: pool.top.y - 7 },
            { x: pool.right.x, y: pool.right.y - 7 },
            { x: pool.bottom.x, y: pool.bottom.y - 7 },
            { x: pool.left.x, y: pool.left.y - 7 },
          ],
          highContrast ? '#00D8FF' : '#3CA2C8',
          stroke,
          lw,
        );
        // Corner pillars along north-west portico
        const pillarPositions = [
          gridToIso(col + 0.5, row + 0.5),
          gridToIso(col + width - 0.5, row + 0.5),
          gridToIso(col + 0.5, row + height - 0.5),
          gridToIso(col + width - 0.5, row + height - 0.5),
        ];
        for (const p of pillarPositions) {
          drawPolygon(
            ctx,
            [
              { x: p.x - 4, y: p.y - 7 },
              { x: p.x + 4, y: p.y - 7 },
              { x: p.x + 4, y: p.y - 7 - elevationPx * 0.6 },
              { x: p.x - 4, y: p.y - 7 - elevationPx * 0.6 },
            ],
            shadeHex(accent, 0.15),
            stroke,
            1.2,
          );
        }
      } else {
        // Stone Circle: ring of standing megaliths around a central altar
        const cx = base.center.x;
        const cy = base.center.y - 7;
        const stoneCount = 6;
        const rx = width * 10;
        const ry = height * 5.2;
        for (let i = 0; i < stoneCount; i++) {
          const angle = (i / stoneCount) * Math.PI * 2 + 0.35;
          const sx = cx + Math.cos(angle) * rx;
          const sy = cy + Math.sin(angle) * ry;
          const sh = elevationPx * 0.55;
          drawPolygon(
            ctx,
            [
              { x: sx - 4, y: sy },
              { x: sx + 4, y: sy },
              { x: sx + 3.5, y: sy - sh },
              { x: sx - 3.5, y: sy - sh },
            ],
            shadeHex(accent, i % 2 === 0 ? 0.08 : -0.1),
            stroke,
            lw,
          );
        }
        // Central stone lintel altar
        drawPolygon(
          ctx,
          [
            { x: cx - 10, y: cy - 2 },
            { x: cx, y: cy - 7 },
            { x: cx + 10, y: cy - 2 },
            { x: cx, y: cy + 3 },
          ],
          shadeHex(primary, 0.25),
          stroke,
          lw,
        );
      }
      break;
    }

    default: {
      drawExtrudedPrism(
        ctx,
        base.top,
        base.right,
        base.bottom,
        base.left,
        0,
        elevationPx,
        shadeHex(primary, 0.14),
        shadeHex(primary, -0.08),
        shadeHex(primary, -0.26),
        stroke,
        lw,
      );
      break;
    }
  }

  ctx.restore();
}

function drawStarGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawSparkleGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawAidBadge(
  ctx: CanvasRenderingContext2D,
  screenPos: IsoPoint,
  aidType: 'motivated' | 'polished',
  highContrast: boolean,
  reducedMotion: boolean,
  timeMs: number,
  phase: number,
  hasPointer: boolean,
): void {
  const bobOffset = reducedMotion ? 0 : Math.sin(timeMs * 0.0038 + phase) * 3;
  const x = Math.round(screenPos.x);
  const y = Math.round(screenPos.y + bobOffset);

  const label = aidType === 'motivated' ? '★ 2x' : '✦ 2x';
  const bg =
    aidType === 'motivated'
      ? highContrast
        ? '#000000'
        : '#9A4A00'
      : highContrast
        ? '#000000'
        : '#0F6B64';
  const fg =
    aidType === 'motivated'
      ? highContrast
        ? '#FFE600'
        : '#FFF9E6'
      : highContrast
        ? '#00F0FF'
        : '#ECFEFF';
  const border =
    aidType === 'motivated'
      ? highContrast
        ? '#FFE600'
        : '#FCD34D'
      : highContrast
        ? '#00F0FF'
        : '#5EEAD4';
  const glyphColor =
    aidType === 'motivated'
      ? highContrast
        ? '#FFE600'
        : '#FDE047'
      : highContrast
        ? '#00F0FF'
        : '#67E8F9';

  ctx.save();
  const fontSize = highContrast ? 13 : 11;
  ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const iconSpace = 14;
  const padX = highContrast ? 9 : 7;
  const pillW = Math.ceil(textWidth + iconSpace + padX * 2);
  const pillH = highContrast ? 25 : 21;
  const left = x - pillW / 2;
  const top = y - pillH;
  const radius = pillH / 2;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.roundRect(left + 1, top + 2, pillW, pillH, radius);
  ctx.fill();

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = highContrast ? 2.4 : 1.6;
  ctx.beginPath();
  ctx.roundRect(left, top, pillW, pillH, radius);
  ctx.fill();
  ctx.stroke();

  if (hasPointer) {
    ctx.beginPath();
    ctx.moveTo(x - 4.5, top + pillH - 1);
    ctx.lineTo(x + 4.5, top + pillH - 1);
    ctx.lineTo(x, top + pillH + 5);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.stroke();
  }

  const ix = left + padX + 5;
  const iy = top + pillH / 2;
  ctx.fillStyle = glyphColor;
  if (aidType === 'motivated') {
    drawStarGlyph(ctx, ix, iy, 5.2, 2.3);
  } else {
    drawSparkleGlyph(ctx, ix, iy, 5.4, 1.9);
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + padX + iconSpace, top + pillH / 2 + 0.5);
  ctx.restore();
}

function drawStatusBadge(
  ctx: CanvasRenderingContext2D,
  screenPos: IsoPoint,
  building: RenderableBuilding,
  highContrast: boolean,
  reducedMotion: boolean,
  timeMs: number,
  phase: number,
): boolean {
  const summary = building.summary;
  if (!summary) return false;

  const isDisconnected = !summary.connected && building.def.requiresRoad;
  const status = summary.status;

  // Decide which badge(s) to show: non-color-only text + vector glyph!
  let label = '';
  let iconType: 'ready' | 'idle' | 'constructing' | 'disconnected' | null = null;
  let bg = '#1D2228';
  let fg = '#FFFFFF';
  let border = '#FFFFFF';

  if (isDisconnected) {
    iconType = 'disconnected';
    label = '! NO ROAD';
    bg = highContrast ? '#FF0055' : '#A61C1C';
    fg = '#FFFFFF';
    border = highContrast ? '#FFE600' : '#FFD4D4';
  } else if (status === 'ready') {
    iconType = 'ready';
    label = '! READY';
    bg = highContrast ? '#FFE600' : '#E7A920';
    fg = '#14110A';
    border = highContrast ? '#000000' : '#4D3200';
  } else if (status === 'idle' && (building.def.productionOptions?.length ?? 0) > 0) {
    iconType = 'idle';
    label = 'ZZZ';
    bg = highContrast ? '#00F0FF' : '#2C4259';
    fg = highContrast ? '#000000' : '#F4F7FA';
    border = highContrast ? '#000000' : '#B9D2EB';
  } else if (status === 'constructing') {
    iconType = 'constructing';
    label = summary.readyInSec ? `BUILD ${formatDurationShort(summary.readyInSec)}` : 'BUILD';
    bg = highContrast ? '#FFFFFF' : '#7C4A15';
    fg = highContrast ? '#000000' : '#FFF7E8';
    border = highContrast ? '#000000' : '#F3C98B';
  }

  if (!iconType) return false;

  const bobOffset =
    reducedMotion || iconType === 'constructing'
      ? 0
      : Math.sin(timeMs * 0.0038 + phase) * 3.5;

  const x = Math.round(screenPos.x);
  const y = Math.round(screenPos.y + bobOffset);

  ctx.save();
  const fontSize = highContrast ? 13 : 11;
  ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const iconSpace = 16;
  const padX = highContrast ? 10 : 8;
  const pillW = Math.ceil(textWidth + iconSpace + padX * 2);
  const pillH = highContrast ? 26 : 22;
  const left = x - pillW / 2;
  const top = y - pillH;
  const radius = pillH / 2;

  // Drop shadow for crisp separation over buildings
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.roundRect(left + 1, top + 2, pillW, pillH, radius);
  ctx.fill();

  // Pill body
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = highContrast ? 2.5 : 1.6;
  ctx.beginPath();
  ctx.roundRect(left, top, pillW, pillH, radius);
  ctx.fill();
  ctx.stroke();

  // Pointer triangle below pill
  ctx.beginPath();
  ctx.moveTo(x - 5, top + pillH - 1);
  ctx.lineTo(x + 5, top + pillH - 1);
  ctx.lineTo(x, top + pillH + 5);
  ctx.closePath();
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.stroke();

  // Draw vector icon on the left side of the pill (never relies on emoji fonts or color alone)
  const ix = left + padX + 5;
  const iy = top + pillH / 2;

  ctx.strokeStyle = fg;
  ctx.fillStyle = fg;
  ctx.lineWidth = 1.6;

  if (iconType === 'ready') {
    // Coin / medallion circle
    ctx.beginPath();
    ctx.arc(ix, iy, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ix, iy, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (iconType === 'idle') {
    // Pause bars
    ctx.fillRect(ix - 4, iy - 4, 2.5, 8);
    ctx.fillRect(ix + 1.5, iy - 4, 2.5, 8);
  } else if (iconType === 'constructing') {
    // Small hammer silhouette
    ctx.beginPath();
    ctx.moveTo(ix - 4, iy + 4);
    ctx.lineTo(ix + 2, iy - 2);
    ctx.stroke();
    ctx.fillRect(ix - 1, iy - 5, 6, 3.5);
  } else if (iconType === 'disconnected') {
    // Warning triangle
    ctx.beginPath();
    ctx.moveTo(ix, iy - 5);
    ctx.lineTo(ix + 5, iy + 4);
    ctx.lineTo(ix - 5, iy + 4);
    ctx.closePath();
    ctx.stroke();
  }

  // Crisp pill text
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + padX + iconSpace, top + pillH / 2 + 0.5);
  ctx.restore();
  return true;
}

function drawEntranceMarker(
  ctx: CanvasRenderingContext2D,
  entrance: EntranceInfo,
  connected: boolean,
  highContrast: boolean,
  palette: CanvasPalette,
  emphasis: boolean,
  isWarningMode = false,
): void {
  const { entranceTile, roadCheckTile, facing } = entrance;
  const arrow = getEdgeArrowGeometry(
    entranceTile.col,
    entranceTile.row,
    roadCheckTile.col,
    roadCheckTile.row,
  );

  const color = connected
    ? palette.entranceConnected
    : isWarningMode
      ? palette.warnStroke
      : palette.entranceDisconnected;
  const outline = highContrast ? '#000000' : '#FFFFFF';

  ctx.save();

  // During placement preview or selection, highlight entrance square & target road square
  if (emphasis) {
    const entDiamond = getTileDiamond(entranceTile.col, entranceTile.row);
    drawPolygon(
      ctx,
      entDiamond,
      connected
        ? highContrast
          ? 'rgba(0, 240, 255, 0.25)'
          : 'rgba(21, 128, 61, 0.25)'
        : highContrast
          ? 'rgba(255, 230, 0, 0.25)'
          : 'rgba(217, 119, 6, 0.28)',
      color,
      highContrast ? 2.6 : 1.8,
    );

    const roadDiamond = getTileDiamond(roadCheckTile.col, roadCheckTile.row);
    ctx.save();
    ctx.setLineDash([4, 3]);
    drawPolygon(
      ctx,
      roadDiamond,
      connected
        ? highContrast
          ? 'rgba(0, 240, 255, 0.18)'
          : 'rgba(21, 128, 61, 0.16)'
        : highContrast
          ? 'rgba(255, 92, 168, 0.2)'
          : 'rgba(220, 38, 38, 0.14)',
      color,
      highContrast ? 2.4 : 1.6,
    );
    ctx.restore();
  }

  // Doorway threshold bar perpendicular to the arrow direction
  const perpX = -arrow.dirY;
  const perpY = arrow.dirX;
  const threshHalf = emphasis ? 7 : 5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = emphasis ? 5.5 : 4;
  ctx.beginPath();
  ctx.moveTo(arrow.edgeMid.x - perpX * threshHalf, arrow.edgeMid.y - perpY * threshHalf);
  ctx.lineTo(arrow.edgeMid.x + perpX * threshHalf, arrow.edgeMid.y + perpY * threshHalf);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = emphasis ? 3 : 2;
  ctx.stroke();

  // Directional arrow shaft + filled arrowhead pointing from entrance into roadCheckTile
  const headLen = emphasis ? 9 : 6.5;
  const headWidth = emphasis ? 6 : 4.5;
  const shaftEndX = arrow.tip.x - arrow.dirX * (headLen * 0.7);
  const shaftEndY = arrow.tip.y - arrow.dirY * (headLen * 0.7);

  ctx.strokeStyle = outline;
  ctx.lineWidth = emphasis ? 6 : 4.4;
  ctx.beginPath();
  ctx.moveTo(arrow.start.x, arrow.start.y);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = emphasis ? 3.2 : 2.3;
  ctx.beginPath();
  ctx.moveTo(arrow.start.x, arrow.start.y);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  // Arrowhead triangle
  const headBaseX = arrow.tip.x - arrow.dirX * headLen;
  const headBaseY = arrow.tip.y - arrow.dirY * headLen;
  const headPts: IsoPoint[] = [
    arrow.tip,
    { x: headBaseX + perpX * headWidth, y: headBaseY + perpY * headWidth },
    { x: headBaseX - perpX * headWidth, y: headBaseY - perpY * headWidth },
  ];
  drawPolygon(ctx, headPts, color, outline, emphasis ? 1.8 : 1.3);

  // Crisp cardinal direction badge (S / W / N / E) when emphasized (placement or selected)
  if (emphasis) {
    const bx = arrow.edgeMid.x;
    const by = arrow.edgeMid.y - 10;
    ctx.beginPath();
    ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = highContrast ? '#000000' : color;
    ctx.fill();
    ctx.lineWidth = highContrast ? 2 : 1.4;
    ctx.strokeStyle = highContrast ? color : '#FFFFFF';
    ctx.stroke();

    ctx.fillStyle = highContrast ? color : '#FFFFFF';
    ctx.font = '700 9px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(facing, bx, by + 0.5);
  }

  ctx.restore();
}

function drawHatchedDiamond(
  ctx: CanvasRenderingContext2D,
  points: readonly IsoPoint[],
  fill: string,
  hatchColor: string,
  stroke: string,
  crossHatch: boolean,
  lineWidth: number,
): void {
  drawPolygon(ctx, points, fill, stroke, lineWidth);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i]!.x, points[i]!.y);
  }
  ctx.closePath();
  ctx.clip();

  ctx.strokeStyle = hatchColor;
  ctx.lineWidth = 1.5;
  const step = 10;
  const span = maxY - minY;
  for (let x = minX - span; x <= maxX + span; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, minY);
    ctx.lineTo(x + span, maxY);
    ctx.stroke();
    if (crossHatch) {
      ctx.beginPath();
      ctx.moveTo(x + span, minY);
      ctx.lineTo(x, maxY);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ============================================================================
// Main Component
// ============================================================================

export function IsometricCityCanvas({
  state,
  observation,
  gameData,
  highContrast,
  reducedMotion,
  busy,
  placingBuildingDefId,
  onSelectPlacingBuilding,
  onExecuteCommand,
  onFetchPlacementCandidates,
  onAnnounce,
  readOnly = false,
  visitingLabel,
}: IsometricCityCanvasProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buildButtonRef = useRef<HTMLButtonElement | null>(null);
  const magnifierHoldTimerRef = useRef<number | null>(null);
  const longPressHandledRef = useRef(false);

  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 800,
    height: 540,
  });
  const [camera, setCamera] = useState<IsoCamera>({
    offsetX: 400,
    offsetY: 120,
    zoom: 1,
  });
  const hasInitialFitRef = useRef(false);
  const prevViewportRef = useRef<{ width: number; height: number } | null>(null);
  const lastCityOwnerIdRef = useRef<string>(state.id);

  const [hoveredTile, setHoveredTile] = useState<GridPoint | null>(null);
  const [hoveredBuildingId, setHoveredBuildingId] = useState<string | null>(null);
  const [hoveredExpansionPlot, setHoveredExpansionPlot] = useState<PlotCoord | null>(null);
  const [pointerScreenPos, setPointerScreenPos] = useState<IsoPoint | null>(null);
  const [magnifierLevel, setMagnifierLevel] = useState<MagnifierLevel>(0);
  const [magnifierHolding, setMagnifierHolding] = useState(false);
  const [cursorTile, setCursorTile] = useState<GridPoint>({ col: 4, row: 4 });
  const [canvasFocused, setCanvasFocused] = useState(false);

  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [confirmSellId, setConfirmSellId] = useState<string | null>(null);
  const [buildDrawerOpen, setBuildDrawerOpen] = useState(false);
  const [placingRotation, setPlacingRotation] = useState<BuildingRotation>(0);
  const [smartCandidates, setSmartCandidates] = useState<PlacementCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  // Drag-pan refs
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  // Lookup maps from gameData & observation
  const buildingDefMap = useMemo(() => {
    const map = new Map<string, BuildingDef>();
    for (const def of gameData.buildings) {
      map.set(def.id, def);
    }
    return map;
  }, [gameData.buildings]);

  const eraNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const era of gameData.eras) {
      map.set(era.id, era.name);
    }
    return map;
  }, [gameData.eras]);

  const summaryMap = useMemo(() => {
    const map = new Map<string, AidAwareBuildingSummary>();
    for (const b of observation.buildings) {
      map.set(b.instanceId, b as AidAwareBuildingSummary);
    }
    return map;
  }, [observation.buildings]);

  const unlockedPlotSet = useMemo(
    () => new Set(state.city.unlockedPlots),
    [state.city.unlockedPlots],
  );

  const availableExpansionPlots = useMemo(
    () => (!readOnly && state.city.availableExpansions > 0 ? getAvailableExpansionPlots(state.city) : []),
    [readOnly, state.city],
  );

  const availableExpansionKeySet = useMemo(
    () => new Set(availableExpansionPlots.map((p) => encodePlot(p.px, p.py))),
    [availableExpansionPlots],
  );

  // Build occupancy map & road tile set for fast O(1) placement & road connection rendering
  const { occupancyMap, roadAndHallTiles, connectedRoadTiles } = useMemo(() => {
    const occ = new Map<string, PlacedBuilding>();
    const roadHall = new Set<string>();
    const connRoads = new Set<string>();

    for (const placed of state.city.buildings) {
      const def = buildingDefMap.get(placed.defId);
      if (!def) continue;
      const summary = summaryMap.get(placed.instanceId);
      const rot: BuildingRotation = placed.rotation ?? 0;
      const fp = getRotatedFootprint(def.footprint, rot);
      for (const tile of getFootprintTiles(placed.col, placed.row, fp.width, fp.height)) {
        const key = encodeTile(tile.col, tile.row);
        occ.set(key, placed);
        if (def.category === 'road' || def.category === 'town_hall') {
          roadHall.add(key);
        }
        if (def.category === 'road' && summary?.connected) {
          connRoads.add(key);
        }
      }
    }
    return { occupancyMap: occ, roadAndHallTiles: roadHall, connectedRoadTiles: connRoads };
  }, [state.city.buildings, buildingDefMap, summaryMap]);

  // Painter-sorted renderable buildings
  const sortedBuildings = useMemo<RenderableBuilding[]>(() => {
    const nowMs = observation.timestampMs;
    const list: RenderableBuilding[] = [];
    for (const rawPlaced of state.city.buildings) {
      const placed = rawPlaced as AidAwarePlacedBuilding;
      const def = buildingDefMap.get(placed.defId);
      if (!def) continue;
      const summary = summaryMap.get(placed.instanceId);
      const isGround = def.category === 'road';
      const rotation: BuildingRotation = placed.rotation ?? 0;
      const fp = getRotatedFootprint(def.footprint, rotation);
      const entranceInfo = def.requiresRoad
        ? getEntranceInfo(placed.col, placed.row, def, rotation)
        : null;
      const isMotivated = Boolean(summary?.motivated || placed.motivatedBy);
      const motivatedBy = placed.motivatedBy ?? null;
      const polishedUntilMs = summary?.polishedUntilMs ?? placed.polishedUntilMs ?? null;
      const isPolished = polishedUntilMs !== null && polishedUntilMs > nowMs;
      const polishedRemainingSec = isPolished
        ? Math.max(1, Math.ceil((polishedUntilMs - nowMs) / 1000))
        : 0;
      list.push({
        id: placed.instanceId,
        instanceId: placed.instanceId,
        placed,
        def,
        summary,
        col: placed.col,
        row: placed.row,
        width: fp.width,
        height: fp.height,
        isGround,
        elevationPx: isGround ? 0 : Math.max(14, def.visualHint.heightTiles * DEFAULT_ELEVATION_UNIT),
        rotation,
        entranceInfo,
        isMotivated,
        motivatedBy,
        isPolished,
        polishedRemainingSec,
      });
    }
    return sortByPaintersOrder(list);
  }, [state.city.buildings, buildingDefMap, summaryMap, observation.timestampMs]);

  const placingDef = useMemo(
    () => (!readOnly && placingBuildingDefId ? buildingDefMap.get(placingBuildingDefId) ?? null : null),
    [readOnly, placingBuildingDefId, buildingDefMap],
  );

  // Close build drawer when entering read-only mode
  useEffect(() => {
    if (readOnly) {
      setBuildDrawerOpen(false);
      setConfirmSellId(null);
    }
  }, [readOnly]);

  // Clear selection & recenter cleanly when switching between own city and a visited neighbor
  useEffect(() => {
    if (lastCityOwnerIdRef.current !== state.id) {
      lastCityOwnerIdRef.current = state.id;
      setSelectedBuildingId(null);
      setConfirmSellId(null);
      setBuildDrawerOpen(false);
      setCursorTile({ col: 4, row: 4 });
      const bounds = computeCityIsoBounds(
        state.city.unlockedPlots,
        state.city.plotSize,
        availableExpansionPlots,
        DEFAULT_TILE_WIDTH,
        DEFAULT_TILE_HEIGHT,
        76,
        24,
      );
      setCamera(computeFitCamera(bounds, viewport.width, viewport.height, 44, MIN_ZOOM, MAX_ZOOM, 12));
    }
  }, [
    state.id,
    state.city.unlockedPlots,
    state.city.plotSize,
    availableExpansionPlots,
    viewport.width,
    viewport.height,
  ]);

  // Clear selection if building was sold
  useEffect(() => {
    if (selectedBuildingId && !state.city.buildings.some((b) => b.instanceId === selectedBuildingId)) {
      setSelectedBuildingId(null);
      setConfirmSellId(null);
    }
  }, [selectedBuildingId, state.city.buildings]);

  // Unlocked buildable definitions for quick Build Drawer
  const unlockedBuildables = useMemo(() => {
    const unlockedTechs = new Set(state.research.unlockedTechs);
    return gameData.buildings.filter(
      (b) =>
        b.category !== 'town_hall' &&
        (!b.unlockedByTech || unlockedTechs.has(b.unlockedByTech)),
    );
  }, [gameData.buildings, state.research.unlockedTechs]);

  // Evaluate placement validity at a target tile & rotation (enforcing entrance-to-road connectivity)
  const evaluatePlacement = useCallback(
    (def: BuildingDef, col: number, row: number, rotation: BuildingRotation = 0): PlacementCheck => {
      const fp = getRotatedFootprint(def.footprint, rotation);
      const entrance = def.requiresRoad ? getEntranceInfo(col, row, def, rotation) : null;
      const tiles = getFootprintTiles(col, row, fp.width, fp.height);
      for (const t of tiles) {
        if (!isTileUnlocked(state.city, t.col, t.row)) {
          return {
            ok: false,
            reason: `Tile (${t.col}, ${t.row}) is outside unlocked land.`,
            connectedToRoad: false,
            entrance,
          };
        }
        const existing = occupancyMap.get(encodeTile(t.col, t.row));
        if (existing) {
          const existingDef = buildingDefMap.get(existing.defId);
          return {
            ok: false,
            reason: `Blocked by ${existingDef?.name ?? existing.defId} at (${t.col}, ${t.row}).`,
            connectedToRoad: false,
            entrance,
          };
        }
      }

      if (!canAfford(state.inventory, def.buildCost)) {
        return {
          ok: false,
          reason: `Insufficient resources (needs ${formatResourceBundle(def.buildCost)}).`,
          connectedToRoad: false,
          entrance,
        };
      }
      if (def.populationRequired > 0 && def.populationRequired > observation.population.available) {
        return {
          ok: false,
          reason: `Needs ${def.populationRequired} free population (${Math.max(0, observation.population.available)} free).`,
          connectedToRoad: false,
          entrance,
        };
      }

      if (def.category === 'road') {
        const adj = getFootprintAdjacentTiles(col, row, fp.width, fp.height);
        const touchesRoadOrHall = adj.some((t) => roadAndHallTiles.has(encodeTile(t.col, t.row)));
        return {
          ok: true,
          reason: touchesRoadOrHall
            ? 'Valid placement · Extends road network'
            : 'Valid placement · Connect to Town Hall road to activate',
          connectedToRoad: touchesRoadOrHall,
          entrance: null,
        };
      }

      if (def.requiresRoad && entrance) {
        const entranceConnected = connectedRoadTiles.has(
          encodeTile(entrance.roadCheckTile.col, entrance.roadCheckTile.row),
        );
        const facingName = formatFacingDirection(entrance.facing);
        return {
          ok: true,
          reason: entranceConnected
            ? `Entrance connected (${facingName})`
            : `Rotate (R) so entrance faces a road (currently ${facingName})`,
          connectedToRoad: entranceConnected,
          entrance,
        };
      }

      return {
        ok: true,
        reason: 'Valid placement · No road required',
        connectedToRoad: true,
        entrance: null,
      };
    },
    [
      state.city,
      state.inventory,
      observation.population.available,
      occupancyMap,
      buildingDefMap,
      connectedRoadTiles,
      roadAndHallTiles,
    ],
  );

  // Fit/Center camera helper (reserves bottom clearance above the status strip)
  const centerCity = useCallback(
    (vpWidth = viewport.width, vpHeight = viewport.height) => {
      const bounds = computeCityIsoBounds(
        state.city.unlockedPlots,
        state.city.plotSize,
        availableExpansionPlots,
        DEFAULT_TILE_WIDTH,
        DEFAULT_TILE_HEIGHT,
        76,
        24,
      );
      const fit = computeFitCamera(bounds, vpWidth, vpHeight, 44, MIN_ZOOM, MAX_ZOOM, 12);
      setCamera(fit);
    },
    [state.city.unlockedPlots, state.city.plotSize, availableExpansionPlots, viewport.width, viewport.height],
  );

  // Measure container via ResizeObserver (StrictMode-safe: never mutate refs or call setCamera inside setViewport updater)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = (w: number, h: number) => {
      if (w < 40 || h < 40) return;
      const prev = prevViewportRef.current;
      if (prev && Math.abs(prev.width - w) < 1 && Math.abs(prev.height - h) < 1) {
        return;
      }
      prevViewportRef.current = { width: w, height: h };
      setViewport({ width: w, height: h });

      if (!hasInitialFitRef.current) {
        hasInitialFitRef.current = true;
        const bounds = computeCityIsoBounds(
          state.city.unlockedPlots,
          state.city.plotSize,
          availableExpansionPlots,
          DEFAULT_TILE_WIDTH,
          DEFAULT_TILE_HEIGHT,
          76,
          24,
        );
        setCamera(computeFitCamera(bounds, w, h, 44, MIN_ZOOM, MAX_ZOOM, 12));
      } else if (prev) {
        const dx = (w - prev.width) / 2;
        const dy = (h - prev.height) / 2;
        setCamera((cam) => ({
          ...cam,
          offsetX: cam.offsetX + dx,
          offsetY: cam.offsetY + dy,
        }));
      }
    };

    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        updateSize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [state.city.unlockedPlots, state.city.plotSize, availableExpansionPlots]);

  // Zoom around a given viewport pixel (defaults to viewport center)
  const applyZoom = useCallback(
    (factor: number, anchorX?: number, anchorY?: number) => {
      const ax = anchorX ?? viewport.width / 2;
      const ay = anchorY ?? viewport.height / 2;
      setCamera((prev) => {
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor));
        if (Math.abs(nextZoom - prev.zoom) < 0.0001) return prev;
        const worldX = (ax - prev.offsetX) / prev.zoom;
        const worldY = (ay - prev.offsetY) / prev.zoom;
        return {
          zoom: nextZoom,
          offsetX: ax - worldX * nextZoom,
          offsetY: ay - worldY * nextZoom,
        };
      });
    },
    [viewport.width, viewport.height],
  );

  const cycleMagnifier = useCallback(() => {
    const idx = MAGNIFIER_LEVELS.indexOf(magnifierLevel);
    const next = MAGNIFIER_LEVELS[(idx + 1) % MAGNIFIER_LEVELS.length] ?? 0;
    setMagnifierLevel(next);
    onAnnounce(next === 0 ? 'Magnifier off.' : `Magnifier ${next}x enabled.`);
  }, [magnifierLevel, onAnnounce]);

  const cancelMagnifierHold = useCallback(() => {
    if (magnifierHoldTimerRef.current !== null) {
      window.clearTimeout(magnifierHoldTimerRef.current);
      magnifierHoldTimerRef.current = null;
    }
    setMagnifierHolding(false);
  }, []);

  useEffect(() => {
    return () => {
      if (magnifierHoldTimerRef.current !== null) {
        window.clearTimeout(magnifierHoldTimerRef.current);
      }
    };
  }, []);

  const handleMagnifierPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      longPressHandledRef.current = false;
      if (magnifierLevel === 0) return;
      cancelMagnifierHold();
      setMagnifierHolding(true);
      magnifierHoldTimerRef.current = window.setTimeout(() => {
        magnifierHoldTimerRef.current = null;
        longPressHandledRef.current = true;
        setMagnifierHolding(false);
        setMagnifierLevel(0);
        onAnnounce('Magnifier disabled.');
      }, MAGNIFIER_LONG_PRESS_MS);
    },
    [magnifierLevel, cancelMagnifierHold, onAnnounce],
  );

  const handleMagnifierClick = useCallback(() => {
    if (longPressHandledRef.current) {
      longPressHandledRef.current = false;
      return;
    }
    cycleMagnifier();
  }, [cycleMagnifier]);

  // Global Escape handler so closing the sprouted Build Menu or placement works regardless of focused element
  useEffect(() => {
    if (!buildDrawerOpen && !placingDef) return;
    const onEscapeKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (buildDrawerOpen) {
        e.preventDefault();
        setBuildDrawerOpen(false);
        onAnnounce('Closed Build Menu.');
        buildButtonRef.current?.focus();
      } else if (placingDef) {
        e.preventDefault();
        onSelectPlacingBuilding(null);
        onAnnounce('Cancelled building placement.');
      }
    };
    window.addEventListener('keydown', onEscapeKeyDown);
    return () => window.removeEventListener('keydown', onEscapeKeyDown);
  }, [buildDrawerOpen, placingDef, onSelectPlacingBuilding, onAnnounce]);

  // Global 'L' hotkey for optical magnifier loupe (ignored when typing in inputs)
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'l' && e.key !== 'L') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      cycleMagnifier();
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [cycleMagnifier]);

  const rotatePlacement = useCallback(() => {
    if (readOnly || !placingDef) return;
    const next = (((placingRotation + 90) % 360) as BuildingRotation);
    setPlacingRotation(next);
    const info = getEntranceInfo(0, 0, placingDef, next);
    const facingName = formatFacingDirection(info.facing);
    onAnnounce(`Rotated ${placingDef.name} to ${next}° (${facingName}).`);
  }, [readOnly, placingDef, placingRotation, onAnnounce]);

  // Global 'R' hotkey while in placement mode (ignored when typing in inputs)
  useEffect(() => {
    if (readOnly || !placingDef) return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'r' && e.key !== 'R') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      rotatePlacement();
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [readOnly, placingDef, rotatePlacement]);

  // Fetch recommended spots when entering placement mode
  useEffect(() => {
    let cancelled = false;
    setPlacingRotation(0);
    if (readOnly || !placingBuildingDefId) {
      setSmartCandidates([]);
      return;
    }
    setLoadingCandidates(true);
    onFetchPlacementCandidates(placingBuildingDefId)
      .then((candidates) => {
        if (!cancelled) {
          setSmartCandidates(candidates);
          if (candidates[0]) {
            setCursorTile({ col: candidates[0].col, row: candidates[0].row });
            setPlacingRotation(candidates[0].rotation ?? 0);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setSmartCandidates([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCandidates(false);
      });
    return () => {
      cancelled = true;
    };
  }, [readOnly, placingBuildingDefId, onFetchPlacementCandidates]);

  // Command execution helper with clean announcements
  const runCommand = useCallback(
    async (command: GameCommand, successMessage: string) => {
      if (busy || readOnly) return;
      await onExecuteCommand(command);
      onAnnounce(successMessage);
    },
    [busy, readOnly, onExecuteCommand, onAnnounce],
  );

  const attemptPlaceAt = useCallback(
    async (col: number, row: number, rotationOverride?: BuildingRotation) => {
      if (readOnly || !placingDef || busy) return;
      const rot = rotationOverride ?? placingRotation;
      const check = evaluatePlacement(placingDef, col, row, rot);
      if (!check.ok) {
        onAnnounce(`Cannot place ${placingDef.name} at (${col}, ${row}): ${check.reason}`);
        return;
      }
      const facingNote = check.entrance
        ? ` facing ${formatFacingDirection(check.entrance.facing)} (${rot}°)`
        : '';
      await runCommand(
        { type: 'place_building', defId: placingDef.id, col, row, rotation: rot },
        `Placed ${placingDef.name} at column ${col}, row ${row}${facingNote}.`,
      );
      // Keep roads selected for rapid road-laying; exit placement for other buildings
      if (placingDef.category !== 'road') {
        onSelectPlacingBuilding(null);
      }
    },
    [
      readOnly,
      placingDef,
      busy,
      placingRotation,
      evaluatePlacement,
      onAnnounce,
      runCommand,
      onSelectPlacingBuilding,
    ],
  );

  const interactWithBuilding = useCallback(
    async (building: RenderableBuilding) => {
      setConfirmSellId(null);
      setSelectedBuildingId(building.instanceId);
      const summary = building.summary;
      const aidParts: string[] = [];
      if (building.isMotivated) {
        aidParts.push(
          building.motivatedBy ? `motivated 2x by ${building.motivatedBy}` : 'motivated 2x',
        );
      }
      if (building.isPolished) {
        aidParts.push(`polished 2x (${formatDurationShort(building.polishedRemainingSec)} left)`);
      }
      const aidNote = aidParts.length > 0 ? `, ${aidParts.join(', ')}` : '';

      if (readOnly) {
        const statusText = summary ? summary.status : 'placed';
        const connText = summary?.connected ? 'road-connected' : 'disconnected from road';
        onAnnounce(
          `Inspecting ${building.def.name} at (${building.col}, ${building.row}), ${statusText}, ${connText}${aidNote}.`,
        );
        return;
      }

      if (summary?.status === 'ready') {
        await runCommand(
          { type: 'collect_building', instanceId: building.instanceId },
          `Collected resources from ${building.def.name} at (${building.col}, ${building.row}).`,
        );
        return;
      }

      if (summary?.status === 'idle' && (building.def.productionOptions?.length ?? 0) > 0) {
        onAnnounce(
          `Selected idle ${building.def.name} at (${building.col}, ${building.row})${aidNote}. Choose a production option in the Building Inspector.`,
        );
        return;
      }

      const statusText = summary ? summary.status : 'placed';
      const connText = summary?.connected ? 'road-connected' : 'disconnected from road';
      onAnnounce(
        `Selected ${building.def.name} at (${building.col}, ${building.row}), ${statusText}, ${connText}${aidNote}.`,
      );
    },
    [readOnly, runCommand, onAnnounce],
  );

  const describeTileForAnnouncement = useCallback(
    (col: number, row: number): string => {
      const existing = occupancyMap.get(encodeTile(col, row));
      if (existing) {
        const renderable = sortedBuildings.find((b) => b.instanceId === existing.instanceId);
        const def = buildingDefMap.get(existing.defId);
        const summary = summaryMap.get(existing.instanceId);
        const name = def?.name ?? existing.defId;
        const status = summary?.status ?? 'active';
        const conn = summary?.connected ? 'road-connected' : 'disconnected';
        const aidBits: string[] = [];
        if (renderable?.isMotivated) aidBits.push('Motivated 2x');
        if (renderable?.isPolished) aidBits.push('Polished 2x');
        const aidSuffix = aidBits.length > 0 ? `, ${aidBits.join(', ')}` : '';
        const actionHint = readOnly ? 'Press Enter to inspect.' : 'Press Enter to interact.';
        return `Column ${col}, Row ${row}: ${name}, ${status}, ${conn}${aidSuffix}. ${actionHint}`;
      }
      if (isTileUnlocked(state.city, col, row)) {
        if (placingDef) {
          const check = evaluatePlacement(placingDef, col, row, placingRotation);
          return `Column ${col}, Row ${row}: Empty tile. ${placingDef.name}: ${check.reason}`;
        }
        return readOnly
          ? `Column ${col}, Row ${row}: Empty tile.`
          : `Column ${col}, Row ${row}: Empty buildable tile.`;
      }
      const px = Math.floor(col / state.city.plotSize);
      const py = Math.floor(row / state.city.plotSize);
      if (!readOnly && availableExpansionKeySet.has(encodePlot(px, py))) {
        return `Column ${col}, Row ${row}: Available expansion plot (${px}, ${py}). Press Enter to expand city here.`;
      }
      return `Column ${col}, Row ${row}: Locked terrain.`;
    },
    [
      occupancyMap,
      sortedBuildings,
      buildingDefMap,
      summaryMap,
      state.city,
      placingDef,
      placingRotation,
      evaluatePlacement,
      availableExpansionKeySet,
      readOnly,
    ],
  );

  // Keyboard navigation on focused canvas
  const handleCanvasKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      const { width: gridW, height: gridH } = getGridDimensions(state.city);

      if (e.key === 'Escape') {
        if (placingBuildingDefId) {
          e.preventDefault();
          onSelectPlacingBuilding(null);
          onAnnounce('Cancelled building placement.');
        } else if (selectedBuildingId) {
          e.preventDefault();
          setSelectedBuildingId(null);
          setConfirmSellId(null);
          onAnnounce('Closed Building Inspector.');
        } else if (buildDrawerOpen) {
          e.preventDefault();
          setBuildDrawerOpen(false);
        }
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        applyZoom(ZOOM_STEP);
        onAnnounce(`Zoomed in to ${Math.round(Math.min(MAX_ZOOM, camera.zoom * ZOOM_STEP) * 100)}%.`);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        applyZoom(1 / ZOOM_STEP);
        onAnnounce(`Zoomed out to ${Math.round(Math.max(MIN_ZOOM, camera.zoom / ZOOM_STEP) * 100)}%.`);
        return;
      }
      if (e.key === '0' || e.key === 'Home') {
        e.preventDefault();
        centerCity();
        onAnnounce('Centered city view.');
        return;
      }

      let dCol = 0;
      let dRow = 0;
      if (e.key === 'ArrowRight') dCol = 1;
      else if (e.key === 'ArrowLeft') dCol = -1;
      else if (e.key === 'ArrowDown') dRow = 1;
      else if (e.key === 'ArrowUp') dRow = -1;

      if (dCol !== 0 || dRow !== 0) {
        e.preventDefault();
        const nextCol = Math.max(0, Math.min(gridW - 1, cursorTile.col + dCol));
        const nextRow = Math.max(0, Math.min(gridH - 1, cursorTile.row + dRow));
        const px = Math.floor(nextCol / state.city.plotSize);
        const py = Math.floor(nextRow / state.city.plotSize);
        const canVisit =
          isTileUnlocked(state.city, nextCol, nextRow) ||
          availableExpansionKeySet.has(encodePlot(px, py));
        if (canVisit) {
          setCursorTile({ col: nextCol, row: nextRow });
          onAnnounce(describeTileForAnnouncement(nextCol, nextRow));
        } else {
          onAnnounce(`Edge of unlocked city reached at column ${cursorTile.col}, row ${cursorTile.row}.`);
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (placingDef) {
          void attemptPlaceAt(cursorTile.col, cursorTile.row);
          return;
        }
        const px = Math.floor(cursorTile.col / state.city.plotSize);
        const py = Math.floor(cursorTile.row / state.city.plotSize);
        if (
          !isTileUnlocked(state.city, cursorTile.col, cursorTile.row) &&
          availableExpansionKeySet.has(encodePlot(px, py))
        ) {
          void runCommand(
            { type: 'place_expansion', px, py },
            `Expanded city to plot (${px}, ${py}).`,
          );
          return;
        }
        const occ = occupancyMap.get(encodeTile(cursorTile.col, cursorTile.row));
        if (occ) {
          const target = sortedBuildings.find((b) => b.instanceId === occ.instanceId);
          if (target) {
            void interactWithBuilding(target);
          }
        } else {
          onAnnounce(describeTileForAnnouncement(cursorTile.col, cursorTile.row));
        }
      }
    },
    [
      state.city,
      placingBuildingDefId,
      onSelectPlacingBuilding,
      onAnnounce,
      selectedBuildingId,
      buildDrawerOpen,
      applyZoom,
      camera.zoom,
      centerCity,
      cursorTile,
      availableExpansionKeySet,
      describeTileForAnnouncement,
      placingDef,
      attemptPlaceAt,
      runCommand,
      occupancyMap,
      sortedBuildings,
      interactWithBuilding,
    ],
  );

  // Pointer handlers (pan, hover, click)
  const getLocalPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: camera.offsetX,
      origOffsetY: camera.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getLocalPointerPos(e);
    setPointerScreenPos(pos);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setCamera((prev) => ({
          ...prev,
          offsetX: dragRef.current.origOffsetX + dx,
          offsetY: dragRef.current.origOffsetY + dy,
        }));
        return;
      }
    }

    const tile = screenToTile(pos.x, pos.y, camera);
    setHoveredTile(tile);

    // Check expansion plot hover
    if (availableExpansionPlots.length > 0 && !placingDef) {
      const px = Math.floor(tile.col / state.city.plotSize);
      const py = Math.floor(tile.row / state.city.plotSize);
      if (
        tile.col >= 0 &&
        tile.row >= 0 &&
        availableExpansionKeySet.has(encodePlot(px, py))
      ) {
        setHoveredExpansionPlot({ px, py });
      } else {
        setHoveredExpansionPlot(null);
      }
    } else {
      setHoveredExpansionPlot(null);
    }

    if (placingDef) {
      setHoveredBuildingId(null);
      return;
    }

    const worldPos = screenToWorld(pos, camera);
    const hit = hitTestBuildings(worldPos, sortedBuildings);
    setHoveredBuildingId(hit ? hit.instanceId : null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const wasDrag = dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.moved = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (wasDrag) return;

    const pos = getLocalPointerPos(e);
    const tile = screenToTile(pos.x, pos.y, camera);

    if (placingDef) {
      setCursorTile(tile);
      void attemptPlaceAt(tile.col, tile.row);
      return;
    }

    // Check 2.5D building hit first (front-to-back)
    const worldPos = screenToWorld(pos, camera);
    const hit = hitTestBuildings(worldPos, sortedBuildings);
    if (hit) {
      setCursorTile({ col: hit.col, row: hit.row });
      void interactWithBuilding(hit);
      return;
    }

    // Check expansion plot click
    if (availableExpansionPlots.length > 0 && tile.col >= 0 && tile.row >= 0) {
      const px = Math.floor(tile.col / state.city.plotSize);
      const py = Math.floor(tile.row / state.city.plotSize);
      if (availableExpansionKeySet.has(encodePlot(px, py))) {
        void runCommand(
          { type: 'place_expansion', px, py },
          `Expanded city into plot (${px}, ${py}).`,
        );
        return;
      }
    }

    // Empty unlocked tile click updates cursor & clears building inspector
    if (isTileUnlocked(state.city, tile.col, tile.row)) {
      setCursorTile(tile);
      setSelectedBuildingId(null);
      setConfirmSellId(null);
    }
  };

  const handlePointerLeave = () => {
    setPointerScreenPos(null);
    setHoveredTile(null);
    setHoveredBuildingId(null);
    setHoveredExpansionPlot(null);
  };

  // Attach non-passive wheel listener so mouse-wheel zoom never scrolls the page or warns
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      applyZoom(factor, x, y);
    };
    canvas.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onNativeWheel);
  }, [applyZoom]);

  // ============================================================================
  // HiDPI Canvas 2D Render Loop
  // ============================================================================

  const hasLiveAnimations = useMemo(() => {
    if (reducedMotion) return false;
    return sortedBuildings.some((b) => {
      if (b.isMotivated || b.isPolished) return true;
      const s = b.summary;
      if (!s) return false;
      return (
        s.status === 'ready' ||
        s.status === 'idle' ||
        s.status === 'producing' ||
        !s.connected ||
        b.def.id === 'tatara_furnace'
      );
    });
  }, [reducedMotion, sortedBuildings]);

  const drawScene = useCallback(
    (timeMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const cssW = Math.max(1, Math.round(viewport.width));
      const cssH = Math.max(1, Math.round(viewport.height));
      const pixelW = Math.round(cssW * dpr);
      const pixelH = Math.round(cssH * dpr);

      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }

      const palette = highContrast ? HIGH_CONTRAST_PALETTE : STANDARD_PALETTE;
      const plotSize = state.city.plotSize;
      const unlockedCoords = state.city.unlockedPlots
        .map((key) => {
          const [pxStr, pyStr] = key.split(',');
          return { px: Number(pxStr), py: Number(pyStr) };
        })
        .sort((a, b) => a.px + a.py - (b.px + b.py) || a.py - b.py || a.px - b.px);

      const renderWorldAndOverlays = (activeCam: IsoCamera, isLoupePass: boolean) => {
        // 1. Background gradient
        const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
        bgGrad.addColorStop(0, palette.bgTop);
        bgGrad.addColorStop(1, palette.bgBottom);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, cssW, cssH);

        // Enter isometric camera world transform
        ctx.save();
        ctx.translate(activeCam.offsetX, activeCam.offsetY);
        ctx.scale(activeCam.zoom, activeCam.zoom);

        // 2. Render 3D earth diorama skirt along outer SW & SE edges of unlocked plots
        const cliffDepth = 16;
        for (const { px, py } of unlockedCoords) {
          const d = getFootprintDiamond(px * plotSize, py * plotSize, plotSize, plotSize);
          if (!unlockedPlotSet.has(encodePlot(px, py + 1))) {
            drawPolygon(
              ctx,
              [
                d.left,
                d.bottom,
                { x: d.bottom.x, y: d.bottom.y + cliffDepth },
                { x: d.left.x, y: d.left.y + cliffDepth },
              ],
              palette.cliffLeft,
              palette.cliffStroke,
              highContrast ? 1.8 : 1,
            );
          }
          if (!unlockedPlotSet.has(encodePlot(px + 1, py))) {
            drawPolygon(
              ctx,
              [
                d.bottom,
                d.right,
                { x: d.right.x, y: d.right.y + cliffDepth },
                { x: d.bottom.x, y: d.bottom.y + cliffDepth },
              ],
              palette.cliffRight,
              palette.cliffStroke,
              highContrast ? 1.8 : 1,
            );
          }
        }

        // 3. Render unlocked terrain tiles & 4x4 plot borders
        for (const { px, py } of unlockedCoords) {
          const baseCol = px * plotSize;
          const baseRow = py * plotSize;
          for (let dr = 0; dr < plotSize; dr++) {
            for (let dc = 0; dc < plotSize; dc++) {
              const col = baseCol + dc;
              const row = baseRow + dr;
              const tileDiamond = getTileDiamond(col, row);
              const fill = (col + row) % 2 === 0 ? palette.tileEven : palette.tileOdd;
              drawPolygon(
                ctx,
                tileDiamond,
                fill,
                palette.tileStroke,
                highContrast ? 1.2 : 0.75,
              );
            }
          }
          const plotDiamond = getFootprintDiamond(baseCol, baseRow, plotSize, plotSize);
          drawPolygon(
            ctx,
            [plotDiamond.top, plotDiamond.right, plotDiamond.bottom, plotDiamond.left],
            undefined,
            palette.plotBorder,
            highContrast ? 2 : 1.15,
          );
        }

        // 4. Render subtle locked adjacent expansion plots when expansions are available
        if (availableExpansionPlots.length > 0) {
          const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(timeMs * 0.004);
          for (const plot of availableExpansionPlots) {
            const isHov =
              hoveredExpansionPlot?.px === plot.px && hoveredExpansionPlot?.py === plot.py;
            const d = getFootprintDiamond(
              plot.px * plotSize,
              plot.py * plotSize,
              plotSize,
              plotSize,
            );
            ctx.save();
            ctx.setLineDash([7, 5]);
            drawPolygon(
              ctx,
              [d.top, d.right, d.bottom, d.left],
              isHov ? palette.expansionHoverFill : palette.expansionFill,
              palette.expansionStroke,
              highContrast ? 2.6 : 1.8 + pulse * 0.7,
            );
            ctx.restore();

            ctx.save();
            ctx.fillStyle = palette.expansionText;
            ctx.font = `700 ${highContrast ? 13 : 11}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`+ EXPAND (${plot.px},${plot.py})`, d.center.x, d.center.y);
            ctx.restore();
          }
        }

        // 5. Render keyboard focus tile cursor (when canvas is focused or placing)
        if (canvasFocused || placingDef) {
          const cDiamond = getTileDiamond(cursorTile.col, cursorTile.row);
          drawPolygon(
            ctx,
            cDiamond,
            highContrast ? 'rgba(255, 230, 0, 0.22)' : 'rgba(166, 61, 31, 0.14)',
            palette.cursorStroke,
            highContrast ? 3 : 2.2,
          );
        }

        // 6. Render buildings in exact painter's order (roads first, then elevated 2.5D buildings)
        for (const b of sortedBuildings) {
          if (b.def.category === 'road') {
            drawRoadTile(ctx, b, roadAndHallTiles, highContrast, palette);
          } else {
            drawProceduralBuilding(
              ctx,
              b,
              palette,
              highContrast,
              reducedMotion,
              timeMs,
              b.instanceId === selectedBuildingId,
              b.instanceId === hoveredBuildingId,
            );
          }
        }

        // 6b. Render crisp Entrance-to-Road doorway arrows on placed buildings that require a road
        for (const b of sortedBuildings) {
          if (!b.entranceInfo) continue;
          const isConnected = b.summary ? b.summary.connected : true;
          const isEmphasized =
            isLoupePass ||
            b.instanceId === selectedBuildingId ||
            b.instanceId === hoveredBuildingId ||
            !isConnected;
          drawEntranceMarker(
            ctx,
            b.entranceInfo,
            isConnected,
            highContrast,
            palette,
            isEmphasized,
            false,
          );
        }

        // 7. Render Build Placement Ghost Preview (rotated footprint + non-color-only hatching + entrance arrow!)
        if (placingDef) {
          const targetTile = hoveredTile ?? cursorTile;
          const check = evaluatePlacement(placingDef, targetTile.col, targetTile.row, placingRotation);
          const rotFp = getRotatedFootprint(placingDef.footprint, placingRotation);
          const fp = getFootprintDiamond(
            targetTile.col,
            targetTile.row,
            rotFp.width,
            rotFp.height,
          );
          const isWarning = check.ok && placingDef.requiresRoad && !check.connectedToRoad;
          const fill = !check.ok
            ? palette.invalidFill
            : isWarning
              ? palette.warnFill
              : palette.validFill;
          const hatch = !check.ok
            ? palette.invalidHatch
            : isWarning
              ? palette.warnHatch
              : palette.validHatch;
          const stroke = !check.ok
            ? palette.invalidStroke
            : isWarning
              ? palette.warnStroke
              : palette.validStroke;

          drawHatchedDiamond(
            ctx,
            [fp.top, fp.right, fp.bottom, fp.left],
            fill,
            hatch,
            stroke,
            !check.ok,
            highContrast ? 3.2 : 2.4,
          );

          if (check.ok && placingDef.category !== 'road') {
            const ghostH = Math.max(12, placingDef.visualHint.heightTiles * DEFAULT_ELEVATION_UNIT);
            ctx.save();
            ctx.globalAlpha = 0.5;
            drawExtrudedPrism(
              ctx,
              fp.top,
              fp.right,
              fp.bottom,
              fp.left,
              0,
              ghostH,
              shadeHex(placingDef.visualHint.primaryColor, 0.25),
              shadeHex(placingDef.visualHint.primaryColor, 0),
              shadeHex(placingDef.visualHint.primaryColor, -0.2),
              stroke,
              1.6,
            );
            ctx.restore();
          }

          if (check.entrance) {
            drawEntranceMarker(
              ctx,
              check.entrance,
              check.ok && check.connectedToRoad,
              highContrast,
              palette,
              true,
              check.ok && !check.connectedToRoad,
            );
          }
        }

        ctx.restore(); // Exit camera transform -> now in crisp CSS screen space!

        // 8. Screen-space crisp building labels & status badges
        for (let i = 0; i < sortedBuildings.length; i++) {
          const b = sortedBuildings[i]!;
          if (b.def.category === 'road') continue;

          const fp = getFootprintDiamond(b.col, b.row, b.width, b.height);
          const anchorWorld: IsoPoint = {
            x: fp.center.x,
            y: fp.top.y - b.elevationPx - 6,
          };
          const anchorScreen = worldToScreen(anchorWorld, activeCam);

          const drewPrimaryBadge = drawStatusBadge(
            ctx,
            anchorScreen,
            b,
            highContrast,
            reducedMotion,
            timeMs,
            i * 0.9,
          );

          const aidType = b.isMotivated ? 'motivated' : b.isPolished ? 'polished' : null;
          if (aidType) {
            const aidAnchor: IsoPoint = drewPrimaryBadge
              ? { x: anchorScreen.x, y: anchorScreen.y - (highContrast ? 31 : 26) }
              : anchorScreen;
            drawAidBadge(
              ctx,
              aidAnchor,
              aidType,
              highContrast,
              reducedMotion,
              timeMs,
              i * 0.9 + 0.4,
              !drewPrimaryBadge,
            );
          }

          // Inside the optical magnifier, always show crisp building labels for effortless reading!
          const showLabel =
            isLoupePass ||
            b.instanceId === hoveredBuildingId ||
            b.instanceId === selectedBuildingId ||
            (highContrast && activeCam.zoom >= 0.85);

          if (showLabel) {
            const baseScreen = worldToScreen({ x: fp.center.x, y: fp.bottom.y + 4 }, activeCam);
            ctx.save();
            const fontSize = highContrast || isLoupePass ? 12 : 11;
            ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
            const text = b.def.name;
            const tw = ctx.measureText(text).width;
            const lw = tw + 12;
            const lh = highContrast || isLoupePass ? 22 : 19;
            const lx = Math.round(baseScreen.x - lw / 2);
            const ly = Math.round(baseScreen.y - lh / 2);

            ctx.fillStyle = palette.labelBg;
            ctx.strokeStyle = palette.labelBorder;
            ctx.lineWidth = highContrast ? 2 : 1;
            ctx.beginPath();
            ctx.roundRect(lx, ly, lw, lh, 5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = palette.labelText;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, Math.round(baseScreen.x), Math.round(baseScreen.y + 0.5));
            ctx.restore();
          }
        }

        // 9. Screen-space placement tooltip near cursor (main pass only)
        if (!isLoupePass && placingDef) {
          const targetTile = hoveredTile ?? cursorTile;
          const check = evaluatePlacement(placingDef, targetTile.col, targetTile.row, placingRotation);
          const worldAnchor = gridToIso(targetTile.col, targetTile.row);
          const scr = worldToScreen(worldAnchor, activeCam);
          const isWarn = check.ok && placingDef.requiresRoad && !check.connectedToRoad;
          const tag = !check.ok
            ? `✕ ${check.reason}`
            : isWarn
              ? `⚠ ${placingDef.name} (${targetTile.col},${targetTile.row}) · ${check.reason}`
              : `✓ ${placingDef.name} (${targetTile.col},${targetTile.row}) · ${check.reason}`;

          ctx.save();
          ctx.font = `700 ${highContrast ? 13 : 12}px Inter, system-ui, sans-serif`;
          const tw = ctx.measureText(tag).width;
          const bw = tw + 16;
          const bh = 26;
          const bx = Math.max(8, Math.min(cssW - bw - 8, Math.round(scr.x - bw / 2)));
          const by = Math.max(54, Math.min(cssH - bh - 8, Math.round(scr.y - 36)));

          ctx.fillStyle = !check.ok
            ? highContrast
              ? '#3D001A'
              : '#6E1414'
            : isWarn
              ? highContrast
                ? '#332600'
                : '#78350F'
              : highContrast
                ? '#002B2E'
                : '#123D24';
          ctx.strokeStyle = !check.ok
            ? palette.invalidStroke
            : isWarn
              ? palette.warnStroke
              : palette.validStroke;
          ctx.lineWidth = highContrast ? 2.5 : 1.5;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, bx + 8, by + bh / 2);
          ctx.restore();
        }
      };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderWorldAndOverlays(camera, false);

      // 10. Interactive Optical Magnifier Loupe (true high-DPI vector re-render inside clipped lens!)
      if (magnifierLevel > 0) {
        const focusScreen =
          pointerScreenPos ??
          worldToScreen(gridToIso(cursorTile.col + 0.5, cursorTile.row + 0.5), camera);
        const focusWorld = screenToWorld(focusScreen, camera);
        const radius = Math.min(126, Math.max(84, Math.floor(Math.min(cssW, cssH) * 0.24)));
        const lensX = Math.max(radius + 14, Math.min(cssW - radius - 14, focusScreen.x));
        const lensY = Math.max(radius + 14, Math.min(cssH - radius - 42, focusScreen.y));
        const loupeZoom = camera.zoom * magnifierLevel;
        const loupeCam: IsoCamera = {
          zoom: loupeZoom,
          offsetX: lensX - focusWorld.x * loupeZoom,
          offsetY: lensY - focusWorld.y * loupeZoom,
        };

        // Soft drop shadow behind the loupe
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        ctx.beginPath();
        ctx.arc(lensX, lensY, radius, 0, Math.PI * 2);
        ctx.fillStyle = palette.bgBottom;
        ctx.fill();
        ctx.restore();

        // Clipped true vector re-render at magnified zoom
        ctx.save();
        ctx.beginPath();
        ctx.arc(lensX, lensY, radius, 0, Math.PI * 2);
        ctx.clip();
        renderWorldAndOverlays(loupeCam, true);

        // Subtle center reticle (open center so target stays unobstructed)
        ctx.strokeStyle = highContrast ? 'rgba(255, 230, 0, 0.78)' : 'rgba(29, 34, 40, 0.52)';
        ctx.lineWidth = highContrast ? 1.8 : 1.25;
        ctx.beginPath();
        ctx.moveTo(lensX - 18, lensY);
        ctx.lineTo(lensX - 7, lensY);
        ctx.moveTo(lensX + 7, lensY);
        ctx.lineTo(lensX + 18, lensY);
        ctx.moveTo(lensX, lensY - 18);
        ctx.lineTo(lensX, lensY - 7);
        ctx.moveTo(lensX, lensY + 7);
        ctx.lineTo(lensX, lensY + 18);
        ctx.stroke();
        ctx.restore();

        // Crisp high-contrast double rim
        ctx.save();
        ctx.beginPath();
        ctx.arc(lensX, lensY, radius + 1.5, 0, Math.PI * 2);
        ctx.strokeStyle = highContrast ? '#000000' : '#2E2620';
        ctx.lineWidth = highContrast ? 5 : 4.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(lensX, lensY, radius, 0, Math.PI * 2);
        ctx.strokeStyle = highContrast ? '#FFE600' : '#E6C27A';
        ctx.lineWidth = highContrast ? 3 : 2.5;
        ctx.stroke();

        // Magnification readout badge on bottom rim with drawn vector lens glyph
        const badgeText = `${magnifierLevel}×`;
        ctx.font = '700 12px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(badgeText).width;
        const bw = tw + 26;
        const bh = 22;
        const bx = Math.round(lensX - bw / 2);
        const by = Math.round(lensY + radius - bh / 2);

        ctx.fillStyle = highContrast ? '#000000' : '#1D2228';
        ctx.strokeStyle = highContrast ? '#FFE600' : '#E6C27A';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, bh / 2);
        ctx.fill();
        ctx.stroke();

        // Tiny vector magnifier icon
        const iconCx = bx + 11;
        const iconCy = by + bh / 2 - 1;
        ctx.strokeStyle = highContrast ? '#FFE600' : '#F8F5EE';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(iconCx, iconCy, 3.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(iconCx + 2.8, iconCy + 2.8);
        ctx.lineTo(iconCx + 5.6, iconCy + 5.6);
        ctx.stroke();

        ctx.fillStyle = highContrast ? '#FFE600' : '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + 20, by + bh / 2 + 0.5);
        ctx.restore();
      }
    },
    [
      viewport.width,
      viewport.height,
      highContrast,
      camera,
      state.city.plotSize,
      state.city.unlockedPlots,
      unlockedPlotSet,
      availableExpansionPlots,
      reducedMotion,
      hoveredExpansionPlot,
      canvasFocused,
      placingDef,
      placingRotation,
      cursorTile,
      sortedBuildings,
      roadAndHallTiles,
      selectedBuildingId,
      hoveredBuildingId,
      hoveredTile,
      evaluatePlacement,
      magnifierLevel,
      pointerScreenPos,
    ],
  );

  useEffect(() => {
    if (!hasLiveAnimations) {
      drawScene(performance.now());
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      drawScene(now);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [drawScene, hasLiveAnimations]);

  // Selected building data for accessible Building Inspector card
  const selectedBuilding = useMemo(
    () => (selectedBuildingId ? sortedBuildings.find((b) => b.instanceId === selectedBuildingId) ?? null : null),
    [selectedBuildingId, sortedBuildings],
  );

  // Hovered building data for rich floating Hover Card (disabled in placement mode or when identical to open inspector)
  const hoveredBuilding = useMemo(() => {
    if (placingDef || !hoveredBuildingId || hoveredBuildingId === selectedBuildingId) {
      return null;
    }
    return sortedBuildings.find((b) => b.instanceId === hoveredBuildingId) ?? null;
  }, [placingDef, hoveredBuildingId, selectedBuildingId, sortedBuildings]);

  const hoveredActiveProduction = useMemo(() => {
    if (!hoveredBuilding?.placed.activeProduction || !hoveredBuilding.def.productionOptions) {
      return null;
    }
    const optId = hoveredBuilding.placed.activeProduction.optionId;
    return hoveredBuilding.def.productionOptions.find((o) => o.id === optId) ?? null;
  }, [hoveredBuilding]);

  const hoverCardPosition = useMemo<React.CSSProperties | null>(() => {
    if (!hoveredBuilding) return null;
    const cardW = Math.min(320, Math.max(240, viewport.width - 24));
    const cardEstH = 260;

    // When optical magnifier is active, dock hover card cleanly in the opposite top corner so it never overlaps the lens
    if (magnifierLevel > 0) {
      const ptrX = pointerScreenPos?.x ?? viewport.width / 2;
      if (ptrX > viewport.width / 2) {
        return { left: 12, top: 12 };
      }
      return { right: 12, top: 12 };
    }

    const fp = getFootprintDiamond(
      hoveredBuilding.col,
      hoveredBuilding.row,
      hoveredBuilding.width,
      hoveredBuilding.height,
    );
    const screenAnchor = worldToScreen(
      { x: fp.right.x + 14, y: fp.top.y - hoveredBuilding.elevationPx * 0.4 },
      camera,
    );
    const leftScreen = worldToScreen(
      { x: fp.left.x - 14, y: fp.top.y - hoveredBuilding.elevationPx * 0.4 },
      camera,
    );

    let left = screenAnchor.x + 10;
    if (left + cardW > viewport.width - 12) {
      left = leftScreen.x - cardW - 10;
    }
    left = Math.max(12, Math.min(viewport.width - cardW - 12, Math.round(left)));
    const top = Math.max(12, Math.min(viewport.height - cardEstH - 42, Math.round(screenAnchor.y)));
    return { left, top };
  }, [hoveredBuilding, viewport.width, viewport.height, magnifierLevel, pointerScreenPos, camera]);

  const activeProductionOption = useMemo(() => {
    if (!selectedBuilding?.placed.activeProduction || !selectedBuilding.def.productionOptions) {
      return null;
    }
    const optId = selectedBuilding.placed.activeProduction.optionId;
    return selectedBuilding.def.productionOptions.find((o) => o.id === optId) ?? null;
  }, [selectedBuilding]);

  const staffingMultiplier = observation.population.staffingMultiplier ?? 1;
  const isWorkshopsUnderstaffed = staffingMultiplier < 1;
  const staffingPct = Math.round(staffingMultiplier * 100);
  const draftedCount = Math.max(0, -observation.population.available);
  const happinessMultiplier = observation.happiness.productivityMultiplier;
  const happinessPct = Math.round(happinessMultiplier * 100);

  const computeEffectiveSupplies = (baseSupplies: number, isMotivated: boolean): number =>
    Math.round(baseSupplies * happinessMultiplier * staffingMultiplier * (isMotivated ? 2 : 1));

  const formatUnderstaffedActiveText = (
    optionName: string,
    baseSupplies: number,
    isMotivated: boolean,
  ): string => {
    const effective = computeEffectiveSupplies(baseSupplies, isMotivated);
    const happinessNote = happinessPct !== 100 ? `, ${happinessPct}% happiness` : '';
    const motivatedNote = isMotivated ? ', 2× motivated' : '';
    return `Active: ${optionName} → ${effective} supplies (base ${baseSupplies}, ${staffingPct}% staffing${happinessNote}${motivatedNote})`;
  };

  const zoomPercent = Math.round(camera.zoom * 100);

  return (
    <section
      className={`iso-city-shell ${highContrast ? 'iso-city-shell--hc' : ''}`}
      aria-label={`Isometric city map of ${state.city.name}`}
    >
      {/* Top Floating Canvas Toolbar */}
      <div className="iso-toolbar" role="toolbar" aria-label="Isometric map controls">
        <div className="iso-toolbar-group">
          <button
            type="button"
            className="iso-btn"
            onClick={() => {
              applyZoom(1 / ZOOM_STEP);
              onAnnounce(`Zoomed out to ${Math.round(Math.max(MIN_ZOOM, camera.zoom / ZOOM_STEP) * 100)}%.`);
            }}
            disabled={camera.zoom <= MIN_ZOOM + 0.01}
            aria-label="Zoom out"
            title="Zoom out (-)"
          >
            −
          </button>
          <span className="iso-zoom-readout" aria-live="off">
            {zoomPercent}%
          </span>
          <button
            type="button"
            className="iso-btn"
            onClick={() => {
              applyZoom(ZOOM_STEP);
              onAnnounce(`Zoomed in to ${Math.round(Math.min(MAX_ZOOM, camera.zoom * ZOOM_STEP) * 100)}%.`);
            }}
            disabled={camera.zoom >= MAX_ZOOM - 0.01}
            aria-label="Zoom in"
            title="Zoom in (+)"
          >
            +
          </button>
          <button
            type="button"
            className="iso-btn"
            onClick={() => {
              centerCity();
              onAnnounce('Centered city map.');
            }}
            title="Center city (0)"
          >
            Center City
          </button>
          <button
            type="button"
            className={`iso-btn ${magnifierLevel > 0 ? 'iso-btn--active' : ''} ${
              magnifierHolding ? 'iso-btn--holding' : ''
            }`}
            aria-pressed={magnifierLevel > 0}
            onPointerDown={handleMagnifierPointerDown}
            onPointerUp={cancelMagnifierHold}
            onPointerLeave={cancelMagnifierHold}
            onPointerCancel={cancelMagnifierHold}
            onClick={handleMagnifierClick}
            title="Click to cycle 2×/3×/4× · Hold to turn off (L)"
          >
            🔍 {magnifierLevel > 0 ? `Magnifier ${magnifierLevel}×` : 'Magnifier'}
          </button>
        </div>

        <div className="iso-toolbar-group">
          {readOnly ? (
            <span className="iso-readonly-pill" role="status">
              {visitingLabel ?? `Read-Only Visit · ${state.city.name}`}
            </span>
          ) : (
            <>
              {observation.counts.readyToCollect > 0 && (
                <button
                  type="button"
                  className="iso-btn iso-btn--ready"
                  disabled={busy}
                  onClick={() =>
                    void runCommand(
                      { type: 'collect_all' },
                      `Collected all ${observation.counts.readyToCollect} ready buildings.`,
                    )
                  }
                >
                  Collect All ({observation.counts.readyToCollect})
                </button>
              )}

              {state.city.availableExpansions > 0 && (
                <span className="iso-expansion-pill" role="status">
                  {state.city.availableExpansions} Expansion
                  {state.city.availableExpansions > 1 ? 's' : ''} Ready — Click highlighted plot
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Placement Mode Banner */}
      {!readOnly && placingDef && (() => {
        const rotFp = getRotatedFootprint(placingDef.footprint, placingRotation);
        const previewEntrance = placingDef.requiresRoad
          ? getEntranceInfo(0, 0, placingDef, placingRotation)
          : null;
        const facingLabel = previewEntrance
          ? `${placingRotation}° ${formatFacingDirection(previewEntrance.facing)}`
          : `${placingRotation}°`;
        const bestSpot = smartCandidates[0];
        const bestFacing = bestSpot?.facing
          ? ` · ${formatFacingDirection(bestSpot.facing)}`
          : '';
        return (
          <div className="iso-placement-banner" role="status" aria-live="polite">
            <div className="iso-placement-banner-info">
              <strong>Placing {placingDef.name}</strong> ({rotFp.width}×{rotFp.height})
              {placingDef.requiresRoad && (
                <span className="iso-facing-pill">Entrance: {facingLabel}</span>
              )}
              <span>
                {placingDef.requiresRoad
                  ? ' — Point the entrance arrow at a connected road, then click or press Enter.'
                  : ' — Click a valid hatched tile on the map, or press Enter.'}
              </span>
            </div>
            <div className="iso-placement-banner-actions">
              {placingDef.category !== 'road' && (
                <button
                  type="button"
                  className="iso-btn iso-btn--rotate"
                  onClick={rotatePlacement}
                  title="Rotate 90° clockwise (R)"
                >
                  ↻ Rotate 90° (R)
                </button>
              )}
              {bestSpot && (
                <button
                  type="button"
                  className="iso-btn iso-btn--primary"
                  disabled={busy || loadingCandidates}
                  onClick={() => {
                    void attemptPlaceAt(bestSpot.col, bestSpot.row, bestSpot.rotation ?? 0);
                  }}
                >
                  Place at Best Spot ({bestSpot.col},{bestSpot.row}
                  {bestFacing})
                </button>
              )}
              <button
                type="button"
                className="iso-btn"
                onClick={() => {
                  onSelectPlacingBuilding(null);
                  onAnnounce('Cancelled building placement.');
                }}
              >
                Cancel (Esc)
              </button>
            </div>
          </div>
        );
      })()}

      {/* Main Canvas Viewport */}
      <div className="iso-stage" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className={`iso-canvas ${placingDef ? 'iso-canvas--placing' : ''}`}
          tabIndex={0}
          role="application"
          aria-label={
            readOnly
              ? `Read-only isometric city canvas visiting ${state.city.name}. Use Arrow keys to move tile cursor, Enter to inspect a building, plus and minus to zoom, 0 to center. Currently at column ${cursorTile.col}, row ${cursorTile.row}.`
              : `Isometric city canvas for ${state.city.name}. Use Arrow keys to move tile cursor, Enter to interact or place, plus and minus to zoom, 0 to center. Currently at column ${cursorTile.col}, row ${cursorTile.row}.`
          }
          onFocus={() => setCanvasFocused(true)}
          onBlur={() => setCanvasFocused(false)}
          onKeyDown={handleCanvasKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerLeave}
        />

        {/* Rich Building Hover Tooltip Card (pointer-events: none — matches Building Inspector details!) */}
        {hoveredBuilding && hoverCardPosition && (
          <div
            className="iso-hover-card"
            style={hoverCardPosition}
            role="tooltip"
            aria-label={`${hoveredBuilding.def.name} preview`}
          >
            <div className="iso-hover-card-header">
              <div>
                <h4 className="iso-hover-card-title">{hoveredBuilding.def.name}</h4>
                <p className="iso-hover-card-meta">
                  {eraNameMap.get(hoveredBuilding.def.era) ?? hoveredBuilding.def.era} ·{' '}
                  {hoveredBuilding.width}×{hoveredBuilding.height} at ({hoveredBuilding.col},{' '}
                  {hoveredBuilding.row})
                </p>
              </div>
              <span className="iso-hover-category">
                {formatCategoryLabel(hoveredBuilding.def.category)}
              </span>
            </div>

            <div className="iso-inspector-badges">
              <span
                className={`iso-pill iso-pill--${hoveredBuilding.summary?.status ?? 'passive'}`}
              >
                Status: {(hoveredBuilding.summary?.status ?? 'passive').toUpperCase()}
                {hoveredBuilding.summary?.readyInSec
                  ? ` (${formatDurationShort(hoveredBuilding.summary.readyInSec)})`
                  : ''}
              </span>
              <span
                className={`iso-pill ${
                  hoveredBuilding.summary?.connected ? 'iso-pill--ok' : 'iso-pill--danger'
                }`}
              >
                {hoveredBuilding.summary?.connected ? 'Road Connected' : 'Disconnected'}
              </span>
              {hoveredBuilding.entranceInfo && (
                <span className="iso-pill iso-pill--passive">
                  Entrance: {hoveredBuilding.rotation}°{' '}
                  {formatFacingDirection(hoveredBuilding.entranceInfo.facing)}
                </span>
              )}
              {hoveredBuilding.isMotivated && (
                <span className="iso-pill iso-pill--motivated">
                  ★ Motivated 2×{hoveredBuilding.motivatedBy ? ` (${hoveredBuilding.motivatedBy})` : ''}
                </span>
              )}
              {hoveredBuilding.isPolished && (
                <span className="iso-pill iso-pill--polished">
                  ✦ Polished 2× ({formatDurationShort(hoveredBuilding.polishedRemainingSec)})
                </span>
              )}
            </div>

            {hoveredBuilding.def.category === 'production' && isWorkshopsUnderstaffed && (
              <div className="iso-understaffed-banner" role="status">
                ⚠ Understaffed: {staffingPct}% output ({draftedCount} workers levied)
              </div>
            )}

            {hoveredBuilding.entranceInfo && !hoveredBuilding.summary?.connected && (
              <div className="iso-hover-warning">
                Needs connected road at ({hoveredBuilding.entranceInfo.roadCheckTile.col},{' '}
                {hoveredBuilding.entranceInfo.roadCheckTile.row}) to activate.
              </div>
            )}

            {(hoveredBuilding.summary?.status === 'producing' ||
              hoveredBuilding.summary?.status === 'ready') &&
              hoveredActiveProduction && (
                <div className="iso-hover-producing">
                  {hoveredBuilding.def.category === 'production' &&
                  isWorkshopsUnderstaffed &&
                  hoveredActiveProduction.outputs.supplies ? (
                    <>
                      <strong>
                        {formatUnderstaffedActiveText(
                          hoveredActiveProduction.name,
                          hoveredActiveProduction.outputs.supplies,
                          hoveredBuilding.isMotivated,
                        )}
                      </strong>
                      {hoveredBuilding.summary.status === 'producing' &&
                      hoveredBuilding.summary.readyInSec
                        ? ` · ${formatDurationShort(hoveredBuilding.summary.readyInSec)} left`
                        : ''}
                    </>
                  ) : (
                    <>
                      <strong>Producing:</strong> {hoveredActiveProduction.name} (
                      +{formatResourceBundle(hoveredActiveProduction.outputs)})
                      {hoveredBuilding.summary.status === 'producing' &&
                      hoveredBuilding.summary.readyInSec
                        ? ` · ${formatDurationShort(hoveredBuilding.summary.readyInSec)} left`
                        : ''}
                    </>
                  )}
                </div>
              )}

            <div className="iso-hover-stats">
              {hoveredBuilding.def.populationProvided > 0 && (
                <span>+{hoveredBuilding.def.populationProvided} Pop</span>
              )}
              {hoveredBuilding.def.populationRequired > 0 && (
                <span>Uses {hoveredBuilding.def.populationRequired} Pop</span>
              )}
              {hoveredBuilding.def.happinessProvided > 0 && (
                <span>
                  +
                  {hoveredBuilding.isPolished
                    ? `${hoveredBuilding.def.happinessProvided * 2} Happiness (2×)`
                    : `${hoveredBuilding.def.happinessProvided} Happiness`}
                </span>
              )}
              {hoveredBuilding.def.coinCycle && (
                <span>
                  {hoveredBuilding.def.coinCycle.coins} Coins /{' '}
                  {formatDurationShort(hoveredBuilding.def.coinCycle.durationSec)}
                </span>
              )}
              {hoveredBuilding.def.productionOptions &&
                hoveredBuilding.def.productionOptions.length > 0 && (
                  <span>
                    {hoveredBuilding.def.category === 'goods'
                      ? 'Produces Goods (4h–24h)'
                      : 'Produces Supplies (5m–24h)'}
                  </span>
                )}
            </div>

            <p className="iso-hover-desc">{hoveredBuilding.def.accessibleSummary}</p>

            <div className="iso-hover-hint">
              {readOnly
                ? 'Read-only visit · Click to inspect'
                : hoveredBuilding.summary?.status === 'ready'
                  ? 'Click to collect ready output'
                  : hoveredBuilding.summary?.status === 'idle' &&
                      (hoveredBuilding.def.productionOptions?.length ?? 0) > 0
                    ? 'Click to choose production'
                    : 'Click to inspect details & actions'}
            </div>
          </div>
        )}

        {/* Accessible Building Inspector Card (Overlay Right/Bottom) */}
        {selectedBuilding && (
          <aside
            className="iso-inspector"
            role="region"
            aria-label={`Building Inspector: ${selectedBuilding.def.name}`}
          >
            <div className="iso-inspector-header">
              <div>
                <h3 className="iso-inspector-title">{selectedBuilding.def.name}</h3>
                <p className="iso-inspector-coords">
                  {eraNameMap.get(selectedBuilding.def.era) ?? selectedBuilding.def.era} ·{' '}
                  {selectedBuilding.width}×{selectedBuilding.height} at ({selectedBuilding.col},{' '}
                  {selectedBuilding.row})
                </p>
              </div>
              <button
                type="button"
                className="iso-icon-close"
                aria-label="Close building inspector"
                onClick={() => {
                  setSelectedBuildingId(null);
                  setConfirmSellId(null);
                }}
              >
                ×
              </button>
            </div>

            <div className="iso-inspector-badges">
              <span
                className={`iso-pill iso-pill--${selectedBuilding.summary?.status ?? 'passive'}`}
              >
                Status: {(selectedBuilding.summary?.status ?? 'passive').toUpperCase()}
                {selectedBuilding.summary?.readyInSec
                  ? ` (${formatDurationShort(selectedBuilding.summary.readyInSec)})`
                  : ''}
              </span>
              <span
                className={`iso-pill ${
                  selectedBuilding.summary?.connected ? 'iso-pill--ok' : 'iso-pill--danger'
                }`}
              >
                {selectedBuilding.summary?.connected ? 'Road Connected' : 'Disconnected'}
              </span>
              {selectedBuilding.entranceInfo && (
                <span className="iso-pill iso-pill--passive">
                  Entrance: {selectedBuilding.rotation}°{' '}
                  {formatFacingDirection(selectedBuilding.entranceInfo.facing)}
                </span>
              )}
              {selectedBuilding.isMotivated && (
                <span className="iso-pill iso-pill--motivated">★ Motivated (2×)</span>
              )}
              {selectedBuilding.isPolished && (
                <span className="iso-pill iso-pill--polished">
                  ✦ Polished (2× · {formatDurationShort(selectedBuilding.polishedRemainingSec)})
                </span>
              )}
            </div>

            {selectedBuilding.def.category === 'production' && isWorkshopsUnderstaffed && (
              <div className="iso-understaffed-banner" role="status">
                ⚠ Understaffed: {staffingPct}% output ({draftedCount} workers levied)
              </div>
            )}

            {selectedBuilding.entranceInfo && !selectedBuilding.summary?.connected && (
              <div className="iso-inspector-warning">
                Entrance faces {formatFacingDirection(selectedBuilding.entranceInfo.facing)} — place
                a connected road at ({selectedBuilding.entranceInfo.roadCheckTile.col},{' '}
                {selectedBuilding.entranceInfo.roadCheckTile.row}) to activate.
              </div>
            )}

            {selectedBuilding.isMotivated && (
              <div className="iso-inspector-aid iso-inspector-aid--motivated">
                <strong>★ Motivated</strong>
                {selectedBuilding.motivatedBy ? ` by ${selectedBuilding.motivatedBy}` : ''} — next
                collection yields 2× coins/supplies.
              </div>
            )}

            {selectedBuilding.isPolished && (
              <div className="iso-inspector-aid iso-inspector-aid--polished">
                <strong>✦ Polished</strong> — providing 2× happiness for{' '}
                {formatDurationShort(selectedBuilding.polishedRemainingSec)}.
              </div>
            )}

            <p className="iso-inspector-desc">{selectedBuilding.def.accessibleSummary}</p>

            {/* Primary Ready-to-Collect CTA */}
            {!readOnly && selectedBuilding.summary?.status === 'ready' && (
              <button
                type="button"
                className="iso-btn iso-btn--ready iso-btn--full"
                disabled={busy}
                onClick={() =>
                  void runCommand(
                    { type: 'collect_building', instanceId: selectedBuilding.instanceId },
                    `Collected ${selectedBuilding.def.name}.`,
                  )
                }
              >
                Collect Ready Output
              </button>
            )}

            {/* Active Production Status */}
            {(selectedBuilding.summary?.status === 'producing' ||
              selectedBuilding.summary?.status === 'ready') &&
              activeProductionOption && (
                <div className="iso-inspector-producing">
                  {selectedBuilding.def.category === 'production' &&
                  isWorkshopsUnderstaffed &&
                  activeProductionOption.outputs.supplies ? (
                    <>
                      <strong>
                        {formatUnderstaffedActiveText(
                          activeProductionOption.name,
                          activeProductionOption.outputs.supplies,
                          selectedBuilding.isMotivated,
                        )}
                      </strong>
                      {selectedBuilding.summary.status === 'producing' &&
                      selectedBuilding.summary.readyInSec
                        ? ` · Ready in ${formatDurationShort(selectedBuilding.summary.readyInSec)}`
                        : ''}
                    </>
                  ) : (
                    <>
                      <strong>Producing:</strong> {activeProductionOption.name} (
                      {formatResourceBundle(activeProductionOption.outputs)})
                      {selectedBuilding.summary.status === 'producing' &&
                      selectedBuilding.summary.readyInSec
                        ? ` · Ready in ${formatDurationShort(selectedBuilding.summary.readyInSec)}`
                        : ''}
                    </>
                  )}
                </div>
              )}

            {/* Idle Production / Goods Option Picker */}
            {!readOnly &&
              selectedBuilding.summary?.status === 'idle' &&
              selectedBuilding.def.productionOptions &&
              selectedBuilding.def.productionOptions.length > 0 && (
                <div className="iso-production-picker">
                  <h4 className="iso-inspector-subhead">Start Production</h4>
                  {!selectedBuilding.summary.connected && selectedBuilding.def.requiresRoad && (
                    <p className="iso-inspector-warning">
                      Connect this building to a road adjacent to your Town Hall before starting
                      production.
                    </p>
                  )}
                  <div className="iso-production-grid">
                    {selectedBuilding.def.productionOptions.map((opt) => {
                      const cost: ResourceBundle = opt.cost ?? {};
                      const canPay = canAfford(state.inventory, cost);
                      const disabled =
                        busy ||
                        !canPay ||
                        (!selectedBuilding.summary?.connected && selectedBuilding.def.requiresRoad);
                      const baseSupplies = opt.outputs.supplies;
                      const showEffectiveSupplies =
                        selectedBuilding.def.category === 'production' &&
                        isWorkshopsUnderstaffed &&
                        typeof baseSupplies === 'number' &&
                        baseSupplies > 0;
                      const effectiveSupplies = showEffectiveSupplies
                        ? computeEffectiveSupplies(baseSupplies, selectedBuilding.isMotivated)
                        : null;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="iso-prod-btn"
                          disabled={disabled}
                          onClick={() =>
                            void runCommand(
                              {
                                type: 'start_production',
                                instanceId: selectedBuilding.instanceId,
                                optionId: opt.id,
                              },
                              `Started ${opt.name} at ${selectedBuilding.def.name}.`,
                            )
                          }
                        >
                          <span className="iso-prod-name">{opt.name}</span>
                          <span className="iso-prod-output">
                            {showEffectiveSupplies && effectiveSupplies !== null
                              ? `+${effectiveSupplies} supplies (base +${baseSupplies})`
                              : `+${formatResourceBundle(opt.outputs)}`}
                          </span>
                          {opt.cost && (
                            <span className="iso-prod-cost">
                              Cost: {formatResourceBundle(opt.cost)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* Footer stats + safe Sell control */}
            <div className="iso-inspector-footer">
              <div className="iso-inspector-stats">
                {selectedBuilding.def.populationProvided > 0 && (
                  <span>+{selectedBuilding.def.populationProvided} Pop</span>
                )}
                {selectedBuilding.def.populationRequired > 0 && (
                  <span>Uses {selectedBuilding.def.populationRequired} Pop</span>
                )}
                {selectedBuilding.def.happinessProvided > 0 && (
                  <span>
                    +
                    {selectedBuilding.isPolished
                      ? `${selectedBuilding.def.happinessProvided * 2} Happiness (2× Polished)`
                      : `${selectedBuilding.def.happinessProvided} Happiness`}
                  </span>
                )}
              </div>

              {!readOnly && selectedBuilding.def.canSell && (
                <div className="iso-sell-box">
                  {confirmSellId === selectedBuilding.instanceId ? (
                    <>
                      <button
                        type="button"
                        className="iso-btn iso-btn--danger"
                        disabled={busy}
                        onClick={() => {
                          setConfirmSellId(null);
                          void runCommand(
                            { type: 'sell_building', instanceId: selectedBuilding.instanceId },
                            `Sold ${selectedBuilding.def.name}.`,
                          );
                        }}
                      >
                        Confirm Sell
                      </button>
                      <button
                        type="button"
                        className="iso-btn"
                        onClick={() => setConfirmSellId(null)}
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="iso-btn iso-btn--danger-outline"
                      disabled={busy}
                      onClick={() => setConfirmSellId(selectedBuilding.instanceId)}
                    >
                      Sell Building
                    </button>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}

      </div>

      {/* Bottom Control Bar Directly Below Projection Window (Bottom-Left Build Button + Sprouting Menu) */}
      <div className="iso-bottom-bar">
        {!readOnly && (
          <div className="iso-build-anchor">
            {buildDrawerOpen && (
              <aside
                id="iso-build-menu"
                className="iso-drawer iso-drawer--sprout"
                role="region"
                aria-label="Quick Build Menu"
              >
                <div className="iso-drawer-header">
                  <h3>Build in {state.city.name}</h3>
                  <button
                    type="button"
                    className="iso-icon-close"
                    aria-label="Close build menu"
                    onClick={() => {
                      setBuildDrawerOpen(false);
                      buildButtonRef.current?.focus();
                    }}
                  >
                    ×
                  </button>
                </div>
                <p className="iso-drawer-subtitle">
                  Select a building to preview its isometric footprint on the map.
                </p>
                <ul className="iso-build-list">
                  {unlockedBuildables.map((def) => {
                    const affordable = canAfford(state.inventory, def.buildCost);
                    const enoughPop =
                      def.populationRequired === 0 ||
                      observation.population.available >= def.populationRequired;
                    const canStart = affordable && enoughPop;
                    const isSelectedDef = placingBuildingDefId === def.id;

                    return (
                      <li key={def.id} className="iso-build-item">
                        <div className="iso-build-item-top">
                          <span
                            className="iso-color-swatch"
                            style={{
                              backgroundColor: def.visualHint.primaryColor,
                              borderColor: def.visualHint.accentColor,
                            }}
                            aria-hidden="true"
                          />
                          <div className="iso-build-item-info">
                            <strong>{def.name}</strong>
                            <span className="iso-build-meta">
                              {def.footprint.width}×{def.footprint.height} ·{' '}
                              {formatResourceBundle(def.buildCost)}
                              {def.populationRequired > 0 ? ` · ${def.populationRequired} pop` : ''}
                            </span>
                          </div>
                        </div>
                        <p className="iso-build-summary">{def.accessibleSummary}</p>
                        <div className="iso-build-item-actions">
                          <button
                            type="button"
                            className={`iso-btn ${isSelectedDef ? 'iso-btn--active' : 'iso-btn--primary'}`}
                            disabled={!canStart || busy}
                            onClick={() => {
                              if (isSelectedDef) {
                                onSelectPlacingBuilding(null);
                                onAnnounce(`Cancelled placing ${def.name}.`);
                              } else {
                                onSelectPlacingBuilding(def.id);
                                setBuildDrawerOpen(false);
                                setSelectedBuildingId(null);
                                onAnnounce(
                                  `Placement mode active for ${def.name}. Click a valid green tile on the map or press Enter.`,
                                );
                              }
                            }}
                          >
                            {isSelectedDef ? 'Placing…' : 'Place on Map'}
                          </button>
                          {!affordable && <span className="iso-build-warn">Need resources</span>}
                          {affordable && !enoughPop && (
                            <span className="iso-build-warn">
                              Need {def.populationRequired} free pop
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </aside>
            )}

            <button
              ref={buildButtonRef}
              type="button"
              className={`iso-btn iso-btn--build ${
                buildDrawerOpen || placingDef ? 'iso-btn--build-open' : ''
              }`}
              aria-expanded={buildDrawerOpen}
              aria-controls="iso-build-menu"
              onClick={() => {
                if (placingDef && !buildDrawerOpen) {
                  onSelectPlacingBuilding(null);
                  onAnnounce('Exited build placement mode.');
                } else {
                  setBuildDrawerOpen((prev) => !prev);
                }
              }}
            >
              <span aria-hidden="true">{placingDef ? '✕' : '⚒'}</span>
              <span>
                {placingDef
                  ? `Cancel ${placingDef.name}`
                  : buildDrawerOpen
                    ? 'Close Build'
                    : 'Build'}
              </span>
            </button>
          </div>
        )}

        <div className="iso-bottom-status" aria-hidden="true">
          <span className="iso-tile-badge">
            Tile: ({(hoveredTile ?? cursorTile).col}, {(hoveredTile ?? cursorTile).row})
          </span>
          <span className="iso-shortcut-hint">
            {readOnly
              ? 'Read-only visit · Drag to pan · Scroll or +/− to zoom · L magnifier (hold to turn off) · Click or Arrows + Enter to inspect'
              : 'Drag to pan · Scroll or +/− to zoom · L magnifier (hold to turn off) · Arrows + Enter to play'}
          </span>
        </div>
      </div>
    </section>
  );
}
