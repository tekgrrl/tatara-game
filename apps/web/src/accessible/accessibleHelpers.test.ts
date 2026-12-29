import { describe, expect, it } from 'vitest';
import { BUILDINGS, DEFAULT_GAME_DATA, ERAS, PERSONAS, TECHNOLOGIES } from '@tatara/game-data';
import { buildSemanticObservation, createStarterPlayer, executeCommand } from '@tatara/sim-core';
import type { GameDataBundle } from '../types';
import {
  buildSpatialGrid,
  canPlaceAtCoordinate,
  classifyAlertSeverity,
  countAidedBuildings,
  describeExpansionPlot,
  evaluatePlacementWithRotation,
  formatBuildingSummary,
  formatDurationCompact,
  formatDurationLong,
  formatProductionOptionYield,
  formatRotationLabel,
  getActiveProductionYieldInfo,
  getBuildingAbbreviation,
  getBuildingAidInfo,
  getGridFilterCounts,
  getNextRotation,
  getSellEligibility,
  getUnlockedGridBounds,
  getWorkshopStaffingInfo,
  groupBuildingsByStatus,
  groupTechsByEra,
  groupUnlockedBuildingsByCategory,
  indexBuildingDefs,
  matchesGridHighlightFilter,
  moveGridCursor,
  type BuildingStatusWithAid,
  type PlacedBuildingWithAid,
} from './accessibleHelpers';

const GAME_DATA: GameDataBundle = {
  eras: [...ERAS],
  buildings: [...BUILDINGS],
  technologies: [...TECHNOLOGIES],
  personas: [...PERSONAS],
};

function makeFixture(nowMs = 1_700_000_000_000) {
  const state = createStarterPlayer(
    {
      id: 'p_test',
      name: 'Founder',
      cityName: 'Hearthstone',
      controller: 'human',
      nowMs,
    },
    DEFAULT_GAME_DATA,
  );
  const observation = buildSemanticObservation(state, nowMs, DEFAULT_GAME_DATA, {
    compactActions: false,
  });
  return { state, observation, nowMs };
}

