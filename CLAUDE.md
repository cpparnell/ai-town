# CLAUDE.md — AI Town Codebase Guide

This document provides a comprehensive reference for AI assistants working in this repository.

---

## Project Overview

**AI Town** is a multiplayer virtual world where AI characters (agents) walk around, talk to each other, and remember their experiences. Players can join and interact with the agents. The stack is:

- **Backend**: [Convex](https://convex.dev) (TypeScript-based BaaS with real-time subscriptions, NoSQL DB, vector search, scheduled jobs)
- **Frontend**: React 18 + Vite + Pixi.js (2D canvas rendering)
- **LLM Integration**: Ollama (default/local), OpenAI, Together.ai, or any OpenAI-compatible API
- **Styling**: Tailwind CSS
- **Tests**: Jest + ts-jest

---

## Repository Structure

```
ai-town/
├── convex/                  # All backend code (Convex functions)
│   ├── aiTown/             # Core game logic
│   ├── engine/             # Reusable abstract game engine
│   ├── agent/              # AI agent behavior & memory system
│   ├── util/               # LLM integration, geometry, compression
│   ├── schema.ts           # Top-level schema aggregator
│   ├── constants.ts        # Game configuration constants
│   ├── init.ts             # World initialization
│   ├── crons.ts            # Scheduled maintenance jobs
│   ├── messages.ts         # Chat message queries/mutations
│   ├── music.ts            # Music generation
│   ├── testing.ts          # Debug/test helpers
│   ├── http.ts             # HTTP endpoints
│   └── _generated/         # Auto-generated Convex API types (do not edit)
├── src/                     # Frontend React application
│   ├── components/         # React/Pixi components
│   ├── hooks/              # Custom React hooks
│   ├── editor/             # Level editor UI
│   ├── App.tsx             # Root component
│   └── main.tsx            # Entry point
├── data/                    # Game data: characters, maps, spritesheets
├── assets/                  # Images, tilemaps, sprite sheets
├── public/                  # Static assets served by Vite
├── fly/                     # Fly.io deployment configuration
├── jest.config.ts           # Jest test configuration
├── tsconfig.json            # TypeScript configuration
├── Dockerfile               # Docker image (frontend dev server)
├── docker-compose.yml       # Full-stack Docker Compose setup
└── vercel.json              # Vercel deployment configuration
```

---

## Key Files to Know

| File | Purpose |
|------|---------|
| `convex/constants.ts` | All tunable game parameters (timing, distances, cooldowns) |
| `convex/schema.ts` | Top-level schema (imports all sub-schemas) |
| `convex/aiTown/schema.ts` | Game tables: worlds, maps, players, conversations |
| `convex/agent/schema.ts` | Memory tables: memories, embeddings, cache |
| `convex/engine/schema.ts` | Engine tables: engines, inputs |
| `convex/aiTown/main.ts` | Game loop entry point and orchestration |
| `convex/aiTown/game.ts` | Main `Game` class extending `AbstractGame` |
| `convex/aiTown/agent.ts` | Agent tick logic and operation scheduling |
| `convex/aiTown/inputs.ts` | All valid player/agent inputs and routing |
| `convex/agent/conversation.ts` | LLM prompts for dialogue generation |
| `convex/agent/memory.ts` | Memory storage, embedding, and retrieval |
| `convex/util/llm.ts` | LLM provider abstraction (chat + embeddings) |
| `convex/engine/abstractGame.ts` | Abstract base class for the game simulation |

---

## Development Workflow

### Initial Setup

```bash
npm install
npx convex dev   # starts Convex dev server and deploys functions
npm run dev      # runs frontend (Vite :5173) + backend in parallel
```

The `predev` script automatically runs `npx convex dev --run init` to initialize the world on first start.

### Daily Development

```bash
npm run dev              # full stack (recommended)
npm run dev:frontend     # frontend only (port 5173)
npm run dev:backend      # backend only
npm run test             # run Jest test suite
npm run lint             # ESLint check
npm run build            # TypeScript compile + Vite production build
```

### Convex CLI Utilities

```bash
npx convex deploy                       # deploy to production
npx convex env set VARIABLE value      # set environment variables
npx convex run init                    # (re)initialize world with default data
npx convex run testing:stop            # pause the game engine
npx convex run testing:resume          # resume the game engine
npx convex run testing:wipeAllTables   # full database reset (destructive!)
npx convex dashboard                   # open Convex dashboard in browser
```

### Environment Variables

Copy `.env.example` to `.env.local` and configure:

```bash
# LLM Provider (pick one)
OLLAMA_HOST=http://localhost:11434      # Ollama (default)
OPENAI_API_KEY=sk-...                  # OpenAI
TOGETHER_API_KEY=...                   # Together.ai

# Optional
OPENAI_API_BASE=...                    # Custom OpenAI-compatible endpoint
LLM_MODEL=...                          # Override default model
EMBEDDING_MODEL=...                    # Override embedding model
```

All secrets set via `npx convex env set` are stored server-side in Convex.

---

## Architecture Deep Dive

### Game Engine Model

The engine runs a deterministic simulation loop:

- **Tick**: 16ms (60 ticks/sec simulated time)
- **Step**: 1000ms real-time interval (each step runs multiple ticks)
- Steps are scheduled by `convex/aiTown/main.ts` via `ctx.scheduler.runAfter()`

```
runStep()
  └── loads world state from DB
  └── runs up to 60 ticks (16ms each, within 1s budget)
       └── processes queued inputs
       └── game.tick() — advances simulation
  └── saves state diff to DB
  └── schedules next step
```

Key design: the engine uses **generation numbers** to prevent race conditions. State is snapshotted, modified, and saved atomically.

### Agent Decision Cycle

Agents operate on a two-phase model:

1. **Synchronous tick** (`aiTown/agent.ts → Agent.tick()`): Runs every game tick. Checks state and queues an async operation name if the agent is free.

2. **Async operation** (Convex `action`): Runs outside the game loop. Makes LLM calls, queries memories, then submits game inputs back via `insertInput()`.

Operation types: `agentDoSomething`, `agentShouldStartConversation`, `agentContinueConversation`, etc.

Agent timeout: 120 seconds per operation before the engine marks it stuck and retries.

### Conversation State Machine

```
invited → walkingOver → participating → (ended)
```

- **invited**: Agent received a conversation invite
- **walkingOver**: Accepted; pathfinding to meeting point
- **participating**: Within `CONVERSATION_DISTANCE` (1.3 tiles); actively exchanging messages

### Memory System

After each conversation ends:
1. LLM summarizes the conversation into a memory string
2. Memory is embedded via the configured embedding model
3. Stored in `memories` + `memoryEmbeddings` tables

When starting a new conversation:
1. Query text is embedded
2. Vector similarity search finds top `NUM_MEMORIES_TO_SEARCH` (default: 3) relevant memories
3. Memories are injected into the LLM system prompt

Memory types: `relationship`, `conversation`, `reflection`

### LLM Provider Abstraction (`convex/util/llm.ts`)

The `chatCompletion()` and `fetchEmbedding()` functions automatically route to the configured provider based on environment variables. Priority order:

1. `OPENAI_API_KEY` → OpenAI (or `OPENAI_API_BASE` for custom endpoint)
2. `TOGETHER_API_KEY` → Together.ai
3. Default → Ollama at `OLLAMA_HOST`

Default models:
- Chat: `llama3` (Ollama), `gpt-4o-mini` (OpenAI), `meta-llama/Llama-3-8b-chat-hf` (Together)
- Embeddings: `mxbai-embed-large` (Ollama, 1024-dim), `text-embedding-ada-002` (OpenAI, 1536-dim)

**Important**: If you change embedding dimension (e.g., switching between Ollama and OpenAI), you must wipe the embeddings tables and re-run `npx convex run init`.

---

## Database Schema Overview

### Core Tables (`convex/aiTown/schema.ts`)

| Table | Description |
|-------|-------------|
| `worlds` | Single document per world; contains serialized game state |
| `worldStatus` | World metadata: running/paused, last viewed timestamp |
| `maps` | Tilemap data and collision info |
| `playerDescriptions` | Character descriptions and metadata (name, bio, sprite) |
| `agentDescriptions` | Agent personality descriptions |
| `messages` | Chat messages (worldId, conversationId, author, text) |
| `participatedTogether` | Graph of which players have conversed |
| `archivedPlayers` | Historical player records |
| `archivedConversations` | Archived conversation records |

### Memory Tables (`convex/agent/schema.ts`)

| Table | Description |
|-------|-------------|
| `memories` | Agent memories (playerId, type, description, importance, lastAccess) |
| `memoryEmbeddings` | Vector embeddings (1024 or 1536 dim depending on provider) |
| `embeddingsCache` | Cache of text hash → embedding to avoid re-computation |

### Engine Tables (`convex/engine/schema.ts`)

| Table | Description |
|-------|-------------|
| `engines` | Engine state: currentTime, lastStepTs, generationNumber, running |
| `inputs` | Input queue with processing status |

---

## Key Constants (`convex/constants.ts`)

```typescript
TICK_INTERVAL = 16          // ms per tick
STEP_INTERVAL = 1000        // ms between engine steps
MAX_STEP_DURATION = 10min   // safety cutoff per step

PATHFINDING_TIMEOUT = 60s
MAX_PATHFINDS_PER_STEP = 16

CONVERSATION_DISTANCE = 1.3  // tiles
TYPING_TIMEOUT = 15s
CONVERSATION_COOLDOWN = 15s
PLAYER_CONVERSATION_COOLDOWN = 60s
INVITE_ACCEPT_PROBABILITY = 0.8  // 80%
MAX_CONVERSATION_MESSAGES = 8

NUM_MEMORIES_TO_SEARCH = 3
MEMORY_IMPORTANCE_THRESHOLD = ...
VACUUM_MAX_AGE = 2 weeks    // memory pruning cutoff
```

---

## Frontend Components

### Rendering Stack

- **Pixi.js v7** handles all 2D canvas rendering (characters, map tiles, animations)
- **`@pixi/react`** wraps Pixi in React component model
- **React** handles UI overlays (chat panel, character info, controls)

### Key Components

| Component | Purpose |
|-----------|---------|
| `src/components/Game.tsx` | Top-level game container; connects to Convex |
| `src/components/PixiGame.tsx` | Pixi.js canvas setup and render loop |
| `src/components/PixiStaticMap.tsx` | Tilemap rendering |
| `src/components/Character.tsx` | Animated character sprite |
| `src/components/Messages.tsx` | Chat message panel |
| `src/components/PlayerDetails.tsx` | Selected character info sidebar |

### Key Hooks

| Hook | Purpose |
|------|---------|
| `hooks/sendInput.ts` | Send game inputs to the Convex backend |
| `hooks/useHistoricalTime.ts` | Sync playback clock across components |
| `hooks/useHistoricalValue.ts` | Interpolate positions for smooth animation |
| `hooks/useWorldHeartbeat.ts` | Periodic pings to keep world from going idle |

---

## Testing

Tests live alongside source files with `.test.ts` suffix:

```
convex/util/geometry.test.ts
convex/util/compression.test.ts
convex/engine/historicalObject.test.ts
convex/util/minheap.test.ts
```

Run tests:
```bash
npm run test          # all tests
npm run test -- --watch   # watch mode
```

Jest is configured with `ts-jest/presets/default-esm` for ESM TypeScript support. The `NODE_OPTIONS=--experimental-vm-modules` flag is set in the npm script.

---

## Convex Patterns & Conventions

### Function Types

- **`query`**: Read-only, reactive (triggers UI re-renders on data change)
- **`mutation`**: Read+write, transactional
- **`action`**: Can call external services (LLM APIs), not transactional
- **`internalQuery/Mutation/Action`**: Server-only, not callable from client

### Schema Validators

Use Convex validators (`v.string()`, `v.number()`, `v.object()`, etc.) for all table definitions. See `convex/aiTown/schema.ts` for patterns.

### ID Types

Use `Id<"tableName">` for typed document IDs. Never use raw strings as IDs. The `aiTown/ids.ts` file exports typed ID aliases.

### Generated API

`convex/_generated/` is auto-generated by the Convex CLI. Never edit these files manually. They are regenerated on every `npx convex dev` / `npx convex deploy`.

### Adding New Agent Operations

1. Add operation name to the union type in `aiTown/agent.ts`
2. Add handling in `Agent.tick()` to schedule the operation
3. Implement the async action in `agent/conversation.ts` or a new file
4. Submit results back via `ctx.runMutation(internal.aiTown.main.insertInput, {...})`

### Adding New Player Inputs

1. Define input schema in `aiTown/inputs.ts` using the `inputHandler` helper
2. Add the handler function in the same file
3. The input router `handleInput()` dispatches by input name automatically

---

## Customization Guide

### Adding/Modifying Characters

Edit `data/characters.ts`. Each character needs:
- `name`: Display name
- `description`: Used in LLM prompts (personality, background)
- `character`: Sprite sheet key from `data/spritesheets/`
- `identity`: Initial agent memory/identity text

After editing, run `npx convex run testing:wipeAllTables` then `npx convex run init` to reload.

### Modifying Maps

Edit `data/maps.ts` and the corresponding tilemap asset in `assets/`. The level editor (`npm run level-editor`) provides a visual interface.

### Tuning Agent Behavior

Most behavioral parameters are in `convex/constants.ts`. LLM prompts are in `convex/agent/conversation.ts`.

---

## Deployment

### Convex Cloud (Recommended)

```bash
npx convex deploy
# Set environment variables via Convex dashboard or CLI
npx convex env set OPENAI_API_KEY sk-...
```

### Docker (Self-hosted)

```bash
docker compose up --build
```

Exposes: frontend `:5173`, backend `:3210`, dashboard `:6791`

### Vercel (Frontend)

`vercel.json` is pre-configured. Set `VITE_CONVEX_URL` to your Convex deployment URL.

---

## Common Pitfalls

1. **Embedding dimension mismatch**: Switching LLM providers changes embedding dimensions. Must wipe `memoryEmbeddings` and `embeddingsCache` tables or run `wipeAllTables`.

2. **`_generated/` files**: Never edit `convex/_generated/`. They are overwritten by the Convex CLI.

3. **Convex actions vs mutations**: LLM calls must go in `action` functions (not `mutation`), since they call external HTTP APIs. Mutations cannot make network calls.

4. **Game state is in one document**: The entire world state (all players, agents, conversations) is serialized into a single `worlds` document. Avoid storing large arrays there; use separate tables for unbounded data (like messages and memories).

5. **Agent operations are async**: Agent decisions happen outside the game tick. An agent that schedules an LLM call will not get a response until the next tick after the action completes (potentially seconds later).

6. **Windows/WSL**: Ollama must be accessible from within WSL. See README for `OLLAMA_HOST` configuration (`host.docker.internal` or WSL IP).
