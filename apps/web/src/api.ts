import type { BattleAction, GameCommand, GoodsId, UnitType } from '@tatara/contracts';
import type {
  AidNeighborResponse,
  AutoBattleResponse,
  BattleActionResponse,
  BattleForecastResponse,
  BattleStartResponse,
  CampaignResponse,
  CommandSuccessResponse,
  FeedResponse,
  GameDataBundle,
  GuildLeaveResponse,
  GuildMessageResponse,
  GuildMutationResponse,
  GuildsResponse,
  LeaderboardResponse,
  NeighborsResponse,
  ObservationResponse,
  PlacementCandidatesResponse,
  PlayerStateResponse,
  TelemetryResponse,
  TickResponse,
  TradeMutationResponse,
  TradesResponse,
  VisitCityResponse,
  WonderBuildResponse,
  WonderContributeResponse,
  WondersResponse,
} from './types';

export class TataraApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'TataraApiError';
    this.status = status;
  }
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback;
  const rec = body as Record<string, unknown>;
  if (typeof rec.error === 'string' && rec.error.trim().length > 0) {
    return rec.error;
  }
  if (typeof rec.message === 'string' && rec.message.trim().length > 0) {
    return rec.message;
  }
  if (rec.error && typeof rec.error === 'object') {
    const flat = rec.error as { formErrors?: unknown; fieldErrors?: Record<string, unknown> };
    if (Array.isArray(flat.formErrors) && flat.formErrors.length > 0) {
      return flat.formErrors.map(String).join('; ');
    }
    if (flat.fieldErrors && typeof flat.fieldErrors === 'object') {
      const msgs = Object.entries(flat.fieldErrors)
        .flatMap(([k, v]) => (Array.isArray(v) ? v.map((m) => `${k}: ${String(m)}`) : []))
        .filter(Boolean);
      if (msgs.length > 0) return msgs.join('; ');
    }
  }
  return fallback;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network error';
    throw new TataraApiError(
      `Unable to reach the Tatara server (${detail}). Make sure @tatara/server is running on port 3001.`,
      0,
    );
  }

  let parsed: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  } else {
    const text = await response.text().catch(() => '');
    parsed = text ? { error: text } : null;
  }

  if (!response.ok) {
    throw new TataraApiError(
      extractErrorMessage(parsed, `Request failed with status ${response.status}`),
      response.status,
    );
  }

  return parsed as T;
}

export function fetchGameData(): Promise<GameDataBundle> {
  return requestJson<GameDataBundle>('/api/game-data');
}

export function fetchLeaderboard(worldId = 'default'): Promise<LeaderboardResponse> {
  return requestJson<LeaderboardResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/leaderboard`,
  );
}

export function fetchFeed(worldId = 'default', limit = 50): Promise<FeedResponse> {
  return requestJson<FeedResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/feed?limit=${encodeURIComponent(String(limit))}`,
  );
}

export function fetchTelemetry(worldId = 'default', limit = 50): Promise<TelemetryResponse> {
  return requestJson<TelemetryResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/telemetry?limit=${encodeURIComponent(String(limit))}`,
  );
}

export interface TickWorldParams {
  advanceMinutes?: number;
  forceAll?: boolean;
  maxActionsPerTurn?: number;
  fallbackToUtilityAI?: boolean;
}

export function tickWorld(
  worldId = 'default',
  params: TickWorldParams = { advanceMinutes: 60, forceAll: true },
): Promise<TickResponse> {
  return requestJson<TickResponse>(`/api/worlds/${encodeURIComponent(worldId)}/tick`, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function fetchPlayerState(playerId: string): Promise<PlayerStateResponse> {
  return requestJson<PlayerStateResponse>(
    `/api/players/${encodeURIComponent(playerId)}/state`,
  );
}

export function fetchObservation(
  playerId: string,
  options: { compact?: boolean; maxSlots?: number } = {},
): Promise<ObservationResponse> {
  const compact = options.compact ?? false;
  const params = new URLSearchParams({ compact: String(compact) });
  if (options.maxSlots !== undefined) {
    params.set('maxSlots', String(options.maxSlots));
  }
  return requestJson<ObservationResponse>(
    `/api/players/${encodeURIComponent(playerId)}/observation?${params.toString()}`,
  );
}

export function fetchPlacementCandidates(
  playerId: string,
  defId: string,
  limit = 8,
): Promise<PlacementCandidatesResponse> {
  return requestJson<PlacementCandidatesResponse>(
    `/api/players/${encodeURIComponent(playerId)}/placement-candidates/${encodeURIComponent(defId)}?limit=${encodeURIComponent(String(limit))}`,
  );
}

export function executePlayerCommand(
  playerId: string,
  command: GameCommand,
): Promise<CommandSuccessResponse> {
  return requestJson<CommandSuccessResponse>(
    `/api/players/${encodeURIComponent(playerId)}/commands`,
    {
      method: 'POST',
      body: JSON.stringify(command),
    },
  );
}

/* === Phase 4: Social Economy & Living Community Endpoints === */

export function fetchNeighbors(
  worldId: string,
  viewerId: string,
): Promise<NeighborsResponse> {
  return requestJson<NeighborsResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/neighbors/${encodeURIComponent(viewerId)}`,
  );
}

export function fetchVisitCity(playerId: string): Promise<VisitCityResponse> {
  return requestJson<VisitCityResponse>(
    `/api/players/${encodeURIComponent(playerId)}/visit`,
  );
}