describe('accessibleHelpers', () => {
  describe('duration formatting', () => {
    it('formats long plain-language durations for screen readers', () => {
      expect(formatDurationLong(0)).toBe('Ready now');
      expect(formatDurationLong(1)).toBe('1 second');
      expect(formatDurationLong(45)).toBe('45 seconds');
      expect(formatDurationLong(300)).toBe('5 minutes');
      expect(formatDurationLong(3600)).toBe('1 hour');
      expect(formatDurationLong(5400)).toBe('1 hour 30 minutes');
      expect(formatDurationLong(86400)).toBe('24 hours');
    });

    it('formats compact durations for badges and buttons', () => {
      expect(formatDurationCompact(0)).toBe('Now');
      expect(formatDurationCompact(30)).toBe('30s');
      expect(formatDurationCompact(300)).toBe('5m');
      expect(formatDurationCompact(900)).toBe('15m');
      expect(formatDurationCompact(3600)).toBe('1h');
      expect(formatDurationCompact(5400)).toBe('1h 30m');
      expect(formatDurationCompact(7199)).toBe('1h 59m');
      expect(formatDurationCompact(86390)).toBe('23h 59m');
      expect(formatDurationCompact(86400)).toBe('24h');
    });

    it('formats building summaries cleanly without 60m minute overflow', () => {
      const { observation } = makeFixture();
      const defMap = indexBuildingDefs(GAME_DATA.buildings);
      const townHall = observation.buildings.find((b) => b.defId === 'town_hall')!;
      const summary = formatBuildingSummary(
        {
          ...townHall,
          status: 'producing',
          readyInSec: 86390,
          summary: 'Town Hall at (0,0) [4x4] — Producing (23h 60m left)',
        },
        defMap.get('town_hall'),
      );
      expect(summary).toBe('Town Hall at (0,0) [4x4] — Producing (23h 59m left)');
    });
  });

  describe('alert classification and abbreviations', () => {
    it('classifies warning, action, and info alerts accurately', () => {
      expect(classifyAlertSeverity('1 building is disconnected from the Town Hall road network.')).toBe(
        'warning',
      );
      expect(classifyAlertSeverity('Citizens are UNHAPPY (50% output).')).toBe('warning');
      expect(classifyAlertSeverity('Research Points bar is full (10/10).')).toBe('warning');
      expect(classifyAlertSeverity('2 buildings are ready to collect.')).toBe('action');
      expect(classifyAlertSeverity('1 workshop is idle.')).toBe('action');
      expect(classifyAlertSeverity('Add +20 happiness to reach Enthusiastic.')).toBe('info');
    });

    it('provides distinct short abbreviations for known buildings and fallbacks', () => {
      expect(
        getBuildingAbbreviation({ id: 'town_hall', name: 'Town Hall', category: 'town_hall' }),
      ).toBe('TH');
      expect(
        getBuildingAbbreviation({ id: 'hunter', name: 'Hunter Camp', category: 'production' }),
      ).toBe('HC');
      expect(
        getBuildingAbbreviation({ id: 'tatara_furnace', name: 'Tatara Furnace', category: 'goods' }),
      ).toBe('TF');
      expect(
        getBuildingAbbreviation({ id: 'custom_mill', name: 'Wind Mill', category: 'production' }),
      ).toBe('WM');
    });
  });

  describe('building grouping and buildable catalog', () => {
    it('groups starter buildings into idle production, in-progress, and passive', () => {
      const { observation } = makeFixture();
      const defMap = indexBuildingDefs(GAME_DATA.buildings);
      const groups = groupBuildingsByStatus(observation.buildings, defMap);

      expect(groups.idleProduction.length).toBeGreaterThanOrEqual(1);
      expect(groups.idleProduction.some((b) => b.defId === 'hunter')).toBe(true);
      expect(groups.disconnected).toHaveLength(0);
      expect(groups.inProgress.length).toBeGreaterThanOrEqual(1);
    });

    it('detects ready buildings after advancing time', () => {
      const { state, nowMs } = makeFixture();
      const laterObs = buildSemanticObservation(state, nowMs + 10 * 60 * 1000, DEFAULT_GAME_DATA);
      const defMap = indexBuildingDefs(GAME_DATA.buildings);
      const groups = groupBuildingsByStatus(laterObs.buildings, defMap);

      expect(groups.ready.length).toBeGreaterThanOrEqual(1);
      expect(groups.ready.some((b) => b.defId === 'hut')).toBe(true);
    });

    it('groups unlocked buildings by category and reports disabled reasons', () => {
      const { state, observation } = makeFixture();
      const poorState = {
        ...state,
        inventory: { coins: 5, supplies: 5, goods: {} },
      };
      const poorObs = {
        ...observation,
        population: { total: 28, used: 28, available: 0 },
      };

      const groups = groupUnlockedBuildingsByCategory(poorState, poorObs, GAME_DATA);
      const prodGroup = groups.find((g) => g.category === 'production');
      expect(prodGroup).toBeDefined();
      const hunterEntry = prodGroup!.entries.find((e) => e.def.id === 'hunter');
      expect(hunterEntry).toBeDefined();
      expect(hunterEntry!.canBuildNow).toBe(false);
      expect(hunterEntry!.disabledReasons.some((r) => r.includes('Need 50 coins'))).toBe(true);
      expect(hunterEntry!.disabledReasons.some((r) => r.includes('available population'))).toBe(
        true,
      );

      // Locked Bronze Age buildings should not be included in unlocked catalog
      const allIds = groups.flatMap((g) => g.entries.map((e) => e.def.id));
      expect(allIds).not.toContain('stilt_house');
      expect(allIds).toContain('dirt_trail');
    });

    it('keeps 0-population buildings buildable when available population is negative from Citizen Levy', () => {
      const { state, observation } = makeFixture();
      const leviedObs = {
        ...observation,
        population: { total: 28, used: 40, available: -12 },
      };

      const groups = groupUnlockedBuildingsByCategory(state, leviedObs, GAME_DATA);
      const allEntries = groups.flatMap((g) => g.entries);

      const dirtTrail = allEntries.find((e) => e.def.id === 'dirt_trail')!;
      const hut = allEntries.find((e) => e.def.id === 'hut')!;
      const obelisk = allEntries.find((e) => e.def.id === 'stone_obelisk')!;
      const hunter = allEntries.find((e) => e.def.id === 'hunter')!;

      expect(dirtTrail.hasEnoughPopulation).toBe(true);
      expect(dirtTrail.canBuildNow).toBe(true);
      expect(dirtTrail.disabledReasons).toHaveLength(0);

      expect(hut.hasEnoughPopulation).toBe(true);
      expect(hut.canBuildNow).toBe(true);
      expect(hut.disabledReasons).toHaveLength(0);

      expect(obelisk.hasEnoughPopulation).toBe(true);
      expect(obelisk.canBuildNow).toBe(true);
      expect(obelisk.disabledReasons).toHaveLength(0);

      expect(hunter.hasEnoughPopulation).toBe(false);
      expect(hunter.canBuildNow).toBe(false);
      expect(hunter.disabledReasons).toContain('Need 28 available population (have -12)');
    });

    it('evaluates sell eligibility safely for Town Hall and occupied housing', () => {
      const { observation } = makeFixture();
      const defMap = indexBuildingDefs(GAME_DATA.buildings);
      const townHall = observation.buildings.find((b) => b.defId === 'town_hall')!;
      const thSell = getSellEligibility(townHall, defMap.get('town_hall'), observation);
      expect(thSell.allowed).toBe(false);

      const hut = observation.buildings.find((b) => b.defId === 'hut')!;
      const tightObs = {
        ...observation,
        population: { total: 28, used: 28, available: 0 },
      };
      const hutSellBlocked = getSellEligibility(hut, defMap.get('hut'), tightObs);
      expect(hutSellBlocked.allowed).toBe(false);
      expect(hutSellBlocked.reason).toContain('population is currently employed');

      const ampleObs = {
        ...observation,
        population: { total: 56, used: 28, available: 28 },
      };
      const hutSellAllowed = getSellEligibility(hut, defMap.get('hut'), ampleObs);
      expect(hutSellAllowed.allowed).toBe(true);
      expect(hutSellAllowed.refundSummary).toContain('5 coins');
    });
  });

  describe('spatial grid model and keyboard navigation', () => {
    it('builds the unlocked tile bounding box and rich ARIA labels', () => {
      const { state, observation } = makeFixture();
      const bounds = getUnlockedGridBounds(state.city);
      expect(bounds).toEqual({
        minCol: 0,
        maxCol: 11,
        minRow: 0,
        maxRow: 11,
        width: 12,
        height: 12,
      });

      const grid = buildSpatialGrid(state, observation, GAME_DATA);
      expect(grid.rows).toHaveLength(12);
      expect(grid.rows[0]).toHaveLength(12);

      const hunter = observation.buildings.find((b) => b.defId === 'hunter')!;
      const hunterCell = grid.rows[hunter.row]![hunter.col]!;
      expect(hunterCell.isOrigin).toBe(true);
      expect(hunterCell.abbreviation).toBe('HC');
      expect(hunterCell.statusTag).toBe('idle');
      expect(hunterCell.ariaLabel).toContain(`Column ${hunter.col}, Row ${hunter.row}`);
      expect(hunterCell.ariaLabel).toContain('Hunter Camp');
      expect(hunterCell.ariaLabel).toContain('3 by 3');
      expect(hunterCell.ariaLabel).toContain('road-connected');
      expect(hunterCell.ariaLabel).toContain('Idle');

      // Secondary tile of multi-tile building references origin
      const subCell = grid.rows[hunter.row]![hunter.col + 1]!;
      expect(subCell.isOrigin).toBe(false);
      expect(subCell.ariaLabel).toContain(`part of 3 by 3 at Column ${hunter.col}, Row ${hunter.row}`);
    });

    it('moves cursor cleanly within bounds with arrow, Home, and End keys', () => {
      const bounds = { minCol: 0, maxCol: 7, minRow: 0, maxRow: 7, width: 8, height: 8 };

      expect(moveGridCursor({ col: 0, row: 0 }, 'ArrowUp', bounds)).toEqual({ col: 0, row: 0 });
      expect(moveGridCursor({ col: 0, row: 0 }, 'ArrowLeft', bounds)).toEqual({ col: 0, row: 0 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'ArrowRight', bounds)).toEqual({ col: 4, row: 4 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'ArrowDown', bounds)).toEqual({ col: 3, row: 5 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'Home', bounds)).toEqual({ col: 0, row: 4 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'End', bounds)).toEqual({ col: 7, row: 4 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'Home', bounds, true)).toEqual({ col: 0, row: 0 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'End', bounds, true)).toEqual({ col: 7, row: 7 });
      expect(moveGridCursor({ col: 3, row: 4 }, 'Enter', bounds)).toBeNull();
    });

    it('validates placement coordinates and formats expansion plot ranges', () => {
      const { state, observation } = makeFixture();
      const obelisk = GAME_DATA.buildings.find((b) => b.id === 'stone_obelisk')!;
      const townHall = observation.buildings.find((b) => b.defId === 'town_hall')!;

      const blocked = canPlaceAtCoordinate(
        state.city,
        observation.buildings,
        obelisk,
        townHall.col,
        townHall.row,
      );
      expect(blocked.ok).toBe(false);

      const outOfBounds = canPlaceAtCoordinate(state.city, observation.buildings, obelisk, 15, 15);
      expect(outOfBounds.ok).toBe(false);

      const desc = describeExpansionPlot({ px: 2, py: 0 }, 4);
      expect(desc.label).toBe('Plot (2, 0)');
      expect(desc.tileRange).toBe('Columns 8–11, Rows 0–3');
    });
  });

  describe('tech tree era grouping', () => {
    it('groups technologies by era with status, prerequisites, RP progress, and unlock state', () => {
      const { state, observation, nowMs } = makeFixture();
      const initialSections = groupTechsByEra(state, observation, GAME_DATA);

      expect(initialSections.map((s) => s.era.id)).toEqual([
        'stone_age',
        'bronze_age',
        'iron_age',
      ]);
      expect(initialSections[0]!.isCurrentEra).toBe(true);

      const wheel = initialSections[0]!.techs.find((t) => t.tech.id === 'wheel')!;
      expect(wheel.prereqsMet).toBe(true);
      expect(wheel.canInvestRp).toBe(true);
      expect(wheel.maxInvestableRp).toBe(3);
      expect(wheel.canUnlockNow).toBe(false);
      expect(wheel.unlocksSummary).toContain('Ancestral Memorial');
      expect(wheel.unlocksSummary).toContain('+1 City Expansion');

      const stilts = initialSections[1]!.techs.find((t) => t.tech.id === 'stilts')!;
      expect(stilts.status).toBe('locked');
      expect(stilts.prerequisites).toEqual([{ id: 'wheel', name: 'The Wheel', met: false }]);

      // Invest all 3 RP into The Wheel and check Ready to Unlock
      const investedRes = executeCommand(
        state,
        { type: 'invest_research', techId: 'wheel', points: 3 },
        nowMs,
        DEFAULT_GAME_DATA,
      );
      expect(investedRes.ok).toBe(true);
      if (!investedRes.ok) return;

      const updatedObs = buildSemanticObservation(investedRes.state, nowMs, DEFAULT_GAME_DATA);
      const updatedSections = groupTechsByEra(investedRes.state, updatedObs, GAME_DATA);
      const wheelReady = updatedSections[0]!.techs.find((t) => t.tech.id === 'wheel')!;
      expect(wheelReady.status).toBe('ready_to_unlock');
      expect(wheelReady.progressPercent).toBe(100);
      expect(wheelReady.canUnlockNow).toBe(true);
    });
  });

  describe('motivated and polished aid semantics', () => {
    it('formats motivated and polished aid info, summaries, counts, and ARIA cell labels', () => {
      const { state, observation, nowMs } = makeFixture();
      const defMap = indexBuildingDefs(GAME_DATA.buildings);
      const hutSummary = observation.buildings.find((b) => b.defId === 'hut')!;
      const obeliskSummary = observation.buildings.find((b) => b.defId === 'stone_obelisk')!;
      const polishUntil = nowMs + 11 * 3600 * 1000 + 55 * 60 * 1000;

      const aidedState = {
        ...state,
        city: {
          ...state.city,
          buildings: state.city.buildings.map((b) => {
            if (b.instanceId === hutSummary.instanceId) {
              return { ...b, motivatedBy: 'Kenji' } as PlacedBuildingWithAid;
            }
            if (b.instanceId === obeliskSummary.instanceId) {
              return { ...b, polishedUntilMs: polishUntil } as PlacedBuildingWithAid;
            }
            return b;
          }),
        },
      };

      const aidedObs = {
        ...observation,
        buildings: observation.buildings.map((b) => {
          if (b.instanceId === hutSummary.instanceId) {
            return { ...b, motivated: true } as BuildingStatusWithAid;
          }
          if (b.instanceId === obeliskSummary.instanceId) {
            return { ...b, polishedUntilMs: polishUntil } as BuildingStatusWithAid;
          }
          return b;
        }),
      };

      const motInfo = getBuildingAidInfo(
        aidedObs.buildings.find((b) => b.instanceId === hutSummary.instanceId) as BuildingStatusWithAid,
        aidedState.city.buildings.find((b) => b.instanceId === hutSummary.instanceId) as PlacedBuildingWithAid,
        nowMs,
      );
      expect(motInfo.isMotivated).toBe(true);
      expect(motInfo.motivatedBy).toBe('Kenji');
      expect(motInfo.badgeLabel).toBe('★ Motivated 2x');
      expect(motInfo.ariaPhrase).toBe('Motivated 2x output by Kenji');
      expect(motInfo.gridMarker).toBe('★');

      const polInfo = getBuildingAidInfo(
        aidedObs.buildings.find((b) => b.instanceId === obeliskSummary.instanceId) as BuildingStatusWithAid,
        aidedState.city.buildings.find((b) => b.instanceId === obeliskSummary.instanceId) as PlacedBuildingWithAid,
        nowMs,
      );
      expect(polInfo.isPolished).toBe(true);
      expect(polInfo.badgeLabel).toBe('✦ Polished 2x (11h 55m left)');
      expect(polInfo.ariaPhrase).toBe('Polished 2x happiness, 11 hours 55 minutes left');
      expect(polInfo.gridMarker).toBe('✦');

      // Expired polish should not count as active
      const expiredPolInfo = getBuildingAidInfo(
        { ...obeliskSummary, polishedUntilMs: nowMs - 1000 } as BuildingStatusWithAid,
        null,
        nowMs,
      );
      expect(expiredPolInfo.isPolished).toBe(false);
      expect(expiredPolInfo.badgeLabel).toBeNull();

      // City aid counts
      expect(countAidedBuildings(aidedState, aidedObs)).toEqual({
        motivatedCount: 1,
        polishedCount: 1,
        totalAided: 2,
      });

      // Summary and Spatial Grid ARIA labels include Motivated / Polished details
      const motSummaryText = formatBuildingSummary(
        aidedObs.buildings.find((b) => b.instanceId === hutSummary.instanceId) as BuildingStatusWithAid,
        defMap.get('hut'),
        aidedState.city.buildings.find((b) => b.instanceId === hutSummary.instanceId) as PlacedBuildingWithAid,
        nowMs,
      );
      expect(motSummaryText).toContain('[Motivated 2x output by Kenji]');

      const grid = buildSpatialGrid(aidedState, aidedObs, GAME_DATA);
      const hutCell = grid.rows[hutSummary.row]![hutSummary.col]!;
      expect(hutCell.aid.gridMarker).toBe('★');
      expect(hutCell.ariaLabel).toContain('Motivated 2x output by Kenji');

      const obeliskCell = grid.rows[obeliskSummary.row]![obeliskSummary.col]!;
      expect(obeliskCell.aid.gridMarker).toBe('✦');
      expect(obeliskCell.ariaLabel).toContain('Polished 2x happiness, 11 hours 55 minutes left');
    });
  });

  describe('rotatable buildings and entrance-to-road connectivity', () => {
    it('cycles rotations and formats readable orientation labels', () => {
      expect(getNextRotation(0)).toBe(90);
      expect(getNextRotation(90)).toBe(180);
      expect(getNextRotation(180)).toBe(270);
      expect(getNextRotation(270)).toBe(0);
      expect(formatRotationLabel(0)).toBe('0° South');
      expect(formatRotationLabel(90)).toBe('90° West');
      expect(formatRotationLabel(180)).toBe('180° North');
      expect(formatRotationLabel(270)).toBe('270° East');
    });

    it('occupies rotated non-square footprints and surfaces entrance facing in ARIA labels', () => {
      const { state, observation, nowMs } = makeFixture();
      const defMap = indexBuildingDefs(GAME_DATA.buildings);

      // Starter Hunter Camp is rotated 90° (facing West onto col=4 Dirt Trail)
      const hunter = observation.buildings.find((b) => b.defId === 'hunter')!;
      const starterGrid = buildSpatialGrid(state, observation, GAME_DATA);
      const hunterOrigin = starterGrid.rows[hunter.row]![hunter.col]!;
      expect(hunterOrigin.rotation).toBe(90);
      expect(hunterOrigin.entranceFacing).toBe('W');
      expect(hunterOrigin.ariaLabel).toContain('entrance facing West');

      const hunterSummary = formatBuildingSummary(hunter, defMap.get('hunter'), null, nowMs);
      expect(hunterSummary).toContain('entrance facing West');

      // Add a 4x3 Pottery Kiln rotated 90° -> occupies 3 columns x 4 rows at (8, 0)
      const potteryState = {
        ...state,
        city: {
          ...state.city,
          buildings: [
            ...state.city.buildings,
            {
              instanceId: 'b_pottery_rot',
              defId: 'pottery',
              col: 8,
              row: 0,
              rotation: 90 as const,
              placedAtMs: nowMs,
              constructionCompletesAtMs: nowMs,
              lastCollectedAtMs: nowMs,
              activeProduction: null,
            },
          ],
        },
      };
      const potteryObs = buildSemanticObservation(potteryState, nowMs, DEFAULT_GAME_DATA);
      const grid = buildSpatialGrid(potteryState, potteryObs, GAME_DATA);

      // Width is 3 (cols 8..10), height is 4 (rows 0..3)
      expect(grid.rows[3]![8]!.building?.instanceId).toBe('b_pottery_rot');
      expect(grid.rows[3]![10]!.building?.instanceId).toBe('b_pottery_rot');
      expect(grid.rows[0]![11]!.building).toBeNull();
      expect(grid.rows[0]![8]!.ariaLabel).toContain('3 by 4');
      expect(grid.rows[0]![8]!.ariaLabel).toContain('entrance facing West');

      // Verify entrance tile is marked at (col=8, row=2) for 4x3 rotated 90°
      expect(grid.rows[2]![8]!.isEntranceTile).toBe(true);
      expect(grid.rows[2]![8]!.ariaLabel).toContain('entrance tile facing West');
    });

    it('evaluates live entrance-to-road connectivity across rotations when placing on a grid cell', () => {
      const { state, observation } = makeFixture();
      const hutDef = GAME_DATA.buildings.find((b) => b.id === 'hut')!;

      // Place a 2x2 Hut at (2, 5) — row=4 has Dirt Trail from col 0..4 and col=4 has Dirt Trail at row 5.
      // At (2,5): footprint cols 2..3, rows 5..6.
      // Facing South (0°): entrance tile is (3, 6), roadCheckTile is (3, 7) -> empty land (not connected).
      // Facing North (180°): entrance tile is (2, 5), roadCheckTile is (2, 4) -> connected road!
      const evalSouth = evaluatePlacementWithRotation(
        state.city,
        observation.buildings,
        hutDef,
        2,
        5,
        0,
      );
      expect(evalSouth.canPlace).toBe(true);
      expect(evalSouth.entranceConnected).toBe(false);
      expect(evalSouth.entranceFeedback).toContain('faces South');
      expect(evalSouth.entranceFeedback).toContain('rotate to connect');
      expect(evalSouth.connectedRotations).toContain(180);

      const evalNorth = evaluatePlacementWithRotation(
        state.city,
        observation.buildings,
        hutDef,
        2,
        5,
        180,
      );
      expect(evalNorth.canPlace).toBe(true);
      expect(evalNorth.entranceConnected).toBe(true);
      expect(evalNorth.entranceFeedback).toContain('faces North onto connected road — Active!');
    });
  });

  describe('FoE-style town overview highlight filters and multi-tile block geometry', () => {
    it('computes accurate building filter counts and cell highlight matches', () => {
      const { state, observation } = makeFixture();
      const defMap = indexBuildingDefs(GAME_DATA.buildings);
      const counts = getGridFilterCounts(observation.buildings, defMap);

      expect(counts.all).toBe(observation.buildings.length);
      expect(counts.residential).toBe(2);
      expect(counts.production).toBe(1);
      expect(counts.idle).toBe(1);
      expect(counts.cultural_deco).toBe(2);
      expect(counts.road).toBeGreaterThanOrEqual(10);
      expect(counts.disconnected).toBe(0);

      const grid = buildSpatialGrid(state, observation, GAME_DATA);
      const hunter = observation.buildings.find((b) => b.defId === 'hunter')!;
      const hut = observation.buildings.find((b) => b.defId === 'hut')!;
      const obelisk = observation.buildings.find((b) => b.defId === 'stone_obelisk')!;
      const hunterCell = grid.rows[hunter.row]![hunter.col]!;
      const hutCell = grid.rows[hut.row]![hut.col]!;
      const obeliskCell = grid.rows[obelisk.row]![obelisk.col]!;
      const emptyCell = grid.rows[11]![11]!;

      expect(matchesGridHighlightFilter(hunterCell, 'production')).toBe(true);
      expect(matchesGridHighlightFilter(hunterCell, 'idle')).toBe(true);
      expect(matchesGridHighlightFilter(hunterCell, 'residential')).toBe(false);

      expect(matchesGridHighlightFilter(hutCell, 'residential')).toBe(true);
      expect(matchesGridHighlightFilter(hutCell, 'production')).toBe(false);

      expect(matchesGridHighlightFilter(obeliskCell, 'cultural_deco')).toBe(true);
      expect(matchesGridHighlightFilter(emptyCell, 'production')).toBe(false);
      expect(matchesGridHighlightFilter(emptyCell, 'all')).toBe(true);
    });

    it('computes multi-tile building perimeter edges, single label tile, and doorway arrow', () => {
      const { state, observation } = makeFixture();
      const grid = buildSpatialGrid(state, observation, GAME_DATA);

      // Town Hall is 4x4 at (0,0)..(3,3)
      const thTopLeft = grid.rows[0]![0]!;
      expect(thTopLeft.edges).toEqual({ top: true, right: false, bottom: false, left: true });
      const thInterior = grid.rows[1]![1]!;
      expect(thInterior.edges).toEqual({ top: false, right: false, bottom: false, left: false });
      expect(thInterior.isLabelTile).toBe(true);
      expect(thTopLeft.isLabelTile).toBe(false);

      // Starter Hunter Camp is 3x3 at (5,4) rotated 90° -> entrance tile at (5,5) facing West ('◀')
      const hunterEntrance = grid.rows[5]![5]!;
      expect(hunterEntrance.isEntranceTile).toBe(true);
      expect(hunterEntrance.entranceArrow).toBe('◀');
    });
  });

  describe('workshop levy understaffing and effective yield formatting', () => {
    it('detects understaffed workshops and formats effective vs base supply yields', () => {
      const { state, observation, nowMs } = makeFixture();
      const hunterDef = GAME_DATA.buildings.find((b) => b.id === 'hunter')!;
      const deerTrack = hunterDef.productionOptions![0]!;

      const understaffedObs = {
        ...observation,
        population: { total: 28, used: 43, available: -15, levied: 15, staffingMultiplier: 0.5 },
        happiness: { ...observation.happiness, productivityMultiplier: 1.0 },
      };

      const info = getWorkshopStaffingInfo(understaffedObs, 'production');
      expect(info.isUnderstaffed).toBe(true);
      expect(info.staffingPct).toBe(50);
      expect(info.draftedCount).toBe(15);
      expect(info.calloutText).toBe('⚠ Understaffed: 50% supply output (15 workers levied)');

      // Non-production buildings should not show workshop understaffing warning
      expect(getWorkshopStaffingInfo(understaffedObs, 'residential').isUnderstaffed).toBe(false);

      // Base +7 supplies * 1.0 happiness * 0.5 staffing = +4 supplies (base +7)
      expect(formatProductionOptionYield(deerTrack, hunterDef, understaffedObs, false)).toBe(
        '+4 supplies (base +7)',
      );

      // Enthusiastic (1.2x) + 0.5 staffing + Motivated (2x): 7 * 1.2 * 0.5 * 2 = 8.4 -> +8 supplies (base +7)
      const enthusiasticObs = {
        ...understaffedObs,
        happiness: { ...understaffedObs.happiness, productivityMultiplier: 1.2 },
      };
      expect(formatProductionOptionYield(deerTrack, hunterDef, enthusiasticObs, true)).toBe(
        '+8 supplies (base +7)',
      );

      // Active production lookup
      const hunterPlaced = state.city.buildings.find((b) => b.defId === 'hunter')!;
      const activeHunter = {
        ...hunterPlaced,
        activeProduction: {
          optionId: deerTrack.id,
          startedAtMs: nowMs,
          completesAtMs: nowMs + deerTrack.durationSec * 1000,
        },
      };
      const activeInfo = getActiveProductionYieldInfo(
        activeHunter,
        hunterDef,
        understaffedObs,
        false,
      );
      expect(activeInfo).toEqual({
        optionName: deerTrack.name,
        yieldText: '+4 supplies (base +7)',
      });
    });
  });
});
