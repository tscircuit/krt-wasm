import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import type { KiCadRoutingToolsAutorouterOptions } from "../index.js"
import { createCopperAudit, getTerminalId } from "./copper-audit.js"
import { distanceToSegment, rerouteBlockedLink, type RecoveryLink } from "./reroute-blocked-link.js"
import { findUnrepresentedNets } from "./find-unrepresented-nets.js"
import { expandObstacleConnectedToSameNetIds } from "../routing-input.js"

type Point = { x: number; y: number; layer: string; pcb_port_id?: string; pointId?: string }
type Trace = SimplifiedPcbTrace
type Diagnostic = { source_trace_id?: string; pcb_trace_error_id?: string; pcb_port_ids?: string[] }
type Link = RecoveryLink & { score: number }
type TraceId = Trace["pcb_trace_id"]
type NetName = string

interface RoutingRecovery {
  traces: Trace[]
  attempts: number
  recoveryAttempts: number
  recoveryCandidates: number
}

export function finishRouting(
  input: SimpleRouteJson,
  initialTraces: Trace[],
  clearance: number,
  gridStep: number,
  solveLocal: (input: SimpleRouteJson, options: KiCadRoutingToolsAutorouterOptions) => Trace[],
): RoutingRecovery | undefined {
  const localOptions = {
    gridStep, clearance, maxIterations: 130_000,
    maxRouteAttempts: 1, viaCost: 12_000, hWeight: 1.6,
  }
  const displacementOptions = { ...localOptions, maxIterations: 240_000, viaCost: 20_000, hWeight: 1.32 }
  const connectionsByName = new Map(input.connections.map((connection) => [connection.name, connection]))
  const normalizedInput = expandObstacleConnectedToSameNetIds(input)
  const canonicalNames = new Map(normalizedInput.connections.map(c => [c.name, c.rootConnectionName ?? c.name]))
  const canonicalName = (name: string | undefined) => name && (canonicalNames.get(name) ?? name)
  const layers = ["top", ...Array.from({ length: Math.max(0, input.layerCount - 2) }, (_, i) => `inner${i + 1}`),
    ...(input.layerCount > 1 ? ["bottom"] : [])]

  let traces = initialTraces
  const evaluate = createCopperAudit(input, clearance)
  const isMissingPort = (error: Diagnostic) =>
    error.pcb_trace_error_id?.startsWith("missing_connection_") && Boolean(error.pcb_port_ids?.length)
  let errors = evaluate(traces).errors

  let attempts = 0
  const maximumLocalSolves = 1200
  let solveLimit = maximumLocalSolves
  function routeLink(
    { from, to, name, width }: RecoveryLink,
    { retained, options, margin }: {
      retained: Trace[]
      options: KiCadRoutingToolsAutorouterOptions
      margin: number
    },
  ): Trace[] {
    if (attempts >= solveLimit) return []
    const bounds = {
      minX: Math.max(input.bounds.minX, Math.min(from.x, to.x) - margin),
      maxX: Math.min(input.bounds.maxX, Math.max(from.x, to.x) + margin),
      minY: Math.max(input.bounds.minY, Math.min(from.y, to.y) - margin),
      maxY: Math.min(input.bounds.maxY, Math.max(from.y, to.y) + margin),
    }
    const original = connectionsByName.get(name)
    const connection = {
      name: `krt_recovery_${attempts++}`,
      rootConnectionName: name,
      pointsToConnect: [from, to],
      width: width ?? original?.width,
      nominalTraceWidth: original?.nominalTraceWidth,
    }
    try {
      return solveLocal(
        { ...input, bounds, traces: [...(input.traces ?? []), ...retained], connections: [connection] },
        options,
      ).map(trace => ({ ...trace, connection_name: name }))
    } catch (error) {
      if (!String(error).startsWith("KRT GridRouter exhausted route-plan retries")) throw error
      return []
    }
  }

  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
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
    const missingByNet = new Map<NetName, Set<string>>()
    for (const error of errors) {
      if (!isMissingPort(error) || !error.source_trace_id || !error.pcb_port_ids) continue
      const ids = missingByNet.get(error.source_trace_id) ?? new Set<string>()
      for (const id of error.pcb_port_ids) ids.add(id)
      missingByNet.set(error.source_trace_id, ids)
    }
    return [...missingByNet].flatMap(([name, ids]) => {
      const connection = connectionsByName.get(name)
      if (!connection) return []
      const connected: Point[] = []
      const missingById = new Map<string, Point>()
      for (const point of connection.pointsToConnect) {
        const id = getTerminalId(point)
        if (id && ids.has(id)) missingById.set(id, point)
        else connected.push(point)
      }
      const missing = [...ids].flatMap(id => missingById.get(id) ?? [])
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

  function addLinks(
    getCandidates: () => Link[],
    { options = localOptions, margin = 5.5 }: {
      options?: KiCadRoutingToolsAutorouterOptions
      margin?: number
    } = {},
  ) {
    for (let pass = 0; pass < 12 && errors.length && errors.every(isMissingPort); pass++) {
      const seen = new Set<string>()
      const links = getCandidates().sort((a, b) => a.score - b.score)
      let improved = false
      for (const link of links) {
        const key = JSON.stringify([link.name, link.from, link.to])
        if (seen.has(key)) continue
        seen.add(key)
        const added = routeLink(link, { retained: traces, options, margin })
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
          if (intermediate.some(e => !isMissingPort(e) || e.pcb_port_ids?.includes(getTerminalId(from) ?? ""))) continue
          const restored = routeLink({ name: trace.connection_name, from: start, to: end }, { retained: withLink, options: displacementOptions, margin: 4 })
          if (!restored.length) continue
          const candidate = [...withLink, ...restored]
          const diagnostics = evaluate(candidate).errors
          if (diagnostics.length >= errors.length || !diagnostics.every(isMissingPort)) continue
          traces = candidate
          errors = diagnostics

          return
        }
      }
    }
  }

  const connectionByNet = new Map<NetName, SimpleRouteJson["connections"][number]>()
  for (const connection of input.connections) {
    const net = canonicalName(connection.name)!
    if (connection.pointsToConnect.length >= (connectionByNet.get(net)?.pointsToConnect.length ?? 0)) {
      connectionByNet.set(net, connection)
    }
  }

  function getRecoveryLinks(unrepresented: string[]): RecoveryLink[] {
    const absent = new Set(unrepresented.map(canonicalName))
    const links: RecoveryLink[] = []
    for (const name of absent) {
      if (!name) continue
      const connection = connectionByNet.get(name)
      if (!connection) continue
      const [to, ...missing] = connection.pointsToConnect
      if (!to) continue
      for (const from of missing.slice(0, 3)) {
        links.push({ name: connection.name, from, to, width: connection.width })
      }
    }

    for (const { name, missing, connected } of openNets()) {
      const net = canonicalName(name)
      if (!net || absent.has(net)) continue
      const connection = connectionByNet.get(net)
      if (!connection) continue
      for (const from of missing.slice(0, 3)) {
        const targets = [...connected].sort((a, b) => distance(from, a) - distance(from, b))
        for (const to of targets.slice(0, 3)) {
          links.push({ name: connection.name, from, to, width: connection.width })
        }
      }
    }
    return links
  }

  const maxRecoveryDepth = 2
  const maxRecoverySolves = 950
  const maxRecoveryCandidates = 15
  let recoveryCandidates = 0
  let recoveryStart = 0

  const islandRecoveryOptions = { ...localOptions, maxIterations: 250_000, viaCost: 14_000 }

  function getTerminal(point: Point, net: NetName): Point {
    const connection = connectionByNet.get(net)
    return connection?.pointsToConnect.find((terminal) =>
      getTerminalId(terminal) && point.layer === terminal.layer &&
      distance(point, terminal) < localOptions.gridStep * 0.8,
    ) ?? point
  }

  function repairIncomplete(
    depth: number,
    protectedTraceIds: ReadonlySet<TraceId>,
  ): boolean {
    const unrepresented = findUnrepresentedNets(input, traces)
    if (!errors.length && !unrepresented.length) return true
    if (depth >= maxRecoveryDepth || !errors.every(isMissingPort)) return false
    const baselineTraces = traces
    const baselineErrors = errors
    const missingNets = new Set(openNets().map(({ name }) => canonicalName(name))).size
    const partialNet = unrepresented.length === 0
    const recoveryOptions = {
      ...localOptions,
      gridStep: partialNet ? localOptions.gridStep * (2 / 3) : localOptions.gridStep,
      maxIterations: 240_000,
      hWeight: 1.55,
      viaCost: partialNet ? 22_000 : 18_000,
    }

    for (const link of getRecoveryLinks(unrepresented)) {
      const candidates = rerouteBlockedLink({
        link,
        traces: baselineTraces,
        protectedTraceIds,
        options: recoveryOptions,
        mode: partialNet ? "local_cuts" : "whole_branches",
      }, {
        routeLink,
        allowsPartialRouting: (candidate) => evaluate(candidate).errors.every(isMissingPort),
        getNetName: canonicalName,
        getTerminal,
      })
      for (const candidate of candidates) {
        if (recoveryCandidates >= maxRecoveryCandidates) break
        recoveryCandidates++
        traces = candidate.traces
        errors = evaluate(traces).errors
        addLinks(directLinks, { options: islandRecoveryOptions, margin: 4.5 })
        const missingAfterDirect = findUnrepresentedNets(input, traces)
        if (!errors.length && !missingAfterDirect.length) return true

        // A formerly absent net can trade a missing pad on a neighbouring net.
        // Keep the new copper during the next bounded repair to avoid undoing it.
        if (missingAfterDirect.length < unrepresented.length &&
          repairIncomplete(depth + 1, new Set([...protectedTraceIds, ...candidate.addedTraceIds]))) return true

        addLinks(islandLinks, { options: islandRecoveryOptions, margin: 4.5 })
        const missingAfterIslands = findUnrepresentedNets(input, traces)
        if (!errors.length && !missingAfterIslands.length) return true
        const stillOpen = new Set(openNets().map(({ name }) => canonicalName(name))).size
        if (missingAfterIslands.length === unrepresented.length && stillOpen < missingNets &&
          repairIncomplete(depth + 1, new Set([...protectedTraceIds, ...candidate.addedTraceIds]))) return true

        traces = baselineTraces
        errors = baselineErrors
      }
      if (recoveryCandidates >= maxRecoveryCandidates || attempts - recoveryStart >= maxRecoverySolves) break
    }
    return false
  }

  addLinks(directLinks)
  addLinks(islandLinks)
  if (errors.length && errors.every(isMissingPort)) moveBlockingBranch()

  recoveryStart = attempts
  solveLimit = Math.min(maximumLocalSolves, recoveryStart + maxRecoverySolves)
  if (errors.length || findUnrepresentedNets(input, traces).length) repairIncomplete(0, new Set())


  if (errors.length || findUnrepresentedNets(input, traces).length) return
  return { traces, attempts, recoveryAttempts: attempts - recoveryStart, recoveryCandidates }
}
