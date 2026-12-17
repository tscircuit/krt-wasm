import type { SimplifiedPcbTrace } from "tscircuit"
import type { KiCadRoutingToolsAutorouterOptions } from "../src/index"

type Trace = SimplifiedPcbTrace
type TraceId = Trace["pcb_trace_id"]
type BranchFragments = [Trace | undefined, Trace | undefined]
type RecoveryCandidate = { traces: Trace[]; addedTraceIds: Set<TraceId> }
type NetName = string
export type RecoveryPoint = { x: number; y: number; layer: string; pcb_port_id?: string }
export type RecoveryLink = { name: NetName; from: RecoveryPoint; to: RecoveryPoint; width?: number }

export type RouteLink = (
  link: RecoveryLink,
  settings: { retained: Trace[]; options: KiCadRoutingToolsAutorouterOptions; margin: number },
) => Trace[]

type RecoveryContext = {
  routeLink: RouteLink
  allowsPartialRouting: (traces: Trace[]) => boolean
  getNetName: (name: NetName | undefined) => NetName | undefined
  getTerminal: (point: RecoveryPoint, net: NetName) => RecoveryPoint
}

const branchCounts = [1, 2, 3, 4, 5, 6, 8, 10]
const affectedCopperRadius = 1.8
const wholeBranchPenalty = 0.95
const localCutRadius = 1.1
const localCutPenalty = 0.63

export function distanceToSegment(
  { p, a, b }: { p: RecoveryPoint; a: RecoveryPoint; b: RecoveryPoint },
): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const squaredLength = dx * dx + dy * dy
  const fraction = squaredLength
    ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / squaredLength))
    : 0
  return Math.hypot(p.x - a.x - fraction * dx, p.y - a.y - fraction * dy)
}

function distanceToCopper(
  { origin, differentLayerPenalty }: { origin: RecoveryPoint; differentLayerPenalty: number },
  trace: Trace,
): number {
  let nearest = Infinity
  for (const [index, point] of trace.route.entries()) {
    if (point.route_type === "via") {
      const distance = Math.hypot(point.x - origin.x, point.y - origin.y)
      nearest = Math.min(nearest, distance - (trace.viaDiameter ?? 0.3) / 2)
      continue
    }
    if (point.route_type !== "wire") continue
    const next = trace.route[index + 1]
    const distance = next?.route_type === "wire" && next.layer === point.layer
      ? distanceToSegment({ p: origin, a: point, b: next })
      : Math.hypot(point.x - origin.x, point.y - origin.y)
    const layerPenalty = point.layer === origin.layer ? 0 : differentLayerPenalty
    nearest = Math.min(nearest, distance - point.width / 2 + layerPenalty)
  }
  return nearest
}

function cutAroundEndpoint(
  trace: Trace,
  { origin, radius }: { origin: RecoveryPoint; radius: number },
): BranchFragments {
  const indices = trace.route.flatMap((point, index) =>
    "x" in point && Math.hypot(point.x - origin.x, point.y - origin.y) <= radius ? [index] : [],
  )
  let start: number
  let end: number
  if (indices.length) {
    start = indices[0] - 1
    end = indices[indices.length - 1] + 1
  } else {
    // A compacted segment can cross the repair area with both vertices outside.
    start = trace.route.findIndex((point, index) => {
      const next = trace.route[index + 1]
      return point.route_type === "wire" && next?.route_type === "wire" &&
        next.layer === point.layer && distanceToSegment({ p: origin, a: point, b: next }) <= radius
    })
    if (start < 0) return [undefined, undefined]
    end = start + 1
  }
  while (start > 0 && trace.route[start].route_type !== "wire") start--
  while (end < trace.route.length - 1 && trace.route[end].route_type !== "wire") end++

  const before = trace.route.slice(0, Math.max(0, start + 1))
  const after = trace.route.slice(end)
  return [
    before.length >= 2 ? { ...trace, pcb_trace_id: `${trace.pcb_trace_id}_part_0`, route: before } : undefined,
    after.length >= 2 ? { ...trace, pcb_trace_id: `${trace.pcb_trace_id}_part_1`, route: after } : undefined,
  ]
}

