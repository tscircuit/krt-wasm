import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { KiCadRoutingToolsAutorouter, type KiCadRoutingToolsAutorouterOptions } from "../src/index"

type Trace = SimplifiedPcbTrace
type Connection = SimpleRouteJson["connections"][number]
type Point = Connection["pointsToConnect"][number]

const prefix = "kicad_rust_wasm_trace_"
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

function wirePoint(trace: Trace, index: number): Point {
  const point = trace.route.at(index)
  if (point?.route_type !== "wire") {
    throw new Error(`Expected a wire point at index ${index} of ${trace.pcb_trace_id}`)
  }
  return point
}

export function completeCameraFanout(input: SimpleRouteJson, checkpoint: Trace[]) {
  const byId = new Map(checkpoint.map((trace) => [trace.pcb_trace_id, trace]))
  const getTrace = (name: string) => {
    const trace = byId.get(prefix + name)
    if (!trace) throw new Error(`Expected board 14 checkpoint trace ${name}`)
    return trace
  }
  const groundBranch = getTrace("source_net_8__branch_88")
  const pin81 = getTrace("source_trace_81__branch_48")
  const net59Branch = getTrace("benchmark_recovery_285")
  const removed = new Set([
    getTrace("source_net_8__branch_31"),
    getTrace("source_net_70__branch_9"),
    getTrace("source_net_8__branch_66"),
    pin81,
  ])
  let traces = checkpoint.filter((trace) => !removed.has(trace))
  const portById = new Map(input.connections.flatMap((connection) =>
    connection.pointsToConnect.map((point) => [point.pcb_port_id, point] as const),
  ))
  const port = (id: number) => {
    const point = portById.get(`pcb_port_${id}`)
    if (!point) throw new Error(`Expected board 14 port ${id}`)
    return point
  }
  const add = (connection: Connection, options: KiCadRoutingToolsAutorouterOptions, margin: number) => {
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
    traces.push({
      ...routed[0],
      connection_name: connection.rootConnectionName ?? connection.name,
    })
  }
  const link = (
    name: string, net: string, from: Point, to: Point,
    options: KiCadRoutingToolsAutorouterOptions, margin: number,
  ) => add({ name: `camera_${name}`, rootConnectionName: net,
    pointsToConnect: [from, to], width: input.minTraceWidth }, options, margin)

  const cameraSignal = input.connections.find((connection) => connection.name === "source_trace_73")
  if (!cameraSignal) throw new Error("Expected board 14 camera signal")
  add({ ...cameraSignal, pointsToConnect: [port(344), port(145)] }, escapeOptions, 4)
  link("restore_sensor_signal", "source_trace_81", wirePoint(pin81, 0), wirePoint(pin81, -1), escapeOptions, 4)
  link("ground_island_south", "source_net_8", port(140), { x: -41.7, y: -5.775, layer: "top" },
    { ...islandOptions, viaCost: 12_000 }, 5.5)

  // Keep the existing inner-layer trunks while freeing room around the BGA pads.
  traces = traces.filter((trace) => trace !== groundBranch && trace !== net59Branch)
  traces.push({
    ...net59Branch, pcb_trace_id: net59Branch.pcb_trace_id + "_trunk", route: net59Branch.route.slice(0, 7),
  }, {
    ...groundBranch, pcb_trace_id: groundBranch.pcb_trace_id + "_trunk", route: groundBranch.route.slice(0, 9),
  })
  link("ground_island_north", "source_net_8", port(191), wirePoint(groundBranch, 8), islandOptions, 4.5)
  link("net59_island", "source_net_59", port(351), { x: -33.9375, y: -0.075, layer: "bottom" },
    islandOptions, 4.5)
  link("bga_ground", "source_net_8", port(360), port(345), displacementOptions, 4)
  link("bga_net70", "source_net_70", port(352), port(353), displacementOptions, 4)
  return traces
}
