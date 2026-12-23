# Stratum Showcase Dashboard

Interactive demo frontend for [Stratum](https://github.com/OgheneDev/stratum-backend), a multi-tenant workflow engine API. Built to demonstrate real-time state synchronization, optimistic concurrency control, and tenant isolation without any registration flow.

---

## What This Is

The dashboard is a single-page monitoring panel that connects directly to a live Stratum backend. It lets you observe the engine's core guarantees in action:

- Two independent operators mutating shared entities in real time
- WebSocket broadcasts pushing each state change to both sessions as it happens
- A controlled collision race that proves the OCC write barrier works under concurrent load
- A live telemetry terminal logging what each operator does with millisecond precision

There is no mock layer. Every HTTP request and WebSocket event targets the real backend.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Real-time | Socket.IO client |

---

## Project Structure

```
├── app/
│   ├── page.tsx                      # Main dashboard — full orchestration layer
│   ├── layout.tsx                    # Root layout with font imports
│   └── globals.css                   # Base styles + scrollbar + scanline overlay
│
├── components/
│   ├── dashboard/
│   │   ├── ProfileSelector.tsx       # Industry workspace switcher
│   │   ├── EntityTable.tsx           # Per-operator entity list with state badges
│   │   ├── MutateModal.tsx           # Transition picker with payload field inputs
│   │   ├── TopBar.tsx                # Header with status indicators
│   │   ├── MobileProfileSelelctor.tsx # Mobile-friendly profile switcher
│   │   ├── ServerWakeNotice.tsx      # Notice shown while the backend wakes up
│   │   ├── DesktopLayout.tsx         # Desktop side-by-side entity tables
│   │   ├── MobileLayout.tsx          # Mobile tabbed entity tables
│   │   └── BlueprintInspectorWrapper.tsx # Wrapper for blueprint sidebar
│   │
│   ├── inspector/
│   │   └── BlueprintInspector.tsx    # Live blueprint contract side panel
│   │
│   ├── collision/
│   │   └── CollisionSimulator.tsx    # Race condition trigger button
│   │
│   └── terminal/
│       └── Terminal.tsx              # Append-only telemetry log console
│
├── hooks/
│   ├── useDashboardState.tsx         # Dashboard state management
│   └── useWebSocketManager.ts        # WebSocket connection management
│
├── services/
│   ├── profileBootService.ts         # Profile boot logic (tokens, sockets, entities)
│   └── collisionService.ts           # Collision simulation logic
│
├── lib/
│   ├── profiles.ts                   # Static industry workspace configurations
│   ├── api.ts                        # All HTTP calls to the Stratum backend
│   └── logger.ts                     # Log entry factory + timestamp formatter
│
├── types/
│   ├── index.ts                      # Shared TypeScript types (existing)
│   └── dashboard.ts                  # Dashboard-specific types and WS_URL
│
└── utils/
    └── constants.ts                  # Colors for each workflow state
```

---

## Prerequisites

- Node.js 20+
- A running instance of the [Stratum backend](https://github.com/OgheneDev/stratum-backend)
- Three registered tenants on that backend (one per industry profile)

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/OgheneDev/stratum-demo.git
cd stratum-demo
npm install
```

### 2. Configure environment

Create a `.env.local` file in the project root:

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_WS_URL=http://localhost:4000
```

For production point these at your deployed Stratum backend URL.

### 3. Register the three tenants

The dashboard needs a real API key per profile. Using Bruno (or any HTTP client), call the Stratum backend once for each:

```
POST /tenants/register   { "name": "Swift Cargo" }     → save api_key
POST /tenants/register   { "name": "Sky Route" }       → save api_key
POST /tenants/register   { "name": "Metro Health" }    → save api_key
```

### 4. Paste the API keys into profiles

Open `lib/profiles.ts` and replace the placeholder for each profile:

```typescript
// Logistics & Fleet
apiKey: "strat_abc123...",   // paste Swift Cargo api_key here

// Aviation Operations
apiKey: "strat_def456...",   // paste Sky Route api_key here

// Emergency Medicine
apiKey: "strat_ghi789...",   // paste Metro Health api_key here
```

The dashboard calls `POST /tenants/token` at runtime to issue fresh JWTs for Alice and Bob on every page load. These API keys ship in the browser bundle, so only use demo tenants here.

### 5. Start the dashboard

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## How It Works

### Profile boot sequence

Opening the dashboard boots all three workspaces in parallel. For each one it:

1. Issues fresh JWTs for Alice and Bob simultaneously via `Promise.all`, each with their role in that workspace
2. Opens two authenticated WebSocket connections
3. Fetches the active blueprint from the backend — uploads the pre-baked config if none exists
4. Fetches existing entities for the tenant — seeds demo data if there are none

If the backend is asleep, a notice explains that waking it can take up to a minute.

Boot progress is logged to the telemetry terminal at the bottom of the screen.

### Dual operator columns

Alice and Bob each hold an independent WebSocket connection authenticated to the same tenant stream. Both columns render the same entity list. When either operator mutates an entity, the backend commits the change and emits it to the tenant's WebSocket room. Both connections receive the event and update — no polling, no manual refresh.

### Collision simulation

Clicking **Simulate Collision Race** does the following:

1. Re-fetches the latest entity versions from the database
2. Finds an entity with a transition both operators' roles can make — adds one if none is left
3. Fires two conflicting mutations via `Promise.all` — Alice and Bob both target the same entity at the same version number with different payloads
4. One write lands first and commits. The other hits the OCC version guard and receives a `409 MUTATION_COLLISION`
5. The winning column gets a green **committed** badge. The losing column gets a red **rejected** badge, and the terminal logs both the commit and the version rejection

### Telemetry terminal

Events are classified and color-coded:

| Color | Level | Meaning |
|---|---|---|
| Blue | INFO | Workspace boots and switches, dispatched mutations |
| Green | COMMIT | Successful DB mutations with version numbers |
| Crimson | COLLISION | 409 rejections, with the stale version |
| Neutral | TELEMETRY | Blueprint and entity loading, collision race summary |
| Red | ERROR | Failed boots and mutations |

The terminal is append-only and capped at 500 lines. It auto-scrolls to the latest event.

---

## Industry Profiles

Three pre-baked workspace configurations ship with the dashboard. Each has a complete blueprint contract, realistic seed entities, and domain-appropriate state machines.

**Logistics & Fleet** (`swiftcargo-99`)
Tracks dispatch orders through: `pending → assigned → in_transit → delivered`

**Aviation Operations** (`skyroute-77`)
Tracks flight turnarounds through: `landed → deboarding → cleaning → fueling → boarding → departed`

**Emergency Medicine** (`metrohealth-55`)
Tracks ER triage cases through: `waiting → triage → assessment → treatment → discharged`

All three workspaces stay connected, so switching between them is instant. Entities seeded under one profile are never visible from another — tenant isolation is enforced at the database query level on the backend.

---

## Available Scripts

```bash
npm run dev      # Start development server
npm run build    # Build for production
npm start        # Start production server
```

---

## Related

- [Stratum Backend](https://github.com/OgheneDev/stratum-backend) — the engine this dashboard connects to
- [Stratum README](https://github.com/OgheneDev/stratum-backend#readme) — full API reference, architecture notes, and setup guide
