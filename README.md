# Tatara: Ages of Making

A Forge of Empires-inspired historical city-builder designed around:

- **Headless Deterministic Simulation (`@tatara/sim-core`)**: All rules, orthogonal grid placement, road connectivity, lazy resource evaluation, and era progression live in pure TypeScript with zero UI or I/O dependencies.
- **Living Emulated Community + Local LLM Agents (`@tatara/server`, `@tatara/agent-cli`)**: Human players, zero-OPEX utility-AI neighbors, built-in local small LLM players (Ollama / `llama.cpp` / LM Studio / vLLM), and external API harnesses all interact through the exact same domain command bus.
- **First-Class Dual-Mode Accessibility**: An Isometric 2D visual renderer paired with a full keyboard, screen-reader, and semantic dashboard/grid interface backed by the same Semantic Observation & Legal-Action layer.

## Workspace Layout

- `packages/contracts` — Shared Zod schemas and TypeScript contracts (state, commands, definitions, semantic observations).
- `packages/game-data` — Data-driven historical eras (Stone Age, Bronze Age, Iron Age), buildings, tech tree, and bot personas.
- `packages/sim-core` — Deterministic simulation engine, orthogonal grid & BFS road solver, lazy economy, smart placement assistant, semantic observation/legal-action builder, and utility-AI agent.
- `apps/server` — Fastify REST API, zero-native-dependency SQLite (`node:sqlite` WAL mode), Community Orchestrator, OpenAI-compatible local LLM adapter, and decision benchmark telemetry.
- `apps/agent-cli` — Headless simulation runner, LLM prompt inspector, and local small-model benchmark CLI.

## Commands

```bash
npm install
npm run typecheck
npm test

# Start the API server (default http://127.0.0.1:3001, SQLite DB at ./tatara.db)
npm run start:server

# Inspect the compact Markdown prompt sent to small local LLMs
npm run cli -- inspect-prompt

# Fast-forward a 48-hour headless community simulation
npm run cli -- sim --hours 48

# Benchmark a local Ollama / llama.cpp model against the 5 utility-AI neighbors
npm run cli -- llm-bench --model qwen2.5:3b --endpoint http://localhost:11434/v1 --turns 12 --step-hours 2
```
