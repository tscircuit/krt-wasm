import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { expandObstacleConnectedToSameNetIds } from "../routing-input.js"

type NetName = SimpleRouteJson["connections"][number]["name"]
type ConnectionName = SimpleRouteJson["connections"][number]["name"]

function hasRoutedCopper({ route }: SimplifiedPcbTrace): boolean {
  return route.some((point, index) => {
    if (point.route_type === "via") return point.from_layer !== point.to_layer
    if (point.route_type !== "wire") return true
    const next = route[index + 1]
    return next?.route_type === "wire" && point.layer === next.layer &&
      (point.x !== next.x || point.y !== next.y)
  })
}

// Relaxed DRC starts from emitted traces, so also check the input nets that
// require copper. This coverage check complements the physical DRC.
export function findUnrepresentedNets(
  input: SimpleRouteJson,
  routedTraces: SimplifiedPcbTrace[],
): ConnectionName[] {
  const normalized = expandObstacleConnectedToSameNetIds({
    ...input,
    traces: [...(input.traces ?? []), ...routedTraces],
  })
  const netByAlias = new Map<string, NetName>()
  for (const connection of normalized.connections) {
    const net = connection.rootConnectionName ?? connection.name
    for (const alias of [connection.name, net, connection.source_trace_id]) {
      if (alias) netByAlias.set(alias, net)
    }
  }
  const represented = new Set<NetName>()
  for (const trace of normalized.traces ?? []) {
    if (!hasRoutedCopper(trace)) continue
    const traceWithSource = trace as SimplifiedPcbTrace & { source_trace_id?: string }
    const net =
      (trace.connection_name
        ? (netByAlias.get(trace.connection_name) ?? trace.connection_name)
        : undefined) ??
      (traceWithSource.source_trace_id
        ? netByAlias.get(traceWithSource.source_trace_id)
        : undefined)
    if (net) represented.add(net)
  }

  const missing = new Map<NetName, ConnectionName>()
  for (const connection of normalized.connections) {
    const net = connection.rootConnectionName ?? connection.name
    if (represented.has(net) || missing.has(net)) continue
    const [first, ...others] = connection.pointsToConnect
    if (first && others.some(point => point.x !== first.x || point.y !== first.y || point.layer !== first.layer)) {
      missing.set(net, connection.name)
    }
  }
  return [...missing.values()]
}
