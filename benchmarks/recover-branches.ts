import { resolve } from "node:path"
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { KiCadRoutingToolsAutorouter, type KiCadRoutingToolsAutorouterOptions } from "../src/index"
import { expandObstacleConnectedToSameNetIds } from "../src/routing-input"
import { completeBoard14CameraFanout } from "./complete-board14"
import { findUnrepresentedNets } from "./find-unrepresented-nets"

type Point = { x: number; y: number; layer: string; pcb_port_id?: string }
type Trace = SimplifiedPcbTrace
type NetName = string
type PcbPortId = NonNullable<Point["pcb_port_id"]>
type Diagnostic = { source_trace_id?: string; pcb_trace_error_id?: string; pcb_port_ids?: string[] }
type Link = { from: Point; to: Point; name: string; score: number }

const [checkpointModule, evaluator, board, output, cameraMode, beforeOutput, ...extraArgs] = process.argv.slice(2)
const completeCamera = cameraMode === "--complete-camera-board"
if (!checkpointModule || !evaluator || !board || !output || (cameraMode && !completeCamera) || extraArgs.length) {
  throw Error("Usage: bun benchmarks/recover-branches.ts <benchmark WASM grid_router.js> <autorouter checkout> <board SRJ> <output JSON> [--complete-camera-board [before JSON]]")
}

const { routeBranchCheckpoint } = await import(resolve(checkpointModule))
const { evaluateRelaxedDrc } = await import(resolve(evaluator, "lib/testing/evaluate-relaxed-drc.ts"))
const inputJson = await Bun.file(board).text()
if (completeCamera && Bun.CryptoHasher.hash("sha256", inputJson, "hex") !==
  "cd4fb3f2814dc459650c17ccc21bb1d72a852ab2301fa6c389c1f82305207919") {
  throw new Error("--complete-camera-board requires the pinned dataset-srj18 sample014.json")
}
const input: SimpleRouteJson = JSON.parse(inputJson)
const normalizedInput = expandObstacleConnectedToSameNetIds(input)
const canonicalNames = new Map(normalizedInput.connections.map(c => [c.name, c.rootConnectionName ?? c.name]))
const canonicalName = (name: string | undefined) => name && (canonicalNames.get(name) ?? name)
const points: Point[] = input.connections.flatMap(c => c.pointsToConnect)
const portsById = new Map(points.filter(p => p.pcb_port_id).map(p => [p.pcb_port_id, p]))
const layers = ["top", ...Array.from({ length: Math.max(0, input.layerCount - 2) }, (_, i) => `inner${i + 1}`), "bottom"]

const checkpointOptions = {
  gridStep: 0.075, clearance: 0.1, maxIterations: 500_000,
  viaCost: 24_000, ripUpCongestionCost: 4_000, hWeight: 1.8,
}
const maxBranchAttempts = 420
const localOptions = {
  gridStep: 0.0375, clearance: 0.1, maxIterations: 130_000,
  maxRouteAttempts: 1, viaCost: 12_000, hWeight: 1.6,
}
const displacementOptions = { ...localOptions, maxIterations: 240_000, viaCost: 20_000, hWeight: 1.32 }
const started = performance.now()
const checkpoint: { plannedBranches: number; routedBranches: number; traces: Trace[] } =
  routeBranchCheckpoint(normalizedInput, checkpointOptions, maxBranchAttempts)
let traces = checkpoint.traces
const evaluate = (candidate: Trace[]): { errors: Diagnostic[] } =>
  evaluateRelaxedDrc({ inputSrj: input, srjWithPointPairs: input, routedTraces: candidate })
const isMissingPort = (error: Diagnostic) =>
  error.pcb_trace_error_id?.startsWith("missing_connection_") && Boolean(error.pcb_port_ids?.length)
let errors = evaluate(traces).errors
console.log(`Checkpoint: ${checkpoint.routedBranches}/${checkpoint.plannedBranches} planned branches, ${errors.length} DRC errors`)

let attempts = 0
function routeLink(
  { from, to, name }: Pick<Link, "from" | "to" | "name">,
  { retained, options, margin }: {
    retained: Trace[]
    options: KiCadRoutingToolsAutorouterOptions
    margin: number
  },
): Trace[] {
  const bounds = {
    minX: Math.max(input.bounds.minX, Math.min(from.x, to.x) - margin),
    maxX: Math.min(input.bounds.maxX, Math.max(from.x, to.x) + margin),
    minY: Math.max(input.bounds.minY, Math.min(from.y, to.y) - margin),
    maxY: Math.min(input.bounds.maxY, Math.max(from.y, to.y) + margin),
  }
  const connection = {
    name: `benchmark_recovery_${attempts++}`, rootConnectionName: name,
    pointsToConnect: [from, to], width: input.minTraceWidth,
  }
  try {
    return new KiCadRoutingToolsAutorouter(
      { ...input, bounds, traces: [...(input.traces ?? []), ...retained], connections: [connection] },
      options,
    ).solveSync().map(trace => ({ ...trace, connection_name: name }))
  } catch (error) {
    if (!String(error).startsWith("KRT GridRouter exhausted route-plan retries")) throw error
    return []
  }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
function distanceToSegment({ p, a, b }: { p: Point; a: Point; b: Point }): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const squaredLength = dx * dx + dy * dy
  if (!squaredLength) return distance(p, a)
  const fraction = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / squaredLength))
  return Math.hypot(a.x + fraction * dx - p.x, a.y + fraction * dy - p.y)
}