function restoreDisplacedBranches(
  { candidate, displaced, settings }: {
    candidate: Trace[]
    displaced: Array<{ original: Trace; fragments: BranchFragments }>
    settings: { options: KiCadRoutingToolsAutorouterOptions; margin: number }
  },
  context: RecoveryContext,
): Trace[] {
  let traces = candidate
  for (const { original, fragments } of displaced) {
    const fragmentIds = new Set<TraceId>(fragments.flatMap((fragment) => fragment?.pcb_trace_id ?? []))
    const originalTraceRestored = [
      ...traces.filter((trace) => !fragmentIds.has(trace.pcb_trace_id)),
      original,
    ]
    if (context.allowsPartialRouting(originalTraceRestored)) {
      traces = originalTraceRestored
      continue
    }

    const net = context.getNetName(original.connection_name)
    const wires = original.route.filter((point) => point.route_type === "wire")
    const [leading, trailing] = fragments
    const from = leading?.route.at(-1) ?? wires[0]
    const to = trailing?.route[0] ?? wires.at(-1)
    if (!net || wires.length < 2 || from?.route_type !== "wire" || to?.route_type !== "wire") continue

    const replacement = context.routeLink({
      name: net,
      from: context.getTerminal(from, net),
      to: context.getTerminal(to, net),
      width: Math.max(...wires.map((point) => point.width)),
    }, { ...settings, retained: traces })
    if (replacement.length && context.allowsPartialRouting([...traces, ...replacement])) {
      traces = [...traces, ...replacement]
    }
  }
  return traces
}

/**
 * Try moving nearby generated branches around either terminal. The input
 * obstacles and preloaded copper stay in the KRT solve during every trial.
 */
export function* rerouteBlockedLink(
  { link, traces, protectedTraceIds, options, mode }: {
    link: RecoveryLink
    traces: Trace[]
    protectedTraceIds: ReadonlySet<TraceId>
    options: KiCadRoutingToolsAutorouterOptions
    mode: "whole_branches" | "local_cuts"
  },
  context: RecoveryContext,
): Generator<RecoveryCandidate> {
  const radius = mode === "local_cuts" ? localCutRadius : affectedCopperRadius
  const layerPenalty = mode === "local_cuts" ? localCutPenalty : wholeBranchPenalty
  const linkNet = context.getNetName(link.name)
  const movable = traces.filter((trace) =>
    !protectedTraceIds.has(trace.pcb_trace_id) &&
    context.getNetName(trace.connection_name) !== linkNet,
  )
  const settings = { options, margin: 4 }
  const originalIds = new Set<TraceId>(traces.map((trace) => trace.pcb_trace_id))
  for (const origin of [link.from, link.to]) {
    const nearby = movable
      .map((trace) => ({ trace, distance: distanceToCopper({ origin, differentLayerPenalty: layerPenalty }, trace) }))
      .filter((entry) => entry.distance < affectedCopperRadius)
      .sort((a, b) => a.distance - b.distance)
      .map(({ trace }) => trace)
    for (const count of branchCounts) {
      if (count > nearby.length) break
      const removed = new Set(nearby.slice(0, count))
      const displaced = Array.from(removed, (original): { original: Trace; fragments: BranchFragments } => ({
        original,
        fragments: mode === "local_cuts" ? cutAroundEndpoint(original, { origin, radius }) : [undefined, undefined],
      }))
      const retained = [
        ...traces.filter((trace) => !removed.has(trace)),
        ...displaced.flatMap(({ fragments }) => fragments.flatMap((fragment) => fragment ?? [])),
      ]
      for (const direction of [link, { ...link, from: link.to, to: link.from }]) {
        const added = context.routeLink(direction, { ...settings, retained })
        if (!added.length) continue
        const candidate = [...retained, ...added]
        if (!context.allowsPartialRouting(candidate)) continue
        const recovered = restoreDisplacedBranches({ candidate, displaced, settings }, context)
        const fragmentIds = new Set<TraceId>(displaced.flatMap(({ fragments }) =>
          fragments.flatMap((fragment) => fragment?.pcb_trace_id ?? []),
        ))
        const addedTraceIds = new Set(recovered
          .map((trace) => trace.pcb_trace_id)
          .filter((id) => !originalIds.has(id) && !fragmentIds.has(id)))
        yield { traces: recovered, addedTraceIds }
      }
    }
  }
}
