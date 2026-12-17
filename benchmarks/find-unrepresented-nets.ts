import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { expandObstacleConnectedToSameNetIds } from "../src/routing-input"

// Relaxed DRC starts from emitted traces, so also check the input nets that
// require copper. This coverage check complements the physical DRC.
export function findUnrepresentedNets(
  input: SimpleRouteJson,
  routedTraces: SimplifiedPcbTrace[],
): string[] {
  const normalized = expandObstacleConnectedToSameNetIds({
    ...input,
    traces: [...(input.traces ?? []), ...routedTraces],
  })
  const represented = new Set<string>()
  for (const trace of normalized.traces ?? []) {
    if (trace.connection_name && trace.route.length > 1) represented.add(trace.connection_name)
  }

  const missing = new Map<string, string>()
  for (const connection of normalized.connections) {
    const net = connection.rootConnectionName ?? connection.name
    if (represented.has(net) || missing.has(net)) continue
    const [first, ...others] = connection.pointsToConnect
    if (others.some(point => point.x !== first.x || point.y !== first.y || point.layer !== first.layer)) {
      missing.set(net, connection.name)
    }
  }
  return [...missing.values()]
}
