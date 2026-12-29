import type {
  AutoBattleClash,
  AutoBattleForecast,
  AutoBattleOutcomeLabel,
  AutoBattlePhase,
  AutoBattleReport,
  BattleAction,
  BattleState,
  BattleUnit,
  BuildingDef,
  BuildingRotation,
  CampaignSectorDef,
  CampaignSectorStatus,
  ControllerType,
  DomainEvent,
  EntranceFacing,
  EraDef,
  EraId,
  GameCommand,
  GoodsId,
  Guild,
  GuildMember,
  GuildMessage,
  LegalBattleAttack,
  LegalBattleMove,
  PersonaDef,
  PlacementCandidate,
  PlayerState,
  SemanticObservation,
  TechDef,
  TerrainType,
  UnitDef,
  UnitType,
  WonderContributor,
  WonderDef,
  WonderInstance,
} from '@tatara/contracts';

export type {
  AutoBattleClash,
  AutoBattleForecast,
  AutoBattleOutcomeLabel,
  AutoBattlePhase,
  AutoBattleReport,
  BattleAction,
  BattleState,
  BattleUnit,
  BuildingRotation,
  CampaignSectorDef,
  CampaignSectorStatus,
  EntranceFacing,
  Guild,
  GuildMember,
  GuildMessage,
  LegalBattleAttack,
  LegalBattleMove,
  TerrainType,
  UnitDef,
  UnitType,
  WonderContributor,
  WonderDef,
  WonderInstance,
};

export interface GameDataBundle {
  eras: EraDef[];
  buildings: BuildingDef[];
  technologies: TechDef[];
  personas: PersonaDef[];
  wonders?: WonderDef[];
  units?: UnitDef[];
  campaignSectors?: CampaignSectorDef[];
}

export interface CityViewProps {
  state: PlayerState;
  observation: SemanticObservation;
  gameData: GameDataBundle;
  highContrast: boolean;
  reducedMotion: boolean;
  busy: boolean;
  placingBuildingDefId: string | null;
  onSelectPlacingBuilding: (defId: string | null) => void;
  onExecuteCommand: (command: GameCommand) => Promise<void>;
  onFetchPlacementCandidates: (defId: string) => Promise<PlacementCandidate[]>;
  onAnnounce: (message: string) => void;
  /** Phase 4: True when viewing a neighbor's city in read-only visit mode. */
  readOnly?: boolean;
  /** Phase 4: Human-readable label for the visited city (e.g. "Kenji's Valley (Stone Age)"). */
  visitingLabel?: string;
}

export interface TechTreeViewProps {
  state: PlayerState;
  observation: SemanticObservation;
  gameData: GameDataBundle;
  busy: boolean;
  onExecuteCommand: (command: GameCommand) => Promise<void>;
  onAnnounce: (message: string) => void;
}

export interface CombatCampaignPanelProps {
  state: PlayerState;
  observation: SemanticObservation;
  units: UnitDef[];
  campaignSectors: CampaignSectorStatus[];
  activeBattle: BattleState | null;
  lastAutoBattleReport: AutoBattleReport | null;
  busy: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  onLevyUnit: (unitType: UnitType) => Promise<void>;
  onDismissUnit: (index: number) => Promise<void>;
  onFetchForecast: (sectorId: string) => Promise<AutoBattleForecast>;
  onRunAutoBattle: (sectorId: string) => Promise<void>;
  onClearAutoBattleReport: () => void;
  onStartBattle: (sectorId: string) => Promise<void>;
  onBattleAction: (battleId: string, action: BattleAction) => Promise<void>;
  onAutoResolve: (battleId: string) => Promise<void>;
  onRetreat: (battleId: string) => Promise<void>;
  onCloseBattle: () => void;
  onAnnounce: (message: string) => void;
}

export type CityViewMode = 'visual' | 'accessible' | 'split';

export type AppTab =
  | 'city-visual'
  | 'city-accessible'
  | 'city-split'
  | 'tech-tree'
  | 'trade-market'
  | 'guilds'
  | 'wonders'
  | 'campaign'
  | 'community';

export type FontScale = 100 | 125 | 150 | 175 | 200;

export interface WorldRecord {
  id: string;
  name: string;
  createdAtMs: number;
  simTimeOffsetMs: number;
  lastTickAtMs: number;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  name: string;
  cityName: string;
  controller: ControllerType;
  personaId: string | null;
  llmModel: string | null;
  era: EraId;
  eraName: string;
  score: number;
  unlockedTechsCount: number;
  buildingsCount: number;
  unlockedPlotsCount?: number;
}

export interface LeaderboardResponse {
  world: WorldRecord;
  leaderboard: LeaderboardEntry[];
}

export interface FeedEvent {
  id: string;
  worldId: string;
  playerId: string;
  playerName: string;
  type: DomainEvent['type'];
  summary: string;
  dialogue: string | null;
  payload: Record<string, unknown>;
  timestampMs: number;
}

export interface FeedResponse {
  worldId: string;
  events: FeedEvent[];
}

