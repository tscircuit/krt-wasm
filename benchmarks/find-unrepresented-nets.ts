import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { expandObstacleConnectedToSameNetIds } from "../src/routing-input"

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
  const represented = new Set<NetName>()
  for (const trace of normalized.traces ?? []) {
    if (trace.connection_name && hasRoutedCopper(trace)) represented.add(trace.connection_name)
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