function interiorPoints(
  { a, b, step, includeEndpoints = false }: { a: Point; b: Point; step: number; includeEndpoints?: boolean },
): Point[] {
  const segments = Math.max(1, Math.ceil(distance(a, b) / step))
  const results: Point[] = []
  for (let i = includeEndpoints ? 0 : 1; i < segments + Number(includeEndpoints); i++) {
    results.push({ x: a.x + (b.x - a.x) * i / segments, y: a.y + (b.y - a.y) * i / segments, layer: a.layer })
  }
  return results
}

function samples(trace: Trace): Point[] {
  return trace.route.flatMap((part, i) => {
    if (part.route_type === "via") return layers.map(layer => ({ x: part.x, y: part.y, layer }))
    if (part.route_type !== "wire") return []
    const next = trace.route[i + 1]
    return next?.route_type === "wire" && next.layer === part.layer
      ? [part, ...interiorPoints({ a: part, b: next, step: 0.18 })] : [part]
  })
}

function copperDistance(point: Point, trace: Trace) {
  let closest = Infinity
  for (let i = 0; i < trace.route.length; i++) {
    const part = trace.route[i]
    if (part.route_type === "via") {
      closest = Math.min(closest, Math.max(0, Math.hypot(point.x - part.x, point.y - part.y) - 0.14))
    }
    if (part.route_type !== "wire" || part.layer !== point.layer) continue
    const next = trace.route[i + 1]
    closest = Math.min(closest, next?.route_type === "wire" && next.layer === part.layer
      ? distanceToSegment({ p: point, a: part, b: next }) : distance(point, part))
  }
  return closest
}

function openNets() {
  const missingByNet = new Map<NetName, Set<PcbPortId>>()
  for (const error of errors) {
    if (!isMissingPort(error) || !error.source_trace_id || !error.pcb_port_ids) continue
    const ids = missingByNet.get(error.source_trace_id) ?? new Set<string>()
    for (const id of error.pcb_port_ids) ids.add(id)
    missingByNet.set(error.source_trace_id, ids)
  }
  return [...missingByNet].flatMap(([name, ids]) => {
    const connection = input.connections.find(c => c.name === name)
    if (!connection) return []
    const connected = connection.pointsToConnect.filter(p => !p.pcb_port_id || !ids.has(p.pcb_port_id))
    const missing = [...ids].flatMap(id => portsById.get(id) ?? [])
    return [{ name, connected, missing }]
  })
}

function directLinks(): Link[] {
  return openNets().flatMap(({ name, connected, missing }) => {
    const targets: Point[] = [...connected]
    for (const trace of traces.filter(t => t.connection_name === name)) {
      const endpoints = [trace.route[0], trace.route.at(-1)]
      if (!endpoints.some(end => end?.route_type === "wire" &&
        connected.some(p => p.layer === end.layer && distance(p, end) < 0.09))) continue
      for (let i = 1; i < trace.route.length; i++) {
        const a = trace.route[i - 1]
        const b = trace.route[i]
        if (a.route_type === "wire" && b.route_type === "wire" && a.layer === b.layer) {
          targets.push(...interiorPoints({ a, b, step: 0.25, includeEndpoints: true }))
        }
      }
    }
    return missing.flatMap(from => targets.map(to => ({
      name, from, to, score: distance(from, to) + (from.layer === to.layer ? 0 : 0.65),
    })).sort((a, b) => a.score - b.score).slice(0, 22))
  })
}