export function aidNeighborRequest(
  worldId: string,
  fromPlayerId: string,
  toPlayerId: string,
): Promise<AidNeighborResponse> {
  return requestJson<AidNeighborResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/aid`,
    {
      method: 'POST',
      body: JSON.stringify({ fromPlayerId, toPlayerId }),
    },
  );
}

export function fetchTrades(worldId = 'default'): Promise<TradesResponse> {
  return requestJson<TradesResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/trades`,
  );
}

export interface CreateTradeParams {
  creatorPlayerId: string;
  offerGood: GoodsId;
  offerAmount: number;
  requestGood: GoodsId;
  requestAmount: number;
}

export function createTradeOfferRequest(
  worldId: string,
  params: CreateTradeParams,
): Promise<TradeMutationResponse> {
  return requestJson<TradeMutationResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/trades`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
  );
}

export function acceptTradeOfferRequest(
  worldId: string,
  tradeId: string,
  buyerPlayerId: string,
): Promise<TradeMutationResponse> {
  return requestJson<TradeMutationResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/trades/${encodeURIComponent(tradeId)}/accept`,
    {
      method: 'POST',
      body: JSON.stringify({ buyerPlayerId }),
    },
  );
}

export function cancelTradeOfferRequest(
  worldId: string,
  tradeId: string,
  playerId: string,
): Promise<TradeMutationResponse> {
  return requestJson<TradeMutationResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/trades/${encodeURIComponent(tradeId)}?playerId=${encodeURIComponent(playerId)}`,
    {
      method: 'DELETE',
    },
  );
}

/* === Phase 5: Guilds, Cooperative Wonders & Campaign Combat Endpoints === */

export function fetchGuilds(worldId = 'default'): Promise<GuildsResponse> {
  return requestJson<GuildsResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/guilds`,
  );
}

export function createGuildRequest(
  worldId: string,
  params: { founderPlayerId: string; name: string; motto?: string },
): Promise<GuildMutationResponse> {
  return requestJson<GuildMutationResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/guilds`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
  );
}

export function joinGuildRequest(
  worldId: string,
  guildId: string,
  playerId: string,
): Promise<GuildMutationResponse> {
  return requestJson<GuildMutationResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/guilds/${encodeURIComponent(guildId)}/join`,
    {
      method: 'POST',
      body: JSON.stringify({ playerId }),
    },
  );
}

export function leaveGuildRequest(
  worldId: string,
  guildId: string,
  playerId: string,
): Promise<GuildLeaveResponse> {
  return requestJson<GuildLeaveResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/guilds/${encodeURIComponent(guildId)}/leave`,
    {
      method: 'POST',
      body: JSON.stringify({ playerId }),
    },
  );
}

export function postGuildMessageRequest(
  worldId: string,
  guildId: string,
  playerId: string,
  body: string,
): Promise<GuildMessageResponse> {
  return requestJson<GuildMessageResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/guilds/${encodeURIComponent(guildId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ playerId, body }),
    },
  );
}

export function fetchWonders(worldId = 'default'): Promise<WondersResponse> {
  return requestJson<WondersResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/wonders`,
  );
}

export function buildWonderRequest(
  worldId: string,
  ownerPlayerId: string,
  defId: string,
): Promise<WonderBuildResponse> {
  return requestJson<WonderBuildResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/wonders`,
    {
      method: 'POST',
      body: JSON.stringify({ ownerPlayerId, defId }),
    },
  );
}

export function contributeWonderRequest(
  worldId: string,
  wonderId: string,
  contributorPlayerId: string,
  points: number,
): Promise<WonderContributeResponse> {
  return requestJson<WonderContributeResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/wonders/${encodeURIComponent(wonderId)}/contribute`,
    {
      method: 'POST',
      body: JSON.stringify({ contributorPlayerId, points }),
    },
  );
}

export function fetchCampaign(
  worldId: string,
  playerId: string,
): Promise<CampaignResponse> {
  return requestJson<CampaignResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/campaign/${encodeURIComponent(playerId)}`,
  );
}

export function startBattleRequest(
  worldId: string,
  playerId: string,
  sectorId: string,
  squad?: UnitType[],
): Promise<BattleStartResponse> {
  return requestJson<BattleStartResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/battles/start`,
    {
      method: 'POST',
      body: JSON.stringify({ playerId, sectorId, ...(squad ? { squad } : {}) }),
    },
  );
}

export function forecastBattleRequest(
  worldId: string,
  playerId: string,
  sectorId: string,
  squad?: UnitType[],
): Promise<BattleForecastResponse> {
  return requestJson<BattleForecastResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/battles/forecast`,
    {
      method: 'POST',
      body: JSON.stringify({ playerId, sectorId, ...(squad ? { squad } : {}) }),
    },
  );
}

export function runAutoBattleRequest(
  worldId: string,
  playerId: string,
  sectorId: string,
  seed?: number,
): Promise<AutoBattleResponse> {
  return requestJson<AutoBattleResponse>(
    `/api/worlds/${encodeURIComponent(worldId)}/battles/auto-battle`,
    {
      method: 'POST',
      body: JSON.stringify({ playerId, sectorId, ...(seed !== undefined ? { seed } : {}) }),
    },
  );
}

export function battleActionRequest(
  battleId: string,
  action: BattleAction,
): Promise<BattleActionResponse> {
  return requestJson<BattleActionResponse>(
    `/api/battles/${encodeURIComponent(battleId)}/action`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    },
  );
}

export function autoResolveBattleRequest(battleId: string): Promise<BattleActionResponse> {
  return requestJson<BattleActionResponse>(
    `/api/battles/${encodeURIComponent(battleId)}/auto-resolve`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
}

export function retreatBattleRequest(battleId: string): Promise<BattleActionResponse> {
  return requestJson<BattleActionResponse>(
    `/api/battles/${encodeURIComponent(battleId)}/retreat`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
}
