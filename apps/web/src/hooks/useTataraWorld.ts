import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AutoBattleForecast,
  AutoBattleReport,
  BattleAction,
  BattleState,
  CampaignSectorStatus,
  EraId,
  GameCommand,
  GoodsId,
  Guild,
  PlacementCandidate,
  PlayerState,
  SemanticObservation,
  UnitType,
  WonderDef,
  WonderInstance,
} from '@tatara/contracts';
import { playEraAdvanceFanfare } from '../audio/fanfare';
import type { EraCelebrationData } from '../components/EraAdvanceModal';
import {
  acceptTradeOfferRequest,
  aidNeighborRequest,
  autoResolveBattleRequest,
  battleActionRequest,
  buildWonderRequest,
  cancelTradeOfferRequest,
  contributeWonderRequest,
  createGuildRequest,
  createTradeOfferRequest,
  executePlayerCommand,
  fetchCampaign,
  fetchFeed,
  fetchGameData,
  fetchGuilds,
  fetchLeaderboard,
  fetchNeighbors,
  fetchObservation,
  fetchPlacementCandidates as apiFetchPlacementCandidates,
  fetchPlayerState,
  fetchTelemetry,
  fetchTrades,
  fetchVisitCity,
  fetchWonders,
  forecastBattleRequest,
  joinGuildRequest,
  leaveGuildRequest,
  postGuildMessageRequest,
  retreatBattleRequest,
  runAutoBattleRequest,
  startBattleRequest,
  tickWorld,
} from '../api';
import type {
  FeedEvent,
  GameDataBundle,
  LeaderboardEntry,
  NeighborInfo,
  SweepReport,
  TelemetryResponse,
  TradeOffer,
  VisitCityResponse,
  WorldRecord,
} from '../types';

export interface UseTataraWorldOptions {
  worldId?: string;
  pollIntervalMs?: number;
  soundEnabled?: boolean;
  onAnnounce?: (message: string) => void;
}

export interface UseTataraWorldResult {
  loading: boolean;
  busy: boolean;
  error: string | null;
  actionError: string | null;
  clearActionError: () => void;
  world: WorldRecord | null;
  playerId: string | null;
  gameData: GameDataBundle | null;
  state: PlayerState | null;
  observation: SemanticObservation | null;
  nowMs: number | null;
  nextRpInSec: number | null;
  leaderboard: LeaderboardEntry[];
  neighbors: NeighborInfo[];
  trades: TradeOffer[];
  guilds: Guild[];
  wonders: WonderInstance[];
  wonderDefs: WonderDef[];
  campaignSectors: CampaignSectorStatus[];
  activeBattle: BattleState | null;
  lastAutoBattleReport: AutoBattleReport | null;
  eraCelebration: EraCelebrationData | null;
  dismissEraCelebration: () => void;
  visitingCity: VisitCityResponse | null;
  feed: FeedEvent[];
  telemetry: TelemetryResponse | null;
  lastTickReport: SweepReport | null;
  refreshAll: () => Promise<void>;
  executeCommand: (command: GameCommand) => Promise<void>;
  fetchPlacementCandidates: (defId: string) => Promise<PlacementCandidate[]>;
  devTick: (advanceMinutes?: number) => Promise<void>;
  visitNeighbor: (targetPlayerId: string) => Promise<boolean>;
  returnHome: () => void;
  aidNeighbor: (toPlayerId: string) => Promise<void>;
  createTrade: (
    offerGood: GoodsId,
    offerAmount: number,
    requestGood: GoodsId,
    requestAmount: number,
  ) => Promise<boolean>;
  acceptTrade: (tradeId: string) => Promise<void>;
  cancelTrade: (tradeId: string) => Promise<void>;
  createGuild: (name: string, motto?: string) => Promise<boolean>;
  joinGuild: (guildId: string) => Promise<void>;
  leaveGuild: (guildId: string) => Promise<void>;
  postGuildMessage: (guildId: string, body: string) => Promise<boolean>;
  buildWonder: (defId: string) => Promise<boolean>;
  contributeWonder: (wonderId: string, points: number) => Promise<void>;
  levyUnit: (unitType: UnitType) => Promise<void>;
  dismissUnit: (index: number) => Promise<void>;
  fetchBattleForecast: (sectorId: string) => Promise<AutoBattleForecast>;
  runAutoBattle: (sectorId: string) => Promise<void>;
  clearAutoBattleReport: () => void;
  startBattle: (sectorId: string) => Promise<void>;
  executeBattleAction: (battleId: string, action: BattleAction) => Promise<void>;
  autoResolveBattle: (battleId: string) => Promise<void>;
  retreatBattle: (battleId: string) => Promise<void>;
  clearBattle: () => void;
}