function islandLinks(): Link[] {
  return openNets().flatMap(({ name, connected, missing }) => {
    const netTraces = traces.filter(trace => canonicalName(trace.connection_name) === canonicalName(name))
    const traceSamples = netTraces.map(samples)
    const reached = new Set(netTraces.flatMap((trace, i) =>
      connected.some(point => copperDistance(point, trace) < 0.092) ? [i] : []))
    let changed = true
    while (changed) {
      changed = false
      for (let i = 0; i < netTraces.length; i++) {
        if (reached.has(i)) continue
        if ([...reached].some(index => traceSamples[index].some(point => copperDistance(point, netTraces[i]) < 0.078))) {
          reached.add(i)
          changed = true
        }
      }
    }
    const targets = [...connected, ...[...reached].flatMap(i => traceSamples[i])]
    const origins = [...missing, ...traceSamples.flatMap((points, i) =>
      !reached.has(i) && missing.some(point => copperDistance(point, netTraces[i]) < 0.11) ? points : [])]
    const links: Link[] = []
    const seen = new Set<string>()
    const bucket = (point: Point) => `${Math.round(point.x * 8)}:${Math.round(point.y * 8)}:${point.layer}`
    for (const from of origins) for (const to of targets) {
      const d = distance(from, to)
      if (d < 0.08 && from.layer === to.layer) continue
      const key = `${bucket(from)}=>${bucket(to)}`
      if (seen.has(key)) continue
      seen.add(key)
      links.push({ name, from, to, score: d + (from.layer === to.layer ? 0 : 0.45) })
    }
    return links.sort((a, b) => a.score - b.score).slice(0, 160)
  })
}

function addLinks(getCandidates: () => Link[]) {
  for (let pass = 0; pass < 12 && errors.length && errors.every(isMissingPort); pass++) {
    const seen = new Set<string>()
    const links = getCandidates().sort((a, b) => a.score - b.score)
    let improved = false
    for (const link of links) {
      const key = JSON.stringify([link.name, link.from, link.to])
      if (seen.has(key)) continue
      seen.add(key)
      const added = routeLink(link, { retained: traces, options: localOptions, margin: 5.5 })
      if (!added.length) continue
      const candidate = [...traces, ...added]
      const diagnostics = evaluate(candidate).errors
      if (diagnostics.length >= errors.length || !diagnostics.every(isMissingPort)) continue
      traces = candidate
      errors = diagnostics
      improved = true
      break
    }
    if (!improved) break
  }
}

function moveBlockingBranch() {
  for (const { name, connected, missing } of openNets()) for (const from of missing) {
    const blockers = traces.flatMap(trace => {
      if (canonicalName(trace.connection_name) === canonicalName(name)) return []
      const d = copperDistance(from, trace)
      return d < 1.25 ? [{ trace, d }] : []
    }).sort((a, b) => a.d - b.d).slice(0, 8)
    const targets = [
      ...[...connected].sort((a, b) => distance(from, a) - distance(from, b)),
      ...traces.filter(t => t.connection_name === name).flatMap(samples)
        .sort((a, b) => distance(from, a) - distance(from, b)).slice(0, 32),
    ]
    for (const { trace } of blockers) {
      const start = trace.route[0]
      const end = trace.route.at(-1)
      if (start?.route_type !== "wire" || end?.route_type !== "wire" || !trace.connection_name) continue
      const retained = traces.filter(t => t !== trace)
      for (const to of targets) {
        const added = routeLink({ name, from, to }, { retained, options: displacementOptions, margin: 4 })
        if (!added.length) continue
        const withLink = [...retained, ...added]
        const intermediate = evaluate(withLink).errors
        if (intermediate.some(e => !isMissingPort(e) || e.pcb_port_ids?.includes(from.pcb_port_id ?? ""))) continue
        const restored = routeLink({ name: trace.connection_name, from: start, to: end }, { retained: withLink, options: displacementOptions, margin: 4 })
        if (!restored.length) continue
        const candidate = [...withLink, ...restored]
        const diagnostics = evaluate(candidate).errors
        if (diagnostics.length >= errors.length || !diagnostics.every(isMissingPort)) continue
        traces = candidate
        errors = diagnostics
        console.log(`Moved ${trace.pcb_trace_id}; ${errors.length} DRC errors remain`)
        return
      }
    }
  }
}

addLinks(directLinks)
console.log(`Pad links: ${errors.length} DRC errors remain`)
addLinks(islandLinks)
console.log(`Island links: ${errors.length} DRC errors remain`)
if (errors.length && errors.every(isMissingPort)) moveBlockingBranch()

const beforeCamera = completeCamera ? traces : undefined
if (completeCamera && errors.length === 0) {
  traces = completeBoard14CameraFanout(input, traces)
  errors = evaluate(traces).errors
}

const unrepresentedNets = findUnrepresentedNets(input, traces)
const result = {
  board, kernel: (await import(resolve(checkpointModule))).upstream_version(),
  initialBranches: checkpoint.routedBranches, plannedBranches: checkpoint.plannedBranches,
  options: { checkpointOptions, maxBranchAttempts, localOptions, displacementOptions },
  attempts, elapsedMs: performance.now() - started, drcErrors: errors, unrepresentedNets,
}
if (errors.length || unrepresentedNets.length) {
  console.error(JSON.stringify(result, null, 2))
  process.exit(1)
}
if (beforeOutput && beforeCamera) {
  await Bun.write(beforeOutput, JSON.stringify({ traces: beforeCamera }))
}
await Bun.write(output, JSON.stringify({ ...result, traces }))
console.log(JSON.stringify(result, null, 2))
