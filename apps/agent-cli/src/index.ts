import { DEFAULT_GAME_DATA } from '@tatara/game-data';
import {
  buildSemanticObservation,
  createStarterPlayer,
  formatObservationForLLM,
} from '@tatara/sim-core';
import { runCommunitySweep, seedWorld, TataraDatabase } from '@tatara/server';

function parseArgs(argv: string[]): { command: string; flags: Record<string, string> } {
  const [command = 'help', ...rest] = argv;
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = 'true';
      }
    }
  }
  return { command, flags };
}

function printHelp(): void {
  console.log(`Tatara: Ages of Making — Agent & Simulation CLI

Commands:
  inspect-prompt
      Prints the compact Markdown prompt a small local LLM receives for a starter city.

  sim [--hours 48] [--step-hours 2]
      Fast-forwards a headless SQLite world with the 5 utility-AI persona neighbors.

  llm-bench --model <model> [--endpoint http://localhost:11434/v1] [--turns 12] [--step-hours 2] [--actions 3] [--no-fallback]
      Pits a local OpenAI-compatible LLM (Ollama / llama.cpp / LM Studio / vLLM)
      against the 5 utility-AI neighbors and prints per-turn reasoning + benchmark telemetry.
`);
}

function cmdInspectPrompt(): void {
  const player = createStarterPlayer({
    id: 'preview_bot',
    name: 'LocalModel',
    controller: 'llm_local',
    nowMs: 1_700_000_000_000,
  });
  const obs = buildSemanticObservation(player, 1_700_000_000_000);
  const prompt = formatObservationForLLM(obs);
  console.log(prompt);
  console.log('\n---');
  console.log(
    `Prompt size: ${prompt.length} chars (~${Math.ceil(prompt.length / 4)} tokens) | Legal actions: ${obs.legalActions.length}`,
  );
}

async function cmdSim(flags: Record<string, string>): Promise<void> {
  const hours = Number(flags.hours ?? 48);
  const stepHours = Number(flags['step-hours'] ?? 2);
  const db = new TataraDatabase(':memory:');
  const T0 = 1_700_000_000_000;

  const { worldId } = seedWorld(db, {
    worldId: 'cli_sim',
    worldName: 'Tatara Sim Valley',
    includeDefaultNeighbors: true,
    nowMs: T0,
  });

  let totalActions = 0;
  for (let h = 0; h <= hours; h += stepHours) {
    const nowMs = T0 + h * 3600_000;
    const report = await runCommunitySweep(db, worldId, nowMs, {
      forceAll: true,
      maxActionsPerTurn: 5,
      seed: 1000 + h,
    });
    totalActions += report.actionsExecuted;
  }

  console.log(`\nSimulated ${hours}h (${totalActions} total actions):\n`);
  printLeaderboard(db, worldId);

  const dialogueEvents = db
    .listFeedEvents(worldId, 50)
    .filter((e) => e.dialogue)
    .slice(0, 8);
  if (dialogueEvents.length > 0) {
    console.log('\nCommunity Highlights:');
    for (const ev of dialogueEvents.reverse()) {
      console.log(`  [${ev.playerName}] "${ev.dialogue}"`);
    }
  }
  db.close();
}

async function cmdLLMBench(flags: Record<string, string>): Promise<void> {
  const model = flags.model;
  if (!model) {
    console.error('Error: --model <name> is required (e.g. --model qwen2.5:3b)');
    process.exit(1);
  }
  const endpoint = flags.endpoint ?? process.env.TATARA_LLM_ENDPOINT ?? 'http://localhost:11434/v1';
  const turns = Number(flags.turns ?? 10);
  const stepHours = Number(flags['step-hours'] ?? 2);
  const maxActions = Number(flags.actions ?? 3);
  const fallback = flags['no-fallback'] !== 'true';

  const db = new TataraDatabase(':memory:');
  const T0 = 1_700_000_000_000;
  const { worldId } = seedWorld(db, {
    worldId: 'llm_bench',
    worldName: 'Tatara LLM Arena',
    includeDefaultNeighbors: true,
    nowMs: T0,
  });

  const llmPlayer = createStarterPlayer({
    id: 'llm_challenger',
    name: model,
    cityName: `${model}'s Forge`,
    controller: 'llm_local',
    llmConfig: { model, endpoint },
    nowMs: T0,
  });
  db.upsertPlayer(worldId, llmPlayer, { nextWakeAtMs: T0, nowMs: T0 });

  console.log(
    `Starting Tatara LLM Benchmark: model="${model}" @ ${endpoint} (${turns} turns, +${stepHours}h/turn, fallback=${fallback})\n`,
  );

  for (let t = 0; t < turns; t++) {
    const nowMs = T0 + t * stepHours * 3600_000;
    const report = await runCommunitySweep(db, worldId, nowMs, {
      forceAll: true,
      maxActionsPerTurn: maxActions,
      fallbackToUtilityAI: fallback,
      defaultLLMEndpoint: endpoint,
      seed: 2026 + t,
    });
    const recentLLM = db
      .listRecentDecisionLogs(worldId, 10)
      .filter((l) => l.playerId === 'llm_challenger' && l.timestampMs === nowMs)
      .reverse();

    console.log(
      `Turn ${t + 1}/${turns} (+${t * stepHours}h) — LLM calls: ${report.llmCalls} (${report.llmValidCalls} valid, ${report.fallbacks} fallback)`,
    );
    for (const log of recentLLM) {
      const status = log.valid ? 'OK' : log.fallbackUsed ? 'FALLBACK' : 'FAIL';
      console.log(
        `  [${status}] action=${log.actionId ?? 'none'} (${log.latencyMs}ms) ${log.reasoning ?? log.error ?? ''}`,
      );
    }
  }

  console.log('\n=== Final Leaderboard ===');
  printLeaderboard(db, worldId);

  console.log('\n=== Telemetry Summary ===');
  for (const row of db.getTelemetrySummary(worldId)) {
    console.log(
      `  ${row.controller.padEnd(10)} | ${row.model.padEnd(20)} | valid: ${row.validDecisions}/${row.totalDecisions} (${Math.round(row.validityRate * 100)}%) | fallbacks: ${row.fallbacks} | avg latency: ${row.avgLatencyMs}ms`,
    );
  }
  db.close();
}

function printLeaderboard(db: TataraDatabase, worldId: string): void {
  const players = db.listPlayersInWorld(worldId);
  players.forEach((p, idx) => {
    const eraName = DEFAULT_GAME_DATA.getEra(p.era).name;
    console.log(
      `  #${idx + 1} ${p.name.padEnd(18)} | ${p.controller.padEnd(10)} | ${eraName.padEnd(10)} | Score: ${String(p.score).padStart(4)} | Techs: ${p.state.research.unlockedTechs.length} | Buildings: ${p.state.city.buildings.length}`,
    );
  });
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'inspect-prompt':
      cmdInspectPrompt();
      break;
    case 'sim':
      await cmdSim(flags);
      break;
    case 'llm-bench':
      await cmdLLMBench(flags);
      break;
    default:
      printHelp();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
