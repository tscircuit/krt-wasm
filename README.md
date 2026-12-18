# @tscircuit/krt-wasm

This package is a fork of [KiCad Routing Tools](https://github.com/drandyhaas/KiCadRoutingTools) adapted to run inside tscircuit as a custom autorouter.

The current routing core comes from [KiCad Routing Tools v0.24.18](https://github.com/drandyhaas/KiCadRoutingTools/releases/tag/v0.24.18). Call `getKiCadRoutingToolsVersion()` to read the upstream version from the loaded WASM binary.

The fork keeps the upstream Rust `GridRouter` core and exposes it through WASM for tscircuit's `autorouter={{ algorithmFn }}` API. It is not a full port of the KiCad plugin or the Python command-line tools.

## Install

```bash
bun add @tscircuit/krt-wasm
```

## Usage

```tsx
import { createKiCadRoutingToolsAutorouter } from "@tscircuit/krt-wasm"

export default () => (
  <board
    width="34mm"
    height="22mm"
    layers={4}
    autorouter={{
      algorithmFn: createKiCadRoutingToolsAutorouter(),
    }}
  >
    {/* components and traces */}
  </board>
)
```

`maxIterations` is the initial per-segment search budget. Set
`maxIterationsCeiling` above it to enable upstream adaptive budget extensions
while the search makes progress toward its target. The default ceiling is zero
(disabled), preserving the existing fixed limit. A search-limit error reports
the connection, segment, and iteration count; it does not prove the route is
impossible. An exhausted search is reported separately.

`maxRouteAttempts` bounds whole-board route plans on the starting grid (default 12). The first four
retain the existing fixed orderings. Additional attempts prioritize nets that
were blocked, building their larger connected branches before their aliases.
Each attempt starts from the original input and retained traces; failed or
partial routing is never returned as a successful result. Set it to 4 to keep
the previous retry budget. Explicit bus-member order is preserved.

`maxRipUpAttempts` optionally adds a bounded recovery pass for boards without
explicit buses after the normal route plans fail. It finds which routed nets
block a failed connection, removes their generated copper, and reroutes them.
Retained input copper stays fixed. The default is zero, and the router only
returns success after every net has been routed. `ripUpCongestionCost` (default
zero) adds a per-cell cost near movable copper during the trial search. A
positive value favors routes that need fewer existing traces moved.

When the starting grid runs out of route plans, KRT retries at finer
resolutions. For independent nets it can give longer searches more time,
change its layer preferences, or move generated copper and restore the displaced
branches. Routing keeps the requested clearance, trace widths and retained
copper. Buses keep their ordered planning. If the retry limit is reached with
open branches, the autorouter reports a failure.

For boards without buses, the default solver can finish a partial branch
layout by joining separate copper islands and moving nearby generated
traces. It validates clearance and all required connections before
returning the repaired layout. Routing phases with explicit retry budgets
continue to use those budgets.

KRT uses the board's `defaultObstacleMargin` when supplied. A higher
`clearance` option can make the rule stricter. The fallback is 0.20 mm when
neither setting is supplied.

Specifying `maxRouteAttempts` or `maxRipUpAttempts` selects the explicit routing
budget. Set `adaptiveRouting: false` to pin the starting grid, or
`adaptiveRouting: true` to allow the fallback with custom budgets.

## Build

```bash
bun install
bun run build
```

`bun run build` compiles the Rust router to WASM with `wasm-pack`, embeds the WASM loader in `pkg-node`, and builds the TypeScript wrapper in `dist`.

## What Is Implemented

- tscircuit `GenericLocalAutorouter` wrapper with `complete`, `error`, and `progress` events.
- `SimpleRouteJson` input support from tscircuit.
- Sequential routing of each tscircuit connection using the KRT Rust `GridRouter::route_multi` core.
- Multi-layer routing with via insertion.
- Layer names for `top`, `bottom`, and generated `innerN` layers.
- KiCad-style layer aliases for `F.Cu` and `B.Cu` in input layer fields.
- Rectangle, circular, and capsule-shaped oval obstacles from `SimpleRouteJson.obstacles`, including `ccwRotationDegrees` for obstacle occupancy and pad escapes.
- Obstacle layer filtering through `layer` or `layers`.
- Connected-obstacle exemptions for the net currently being routed.
- Routing bounds enforcement from `SimpleRouteJson.bounds`.
- Trace width selection from connection width, nominal width, or input defaults.
- Configurable grid step, clearance, max iterations, via cost, heuristic weight, turn cost, layer costs, layer direction preferences, and track margin.
- Explicit `SimpleRouteJson.buses` routing, with physical lane ordering, center-out routing, and upstream lane pricing around the preceding member.
- Existing `SimpleRouteJson.traces` are reserved during routing, including compacted tracks and vias. Root connection names allow a reroute to join its retained same-net copper.
- Blocked terminal escape candidates cannot override foreign-copper clearance.
- Fallback trace identifiers include the connection name so separate phases cannot replace each other.
- Basic post-processing to compact collinear route points and collapse very short same-layer tunnels.

## What Is Not Implemented

These upstream KiCad Routing Tools features are not available through this npm/WASM package:

- KiCad PCB parsing or writing.
- KiCad action plugin UI.
- Python CLI workflows such as `route.py`, `route_diff.py`, `route_planes.py`, and `route_disconnected_planes.py`.
- Differential-pair routing orchestration.
- Length matching, time matching, trombone generation, or impedance-controlled width calculation.
- BGA/QFN fanout generation.
- Power/ground plane generation, plane via stitching, plane region repair, or return-via placement.
- Rip-up and reroute orchestration across failed nets.
- MPS net ordering, target swap optimization, polarity swapping, or schematic synchronization.
- Polygonal or other curved obstacle geometry beyond rectangles and circular/capsule-shaped ovals.
- KiCad net classes, design-rule extraction, DRC reporting, or KiCad board-edge geometry parsing.

## Relationship To Upstream

Upstream KiCad Routing Tools is a KiCad-focused project with a Rust router, Python orchestration, KiCad file IO, and a KiCad plugin. This fork packages the Rust grid-router path for tscircuit so that tscircuit boards can call it directly during autorouting.

For KiCad usage, plugin installation, Python CLI commands, and the complete upstream feature set, use the original repository: https://github.com/drandyhaas/KiCadRoutingTools

## Upstream synchronization

The WASM routing kernel is pinned to upstream v0.24.18, commit
`e63874dfa7dd5845fb3fb1e4b51c823b40d36faf`. The Python-only board planning,
placement and rescue orchestration is not included in this adapter.

Upstream replaced path-attraction rewards with an added off-lane price. The
existing `busAttractionRadius` option controls the price ramp distance and
`busAttractionBonus` controls the off-lane cost. Routing geometry and performance
can change after this update. The adapter caches cell prices without changing
the cost calculation, and clears that cache when the lane changes.

The [dataset-18 follow-up](benchmarks/dataset18-followup.md) records 9/16 clean
passes for the tested candidate settings versus 16/16 for the default router,
with one separate stacked PR per routing or benchmark defect.
