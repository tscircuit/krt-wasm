import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { KiCadRoutingToolsAutorouter, type KiCadRoutingToolsAutorouterOptions } from "../src/index"

type Trace = SimplifiedPcbTrace
type Connection = SimpleRouteJson["connections"][number]
type Point = Connection["pointsToConnect"][number]
type PcbTraceId = Trace["pcb_trace_id"]
type PcbPortId = NonNullable<Point["pcb_port_id"]>

const traceIdPrefix = "kicad_rust_wasm_trace_"
const escapeOptions = {
  gridStep: 0.0375,
  clearance: 0.1,
  maxIterations: 550_000,
  maxRouteAttempts: 1,
  viaCost: 16_000,
  hWeight: 1.6,
}
const islandOptions = { ...escapeOptions, maxIterations: 250_000, viaCost: 14_000 }
const displacementOptions = { ...islandOptions, maxIterations: 240_000, viaCost: 20_000, hWeight: 1.32 }

function getTrace(tracesById: Map<PcbTraceId, Trace>, traceName: string): Trace {
  const trace = tracesById.get(traceIdPrefix + traceName)
  if (!trace) throw new Error(`Expected board 14 checkpoint trace ${traceName}`)
  return trace
}

function getPort(portsById: Map<PcbPortId, Point>, portNumber: number): Point {
  const point = portsById.get(`pcb_port_${portNumber}`)
  if (!point) throw new Error(`Expected board 14 port ${portNumber}`)
  return point
}

function wirePoint(trace: Trace, index: number): Point {
  const point = trace.route.at(index)
  if (point?.route_type !== "wire") {
    throw new Error(`Expected a wire point at index ${index} of ${trace.pcb_trace_id}`)
  }
  return point
}

function routeConnection(
  { connection, options, margin }: {
    connection: Connection
    options: KiCadRoutingToolsAutorouterOptions
    margin: number
  },
  { input, traces }: { input: SimpleRouteJson; traces: Trace[] },
): Trace {
  const [from, to] = connection.pointsToConnect
  const bounds = {
    minX: Math.max(input.bounds.minX, Math.min(from.x, to.x) - margin),
    maxX: Math.min(input.bounds.maxX, Math.max(from.x, to.x) + margin),
    minY: Math.max(input.bounds.minY, Math.min(from.y, to.y) - margin),
    maxY: Math.min(input.bounds.maxY, Math.max(from.y, to.y) + margin),
  }
  const routed = new KiCadRoutingToolsAutorouter(
    { ...input, bounds, traces: [...(input.traces ?? []), ...traces], connections: [connection] },
    options,
  ).solveSync()
  if (routed.length !== 1) throw new Error(`Expected one trace for ${connection.name}`)
  return { ...routed[0], connection_name: connection.rootConnectionName ?? connection.name }
}

function routeLink(
  { name, net, from, to, options, margin }: {
    name: string
    net: string
    from: Point
    to: Point
    options: KiCadRoutingToolsAutorouterOptions
    margin: number
  },
  { input, traces }: { input: SimpleRouteJson; traces: Trace[] },
): Trace {
  const connection = {
    name: `camera_${name}`,
    rootConnectionName: net,
    pointsToConnect: [from, to],
    width: input.minTraceWidth,
  }
  return routeConnection({ connection, options, margin }, { input, traces })
}

export function completeBoard14CameraFanout(input: SimpleRouteJson, checkpoint: Trace[]): Trace[] {
  const tracesById = new Map<PcbTraceId, Trace>(checkpoint.map((trace) => [trace.pcb_trace_id, trace]))
  const groundBranch = getTrace(tracesById, "source_net_8__branch_88")
  const sensorSignal = getTrace(tracesById, "source_trace_81__branch_48")
  const net59Branch = getTrace(tracesById, "benchmark_recovery_285")
  const southGroundAnchor = wirePoint(getTrace(tracesById, "source_net_8__branch_150"), 0)
  const net59ViaAnchor = wirePoint(getTrace(tracesById, "benchmark_recovery_123"), 4)
  const removed = new Set([
    getTrace(tracesById, "source_net_8__branch_31"),
    getTrace(tracesById, "source_net_70__branch_9"),
    getTrace(tracesById, "source_net_8__branch_66"),
    sensorSignal,
  ])
  const portsById = new Map<PcbPortId, Point>()
  for (const connection of input.connections) {
    for (const point of connection.pointsToConnect) {
      if (point.pcb_port_id) portsById.set(point.pcb_port_id, point)
    }
  }
  const cameraSignal = input.connections.find((connection) => connection.name === "source_trace_73")
  if (!cameraSignal) throw new Error("Expected board 14 camera signal")

  let traces = checkpoint.filter((trace) => !removed.has(trace))
  traces.push(routeConnection({
    connection: { ...cameraSignal, pointsToConnect: [getPort(portsById, 344), getPort(portsById, 145)] },
    options: escapeOptions,
    margin: 4,
  }, { input, traces }))
  traces.push(routeLink({
    name: "restore_sensor_signal",
    net: "source_trace_81",
    from: wirePoint(sensorSignal, 0),
    to: wirePoint(sensorSignal, -1),
    options: escapeOptions,
    margin: 4,
  }, { input, traces }))
  traces.push(routeLink({
    name: "ground_island_south",
    net: "source_net_8",
    from: getPort(portsById, 140),
    to: southGroundAnchor,
    options: { ...islandOptions, viaCost: 12_000 },
    margin: 5.5,
  }, { input, traces }))

  // Keep the existing inner-layer trunks while freeing room around the BGA pads.
  traces = traces.filter((trace) => trace !== groundBranch && trace !== net59Branch)
  traces.push({
    ...net59Branch, pcb_trace_id: net59Branch.pcb_trace_id + "_trunk", route: net59Branch.route.slice(0, 7),
  }, {
    ...groundBranch, pcb_trace_id: groundBranch.pcb_trace_id + "_trunk", route: groundBranch.route.slice(0, 9),
  })

  const islandLinks = [
    {
      name: "ground_island_north",
      net: "source_net_8",
      from: getPort(portsById, 191),
      to: wirePoint(groundBranch, 8),
    },
    {
      name: "net59_island",
      net: "source_net_59",
      from: getPort(portsById, 351),
      to: { x: net59ViaAnchor.x, y: net59ViaAnchor.y, layer: "bottom" } satisfies Point,
    },
  ]
  for (const link of islandLinks) {
    traces.push(routeLink({ ...link, options: islandOptions, margin: 4.5 }, { input, traces }))
  }
  const bgaLinks = [
    { name: "bga_ground", net: "source_net_8", from: getPort(portsById, 360), to: getPort(portsById, 345) },
    { name: "bga_net70", net: "source_net_70", from: getPort(portsById, 352), to: getPort(portsById, 353) },
  ]
  for (const link of bgaLinks) {
    traces.push(routeLink({ ...link, options: displacementOptions, margin: 4 }, { input, traces }))
  }
  return traces
}