function selectHumanPlayer(entries: LeaderboardEntry[]): LeaderboardEntry | undefined {
  return (
    entries.find((p) => p.controller === 'human' && p.name.toLowerCase() === 'founder') ??
    entries.find((p) => p.controller === 'human') ??
    entries[0]
  );
}

function formatGoodLabel(good: string): string {
  return good
    .split('_')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

export function useTataraWorld(options: UseTataraWorldOptions = {}): UseTataraWorldResult {
  const worldId = options.worldId ?? 'default';
  const pollIntervalMs = options.pollIntervalMs ?? 15_000;
  const onAnnounceRef = useRef(options.onAnnounce);
  onAnnounceRef.current = options.onAnnounce;
  const soundEnabledRef = useRef(options.soundEnabled ?? true);
  soundEnabledRef.current = options.soundEnabled ?? true;

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [world, setWorld] = useState<WorldRecord | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [gameData, setGameData] = useState<GameDataBundle | null>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [observation, setObservation] = useState<SemanticObservation | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [nextRpInSec, setNextRpInSec] = useState<number | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [neighbors, setNeighbors] = useState<NeighborInfo[]>([]);
  const [trades, setTrades] = useState<TradeOffer[]>([]);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [wonders, setWonders] = useState<WonderInstance[]>([]);
  const [wonderDefs, setWonderDefs] = useState<WonderDef[]>([]);
  const [campaignSectors, setCampaignSectors] = useState<CampaignSectorStatus[]>([]);
  const [activeBattle, setActiveBattle] = useState<BattleState | null>(null);
  const [lastAutoBattleReport, setLastAutoBattleReport] = useState<AutoBattleReport | null>(null);
  const [eraCelebration, setEraCelebration] = useState<EraCelebrationData | null>(null);
  const [visitingCity, setVisitingCity] = useState<VisitCityResponse | null>(null);
  const [feed, setFeed] = useState<FeedEvent[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryResponse | null>(null);
  const [lastTickReport, setLastTickReport] = useState<SweepReport | null>(null);

  const busyRef = useRef(false);
  busyRef.current = busy;
  const playerIdRef = useRef<string | null>(null);
  playerIdRef.current = playerId;
  const visitingIdRef = useRef<string | null>(null);
  visitingIdRef.current = visitingCity?.player.id ?? null;

  const announce = useCallback((message: string) => {
    onAnnounceRef.current?.(message);
  }, []);

  const loadSnapshot = useCallback(
    async (opts: { silent?: boolean; existingPlayerId?: string | null } = {}) => {
      if (!opts.silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const [dataRes, lbRes, feedRes, telRes, tradesRes, guildsRes, wondersRes] =
          await Promise.all([
            gameData ? Promise.resolve(gameData) : fetchGameData(),
            fetchLeaderboard(worldId),
            fetchFeed(worldId, 50),
            fetchTelemetry(worldId, 50),
            fetchTrades(worldId),
            fetchGuilds(worldId),
            fetchWonders(worldId),
          ]);

        const chosen =
          (opts.existingPlayerId
            ? lbRes.leaderboard.find((p) => p.playerId === opts.existingPlayerId)
            : undefined) ?? selectHumanPlayer(lbRes.leaderboard);

        if (!chosen) {
          throw new Error('No players found in the default Tatara world.');
        }

        const visitingTargetId = visitingIdRef.current;
        const [stateRes, obsRes, neighborsRes, campaignRes, visitRes] = await Promise.all([
          fetchPlayerState(chosen.playerId),
          fetchObservation(chosen.playerId, { compact: false }),
          fetchNeighbors(worldId, chosen.playerId),
          fetchCampaign(worldId, chosen.playerId),
          visitingTargetId ? fetchVisitCity(visitingTargetId) : Promise.resolve(null),
        ]);

        setGameData(dataRes);
        setWorld(lbRes.world);
        setLeaderboard(lbRes.leaderboard);
        setFeed(feedRes.events);
        setTelemetry(telRes);
        setTrades(tradesRes.offers);
        setGuilds(guildsRes.guilds);
        setWonders(wondersRes.wonders);
        setWonderDefs(wondersRes.wonderDefs);
        setNeighbors(neighborsRes.neighbors);
        setCampaignSectors(campaignRes.sectors);
        setActiveBattle((prev) => {
          if (campaignRes.activeBattle) return campaignRes.activeBattle;
          // Preserve finished victory/defeat/retreated summary until user closes it
          return prev && prev.status !== 'active' ? prev : null;
        });
        setPlayerId(chosen.playerId);
        setState(stateRes.state);
        setNowMs(stateRes.nowMs);
        setNextRpInSec(stateRes.nextRpInSec);
        setObservation(obsRes.observation);
        if (visitRes) {
          setVisitingCity(visitRes);
        }
        setError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load Tatara world.';
        if (!opts.silent) {
          setError(message);
          announce(`Error loading world: ${message}`);
        }
      } finally {
        if (!opts.silent) {
          setLoading(false);
        }
      }
    },
    [announce, gameData, worldId],
  );

  // Initial load on mount
  useEffect(() => {
    void loadSnapshot({ silent: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worldId]);

  // Background refresh polling
  useEffect(() => {
    if (pollIntervalMs <= 0) return;
    const id = window.setInterval(() => {
      if (!busyRef.current && playerIdRef.current) {
        void loadSnapshot({ silent: true, existingPlayerId: playerIdRef.current });
      }
    }, pollIntervalMs);
    return () => window.clearInterval(id);
  }, [loadSnapshot, pollIntervalMs]);

  const refreshAll = useCallback(async () => {
    await loadSnapshot({ silent: false, existingPlayerId: playerIdRef.current });
  }, [loadSnapshot]);

  const syncAfterMutation = useCallback(
    async (pid: string) => {
      const visitingTargetId = visitingIdRef.current;
      const [
        stateRes,
        obsRes,
        lbRes,
        feedRes,
        telRes,
        neighborsRes,
        tradesRes,
        guildsRes,
        wondersRes,
        campaignRes,
        visitRes,
      ] = await Promise.all([
        fetchPlayerState(pid),
        fetchObservation(pid, { compact: false }),
        fetchLeaderboard(worldId),
        fetchFeed(worldId, 50),
        fetchTelemetry(worldId, 50),
        fetchNeighbors(worldId, pid),
        fetchTrades(worldId),
        fetchGuilds(worldId),
        fetchWonders(worldId),
        fetchCampaign(worldId, pid),
        visitingTargetId ? fetchVisitCity(visitingTargetId) : Promise.resolve(null),
      ]);
      setState(stateRes.state);
      setNowMs(stateRes.nowMs);
      setNextRpInSec(stateRes.nextRpInSec);
      setObservation(obsRes.observation);
      setWorld(lbRes.world);
      setLeaderboard(lbRes.leaderboard);
      setFeed(feedRes.events);
      setTelemetry(telRes);
      setNeighbors(neighborsRes.neighbors);
      setTrades(tradesRes.offers);
      setGuilds(guildsRes.guilds);
      setWonders(wondersRes.wonders);
      setWonderDefs(wondersRes.wonderDefs);
      setCampaignSectors(campaignRes.sectors);
      setActiveBattle((prev) => {
        if (campaignRes.activeBattle) return campaignRes.activeBattle;
        return prev && prev.status !== 'active' ? prev : null;
      });
      if (visitRes) {
        setVisitingCity(visitRes);
      }
    },
    [worldId],
  );

  const executeCommand = useCallback(
    async (command: GameCommand) => {
      const pid = playerIdRef.current;
      if (!pid) {
        const msg = 'No active player loaded.';
        setActionError(msg);
        announce(msg);
        return;
      }

      setBusy(true);
      setActionError(null);
      try {
        const res = await executePlayerCommand(pid, command);
        setState(res.state);
        setObservation(res.observation);

        if (res.events.length > 0) {
          const summary = res.events.map((ev) => ev.summary).join(' ');
          announce(summary);

          const eraEvent = res.events.find((ev) => ev.type === 'era_advanced');
          if (eraEvent) {
            const techEvent = res.events.find((ev) => ev.type === 'tech_unlocked');
            const fromEra = (eraEvent.payload.fromEra as EraId | undefined) ?? 'stone_age';
            const toEra = (eraEvent.payload.toEra as EraId | undefined) ?? res.state.era;
            const techId =
              typeof techEvent?.payload.techId === 'string'
                ? techEvent.payload.techId
                : undefined;
            const unlockedBuildingIds = Array.isArray(techEvent?.payload.unlocksBuildings)
              ? techEvent.payload.unlocksBuildings.map(String)
              : [];
            const grantsExpansions =
              typeof techEvent?.payload.grantsExpansions === 'number'
                ? techEvent.payload.grantsExpansions
                : 0;

            setEraCelebration({
              id: eraEvent.id,
              fromEra,
              toEra,
              techId,
              unlockedBuildingIds,
              grantsExpansions,
            });
            if (soundEnabledRef.current) {
              playEraAdvanceFanfare();
            }
          }
        } else {
          announce(`Executed ${command.type.replaceAll('_', ' ')}.`);
        }

        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Command failed.';
        setActionError(message);
        announce(`Action failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation],
  );

  const fetchPlacementCandidates = useCallback(async (defId: string) => {
    const pid = playerIdRef.current;
    if (!pid) return [];
    const res = await apiFetchPlacementCandidates(pid, defId, 8);
    return res.candidates;
  }, []);

  const devTick = useCallback(
    async (advanceMinutes = 60) => {
      const pid = playerIdRef.current;
      setBusy(true);
      setActionError(null);
      try {
        const res = await tickWorld(worldId, {
          advanceMinutes,
          forceAll: true,
          maxActionsPerTurn: 4,
          fallbackToUtilityAI: true,
        });
        setLastTickReport(res.report);
        if (pid) {
          await syncAfterMutation(pid);
        } else {
          await loadSnapshot({ silent: false });
        }
        announce(
          `Advanced world by ${advanceMinutes} minutes. ${res.report.playersProcessed} neighbors acted (${res.report.actionsExecuted} actions, ${res.report.eventsEmitted} events).`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'World tick failed.';
        setActionError(message);
        announce(`World tick failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, loadSnapshot, syncAfterMutation, worldId],
  );

  const visitNeighbor = useCallback(
    async (targetPlayerId: string): Promise<boolean> => {
      if (targetPlayerId === playerIdRef.current) {
        setVisitingCity(null);
        return true;
      }
      setBusy(true);
      setActionError(null);
      try {
        const visitRes = await fetchVisitCity(targetPlayerId);
        setVisitingCity(visitRes);
        announce(
          `Now visiting ${visitRes.player.cityName} (${visitRes.player.eraName}), led by ${visitRes.player.name}. Read-only mode.`,
        );
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to visit neighbor city.';
        setActionError(message);
        announce(`Visit failed: ${message}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [announce],
  );

  const returnHome = useCallback(() => {
    setVisitingCity(null);
    announce(
      observation ? `Returned to your city, ${observation.cityName}.` : 'Returned to your city.',
    );
  }, [announce, observation]);

  const aidNeighbor = useCallback(
    async (toPlayerId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await aidNeighborRequest(worldId, pid, toPlayerId);
        setObservation(res.observation);

        const targetName =
          neighbors.find((n) => n.playerId === toPlayerId)?.name ??
          leaderboard.find((l) => l.playerId === toPlayerId)?.name ??
          'neighbor';

        const actionPhrase =
          res.aidType === 'motivate' && res.targetBuildingName
            ? `Motivated ${res.targetBuildingName} (2x output)`
            : res.aidType === 'polish' && res.targetBuildingName
              ? `Polished ${res.targetBuildingName} (2x happiness)`
              : `Aided ${targetName}`;
        const dialoguePart = res.dialogue ? ` ${targetName} says: "${res.dialogue}"` : '';
        announce(
          `${actionPhrase} for ${targetName} and earned +${res.rewardCoins} coins.${dialoguePart}`,
        );

        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to aid neighbor.';
        setActionError(message);
        announce(`Aid failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, leaderboard, neighbors, syncAfterMutation, worldId],
  );

  const createTrade = useCallback(
    async (
      offerGood: GoodsId,
      offerAmount: number,
      requestGood: GoodsId,
      requestAmount: number,
    ): Promise<boolean> => {
      const pid = playerIdRef.current;
      if (!pid) return false;
      setBusy(true);
      setActionError(null);
      try {
        const res = await createTradeOfferRequest(worldId, {
          creatorPlayerId: pid,
          offerGood,
          offerAmount,
          requestGood,
          requestAmount,
        });
        setObservation(res.observation);
        announce(
          `Posted trade offer: ${offerAmount} ${formatGoodLabel(offerGood)} for ${requestAmount} ${formatGoodLabel(requestGood)}.`,
        );
        await syncAfterMutation(pid);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to create trade offer.';
        setActionError(message);
        announce(`Trade offer failed: ${message}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const acceptTrade = useCallback(
    async (tradeId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await acceptTradeOfferRequest(worldId, tradeId, pid);
        setObservation(res.observation);
        announce(
          `Accepted trade from ${res.offer.creatorName}: received ${res.offer.offerAmount} ${formatGoodLabel(res.offer.offerGood)} for ${res.offer.requestAmount} ${formatGoodLabel(res.offer.requestGood)}.`,
        );
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to accept trade offer.';
        setActionError(message);
        announce(`Accept trade failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const cancelTrade = useCallback(
    async (tradeId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await cancelTradeOfferRequest(worldId, tradeId, pid);
        setObservation(res.observation);
        announce(
          `Cancelled trade offer and refunded ${res.offer.offerAmount} ${formatGoodLabel(res.offer.offerGood)}.`,
        );
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to cancel trade offer.';
        setActionError(message);
        announce(`Cancel trade failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  /* === Phase 5: Guilds === */

  const createGuild = useCallback(
    async (name: string, motto?: string): Promise<boolean> => {
      const pid = playerIdRef.current;
      if (!pid) return false;
      setBusy(true);
      setActionError(null);
      try {
        const res = await createGuildRequest(worldId, {
          founderPlayerId: pid,
          name: name.trim(),
          motto: motto?.trim() || undefined,
        });
        announce(`Founded guild "${res.guild.name}". You now earn +${res.guild.aidBonusPct}% Neighbor Aid coins.`);
        await syncAfterMutation(pid);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to create guild.';
        setActionError(message);
        announce(`Create guild failed: ${message}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const joinGuild = useCallback(
    async (guildId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await joinGuildRequest(worldId, guildId, pid);
        announce(`Joined guild "${res.guild.name}". Guild perk active: +${res.guild.aidBonusPct}% Neighbor Aid coins.`);
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to join guild.';
        setActionError(message);
        announce(`Join guild failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const leaveGuild = useCallback(
    async (guildId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await leaveGuildRequest(worldId, guildId, pid);
        announce(res.disbanded ? 'Left and disbanded the guild.' : 'Left the guild.');
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to leave guild.';
        setActionError(message);
        announce(`Leave guild failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const postGuildMessage = useCallback(
    async (guildId: string, body: string): Promise<boolean> => {
      const pid = playerIdRef.current;
      if (!pid) return false;
      setBusy(true);
      setActionError(null);
      try {
        await postGuildMessageRequest(worldId, guildId, pid, body.trim());
        announce('Posted message to Guild Chat.');
        await syncAfterMutation(pid);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to post guild message.';
        setActionError(message);
        announce(`Guild chat failed: ${message}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  /* === Phase 5: Cooperative Wonders === */

  const buildWonder = useCallback(
    async (defId: string): Promise<boolean> => {
      const pid = playerIdRef.current;
      if (!pid) return false;
      setBusy(true);
      setActionError(null);
      try {
        const res = await buildWonderRequest(worldId, pid, defId);
        setObservation(res.observation);
        announce(`Constructed ${res.wonder.name} (Level ${res.wonder.level}). Neighbors and guildmates can now contribute Research Points.`);
        await syncAfterMutation(pid);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to construct Wonder.';
        setActionError(message);
        announce(`Construct Wonder failed: ${message}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const contributeWonder = useCallback(
    async (wonderId: string, points: number) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await contributeWonderRequest(worldId, wonderId, pid, points);
        setObservation(res.observation);
        const levelMsg = res.leveledUp
          ? ` ${res.wonder.name} reached Level ${res.newLevel}!`
          : ` Progress: ${res.wonder.investedRp}/${res.wonder.requiredRp} RP.`;
        const dialogueMsg = res.dialogue ? ` "${res.dialogue}"` : '';
        announce(
          `Contributed ${res.spentPoints} RP to ${res.wonder.ownerName}'s ${res.wonder.name}.${levelMsg}${dialogueMsg}`,
        );
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to contribute to Wonder.';
        setActionError(message);
        announce(`Wonder contribution failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  /* === Phase 5+: Citizen Levy Squads, Forecast & Up-Front Auto-Battle === */

  const levyUnit = useCallback(
    async (unitType: UnitType) => {
      await executeCommand({ type: 'levy_unit', unitType });
    },
    [executeCommand],
  );

  const dismissUnit = useCallback(
    async (index: number) => {
      await executeCommand({ type: 'dismiss_unit', index });
    },
    [executeCommand],
  );

  const fetchBattleForecast = useCallback(
    async (sectorId: string): Promise<AutoBattleForecast> => {
      const pid = playerIdRef.current;
      if (!pid) {
        throw new Error('No active player loaded.');
      }
      const res = await forecastBattleRequest(worldId, pid, sectorId);
      return res.forecast;
    },
    [worldId],
  );

  const runAutoBattle = useCallback(
    async (sectorId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await runAutoBattleRequest(worldId, pid, sectorId);
        setLastAutoBattleReport(res.report);
        setState(res.state);
        setObservation(res.observation);
        setCampaignSectors(res.sectors);
        const survived = res.report.playerSurvivors.length;
        const fallen = res.report.playerCasualties.length;
        announce(
          res.report.outcome === 'victory'
            ? `Auto-battle victory at ${res.report.sectorName}! ${survived} of ${res.report.playerInitialCount} units survived (${fallen} fallen).${res.report.rewardsGranted ? ' Rewards claimed.' : ' No rewards: this sector paid out in the last 24 hours.'}`
            : `Auto-battle defeat at ${res.report.sectorName}. ${survived} survived, ${fallen} fallen.`,
        );
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Auto-battle failed.';
        setActionError(message);
        announce(`Auto-battle failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const clearAutoBattleReport = useCallback(() => {
    setLastAutoBattleReport(null);
    announce('Returned to the Campaign Map.');
  }, [announce]);

  /* === Phase 5: Campaign Map & Tactical Combat === */

  const startBattle = useCallback(
    async (sectorId: string) => {
      const pid = playerIdRef.current;
      if (!pid) return;
      setBusy(true);
      setActionError(null);
      try {
        const res = await startBattleRequest(worldId, pid, sectorId);
        setActiveBattle(res.battle);
        announce(`Battle started at ${res.battle.sectorName}. Round ${res.battle.round}.`);
        await syncAfterMutation(pid);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to start battle.';
        setActionError(message);
        announce(`Start battle failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation, worldId],
  );

  const executeBattleAction = useCallback(
    async (battleId: string, action: BattleAction) => {
      const pid = playerIdRef.current;
      setBusy(true);
      setActionError(null);
      try {
        const res = await battleActionRequest(battleId, action);
        setActiveBattle(res.battle);
        setObservation(res.observation);
        const latestLog = res.battle.log[res.battle.log.length - 1];
        if (res.battle.status === 'victory') {
          announce(
            `Victory at ${res.battle.sectorName}!${res.rewardsGranted ? ' Rewards claimed.' : ' No rewards: this sector paid out in the last 24 hours.'}`,
          );
        } else if (res.battle.status === 'defeat') {
          announce(`Defeat at ${res.battle.sectorName}. Regroup and try again.`);
        } else if (latestLog) {
          announce(latestLog);
        }
        if (pid) {
          await syncAfterMutation(pid);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Battle action failed.';
        setActionError(message);
        announce(`Battle action failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation],
  );

  const autoResolveBattle = useCallback(
    async (battleId: string) => {
      const pid = playerIdRef.current;
      setBusy(true);
      setActionError(null);
      try {
        const res = await autoResolveBattleRequest(battleId);
        setActiveBattle(res.battle);
        setObservation(res.observation);
        announce(
          res.battle.status === 'victory'
            ? `Auto-resolve victory at ${res.battle.sectorName}!${res.rewardsGranted ? ' Sector rewards claimed.' : ''}`
            : `Auto-resolve ended in ${res.battle.status} at ${res.battle.sectorName}.`,
        );
        if (pid) {
          await syncAfterMutation(pid);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Auto-resolve failed.';
        setActionError(message);
        announce(`Auto-resolve failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation],
  );

  const retreatBattle = useCallback(
    async (battleId: string) => {
      const pid = playerIdRef.current;
      setBusy(true);
      setActionError(null);
      try {
        const res = await retreatBattleRequest(battleId);
        setActiveBattle(res.battle);
        setObservation(res.observation);
        announce(`Retreated from ${res.battle.sectorName}.`);
        if (pid) {
          await syncAfterMutation(pid);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Retreat failed.';
        setActionError(message);
        announce(`Retreat failed: ${message}`);
      } finally {
        setBusy(false);
      }
    },
    [announce, syncAfterMutation],
  );

  const clearBattle = useCallback(() => {
    setActiveBattle(null);
    announce('Returned to the Campaign Map.');
  }, [announce]);

  const clearActionError = useCallback(() => setActionError(null), []);
  const dismissEraCelebration = useCallback(() => setEraCelebration(null), []);

  return {
    loading,
    busy,
    error,
    actionError,
    clearActionError,
    world,
    playerId,
    gameData,
    state,
    observation,
    nowMs,
    nextRpInSec,
    leaderboard,
    neighbors,
    trades,
    guilds,
    wonders,
    wonderDefs,
    campaignSectors,
    activeBattle,
    lastAutoBattleReport,
    eraCelebration,
    dismissEraCelebration,
    visitingCity,
    feed,
    telemetry,
    lastTickReport,
    refreshAll,
    executeCommand,
    fetchPlacementCandidates,
    devTick,
    visitNeighbor,
    returnHome,
    aidNeighbor,
    createTrade,
    acceptTrade,
    cancelTrade,
    createGuild,
    joinGuild,
    leaveGuild,
    postGuildMessage,
    buildWonder,
    contributeWonder,
    levyUnit,
    dismissUnit,
    fetchBattleForecast,
    runAutoBattle,
    clearAutoBattleReport,
    startBattle,
    executeBattleAction,
    autoResolveBattle,
    retreatBattle,
    clearBattle,
  };
}