export interface ModelTelemetrySummary {
  controller: string;
  model: string;
  totalDecisions: number;
  validDecisions: number;
  validityRate: number;
  fallbacks: number;
  avgLatencyMs: number;
  avgPromptChars: number;
}

export interface DecisionLogRecord {
  id: number;
  worldId: string;
  playerId: string;
  controller: ControllerType;
  model: string | null;
  promptChars: number;
  responseChars: number;
  latencyMs: number;
  actionId: string | null;
  valid: boolean;
  fallbackUsed: boolean;
  error: string | null;
  reasoning: string | null;
  timestampMs: number;
}

export interface TelemetryResponse {
  worldId: string;
  summary: ModelTelemetrySummary[];
  recentDecisions: DecisionLogRecord[];
}

export interface SweepReport {
  worldId: string;
  nowMs: number;
  playersProcessed: number;
  actionsExecuted: number;
  llmCalls: number;
  llmValidCalls: number;
  fallbacks: number;
  eventsEmitted: number;
}

export interface TickResponse {
  ok: true;
  report: SweepReport;
}

export interface PlayerStateResponse {
  worldId: string;
  nowMs: number;
  nextRpInSec: number | null;
  state: PlayerState;
}

export interface ObservationResponse {
  ok: true;
  observation: SemanticObservation;
}

export interface PlacementCandidatesResponse {
  ok: true;
  defId: string;
  buildingName: string;
  candidates: PlacementCandidate[];
}

export interface CommandSuccessResponse {
  ok: true;
  state: PlayerState;
  events: DomainEvent[];
  observation: SemanticObservation;
}

/* === Phase 4: Social Economy & Living Community === */

export type AidType = 'motivate' | 'polish' | 'none';

export interface NeighborInfo {
  playerId: string;
  name: string;
  cityName: string;
  controller: ControllerType;
  personaId: string | null;
  llmModel: string | null;
  era: EraId;
  eraName: string;
  score: number;
  canAid: boolean;
  nextAidInSec: number;
  lastAidType: AidType | null;
  lastAidedBuilding: string | null;
}

export interface NeighborsResponse {
  worldId: string;
  neighbors: NeighborInfo[];
}

export interface VisitCityPlayer {
  id: string;
  name: string;
  cityName: string;
  controller: ControllerType;
  personaId: string | null;
  era: EraId;
  eraName: string;
  score: number;
}

export interface VisitCityResponse {
  worldId: string;
  nowMs: number;
  player: VisitCityPlayer;
  state: PlayerState;
  observation: SemanticObservation;
}

export interface AidNeighborResponse {
  ok: true;
  aidType: AidType;
  targetBuildingName: string | null;
  rewardCoins: number;
  dialogue: string | null;
  observation: SemanticObservation;
}

export type TradeOfferStatus = 'open' | 'accepted' | 'cancelled';

export interface TradeOffer {
  id: string;
  creatorPlayerId: string;
  creatorName: string;
  creatorCityName: string;
  offerGood: GoodsId;
  offerAmount: number;
  requestGood: GoodsId;
  requestAmount: number;
  status: TradeOfferStatus;
  acceptedByPlayerId: string | null;
  acceptedByName: string | null;
  createdAtMs: number;
  resolvedAtMs: number | null;
}

export interface TradesResponse {
  worldId: string;
  offers: TradeOffer[];
}

export interface TradeMutationResponse {
  ok: true;
  offer: TradeOffer;
  observation: SemanticObservation;
}

/* === Phase 5: Guilds, Cooperative Wonders & Tactical Combat === */

export interface GuildsResponse {
  worldId: string;
  guilds: Guild[];
}

export interface GuildMutationResponse {
  ok: true;
  guild: Guild;
}

export interface GuildLeaveResponse {
  ok: true;
  guildId: string;
  disbanded: boolean;
}

export interface GuildMessageResponse {
  ok: true;
  message: GuildMessage;
  guild: Guild;
}

export interface WondersResponse {
  worldId: string;
  wonders: WonderInstance[];
  wonderDefs: WonderDef[];
}

export interface WonderBuildResponse {
  ok: true;
  wonder: WonderInstance;
  observation: SemanticObservation;
}

export interface WonderContributeResponse {
  ok: true;
  wonder: WonderInstance;
  spentPoints: number;
  leveledUp: boolean;
  newLevel: number;
  rewardsAwarded: unknown[];
  dialogue: string | null;
  observation: SemanticObservation;
}

export interface CampaignResponse {
  worldId: string;
  sectors: CampaignSectorStatus[];
  activeBattle: BattleState | null;
}

export interface BattleStartResponse {
  ok: true;
  battle: BattleState;
}

export interface BattleActionResponse {
  ok: true;
  battle: BattleState;
  rewardsGranted: boolean;
  observation: SemanticObservation;
}

export interface BattleForecastResponse {
  ok: true;
  forecast: AutoBattleForecast;
}

export interface AutoBattleResponse {
  ok: true;
  report: AutoBattleReport;
  state: PlayerState;
  observation: SemanticObservation;
  sectors: CampaignSectorStatus[];
}
