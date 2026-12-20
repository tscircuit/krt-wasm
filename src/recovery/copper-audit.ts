import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { expandObstacleConnectedToSameNetIds } from "../routing-input.js"

type Point = { x: number; y: number }
type Capsule = { kind: "capsule"; start: Point; end: Point; radius: number }
type Rect = { kind: "rect"; points: [Point, Point, Point, Point] }
type Shape = Capsule | Rect
type Copper = {
  id: number
  shape: Shape
  root: string
  layers: string[]
  generated: boolean
  via?: boolean
  traceId?: string
  ports?: string[]
  bbox: { left: number; right: number; bottom: number; top: number }
}
type Diagnostic = { source_trace_id?: string; pcb_trace_error_id: string; pcb_port_ids?: string[] }

const epsilon = 1e-7
const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x

function pointSegmentDistance(point: Point, start: Point, end: Point): number {
  const edge = subtract(end, start)
  const offset = subtract(point, start)
  const length = dot(edge, edge)
  const t = length > 0 ? Math.max(0, Math.min(1, dot(edge, offset) / length)) : 0
  return Math.hypot(offset.x - t * edge.x, offset.y - t * edge.y)
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const u = subtract(b, a)
  const v = subtract(d, c)
  const w = subtract(c, a)
  const direction = cross(u, v)
  if (Math.abs(direction) > 1e-18) {
    const along = cross(w, v) / direction
    const across = cross(w, u) / direction
    if (along >= 0 && along <= 1 && across >= 0 && across <= 1) return 0
  }
  return Math.min(
    pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b),
  )
}

function contains(rect: Rect, point: Point): boolean {
  return rect.points.every((start, i) =>
    cross(subtract(rect.points[(i + 1) % 4], start), subtract(point, start)) >= -epsilon
  )
}

function capsuleRectDistance(capsule: Capsule, rect: Rect): number {
  if (contains(rect, capsule.start) || contains(rect, capsule.end)) return -capsule.radius
  let distance = Infinity
  for (let i = 0; i < 4; i++) {
    distance = Math.min(distance,
      segmentDistance(capsule.start, capsule.end, rect.points[i], rect.points[(i + 1) % 4]))
  }
  return distance - capsule.radius
}

function copperDistance(first: Shape, second: Shape): number {
  if (first.kind === "capsule" && second.kind === "capsule") {
    return segmentDistance(first.start, first.end, second.start, second.end) - first.radius - second.radius
  }
  if (first.kind === "capsule" && second.kind === "rect") return capsuleRectDistance(first, second)
  if (first.kind === "rect" && second.kind === "capsule") return capsuleRectDistance(second, first)
  if (first.kind !== "rect" || second.kind !== "rect") return Infinity
  if (contains(first, second.points[0]) || contains(second, first.points[0])) return 0
  let distance = Infinity
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      distance = Math.min(distance, segmentDistance(
        first.points[i], first.points[(i + 1) % 4], second.points[j], second.points[(j + 1) % 4]))
    }
  }
  return distance
}

function boundingBox(shape: Shape): Copper["bbox"] {
  const points = shape.kind === "rect" ? shape.points : [shape.start, shape.end]
  const radius = shape.kind === "rect" ? 0 : shape.radius
  return {
    left: Math.min(...points.map(p => p.x)) - radius, right: Math.max(...points.map(p => p.x)) + radius,
    bottom: Math.min(...points.map(p => p.y)) - radius, top: Math.max(...points.map(p => p.y)) + radius,
  }
}

export function createCopperAudit(input: SimpleRouteJson, clearance: number) {
  const normalized = expandObstacleConnectedToSameNetIds(input)
  const netById = new Map<string, string>()
  const connectionsByName = new Map(normalized.connections.map(connection => [connection.name, connection]))
  for (const connection of normalized.connections) {
    const root = connection.rootConnectionName ?? connection.name
    for (const id of [connection.name, root, connection.source_trace_id]) {
      if (id) netById.set(id, root)
    }
    for (const point of connection.pointsToConnect) {
      for (const id of [point.pointId, point.pcb_port_id]) {
        if (id) netById.set(id, root)
      }
    }
  }
  const layers = ["top", ...Array.from({ length: Math.max(0, input.layerCount - 2) }, (_, i) => `inner${i + 1}`),
    ...(input.layerCount > 1 ? ["bottom"] : [])]
  const viaPadDiameter = (input as SimpleRouteJson & { minViaPadDiameter?: number })
    .minViaPadDiameter ?? input.minViaDiameter ?? 0.3
  const fixed: Copper[] = []
  const padsByPort = new Map<string, Copper[]>()
  for (const [id, obstacle] of normalized.obstacles.entries()) {
    const angle = (obstacle.ccwRotationDegrees ?? 0) * Math.PI / 180
    const cosine = Math.cos(angle)
    const sine = Math.sin(angle)
    const corner = (x: number, y: number) => ({
      x: obstacle.center.x + cosine * x - sine * y,
      y: obstacle.center.y + sine * x + cosine * y,
    })
    const w = obstacle.width / 2
    const h = obstacle.height / 2
    const shape: Shape = String(obstacle.type) === "oval" && Math.abs(w - h) <= epsilon
      ? { kind: "capsule", start: obstacle.center, end: obstacle.center, radius: w }
      : { kind: "rect", points: [corner(-w, -h), corner(w, -h), corner(w, h), corner(-w, h)] }
    const roots = obstacle.connectedTo.flatMap(id => netById.get(id) ?? [])
    const pad = {
      id, shape, root: roots[0] ?? `fixed-obstacle-${id}`, generated: false, bbox: boundingBox(shape),
      layers: obstacle.layers.length ? obstacle.layers : layers, ports: obstacle.connectedTo,
    }
    fixed.push(pad)
    for (const port of obstacle.connectedTo) {
      if (!netById.has(port)) continue
      const pads = padsByPort.get(port) ?? []
      pads.push(pad)
      padsByPort.set(port, pads)
    }
  }
  return (traces: SimplifiedPcbTrace[]): { errors: Diagnostic[] } => {
    const copper = [...fixed]
    const addTrace = (trace: SimplifiedPcbTrace, generated: boolean) => {
      const root = netById.get(trace.connection_name ?? "") ?? netById.get(trace.source_trace_id ?? "") ??
        trace.connection_name ?? trace.pcb_trace_id
      const add = (shape: Shape, traceLayers: string[], via = false) => {
        copper.push({ id: copper.length, shape, root, layers: traceLayers, traceId: trace.pcb_trace_id,
          generated, via, bbox: boundingBox(shape) })
      }
      const viaLayerSpan = (fromLayer: string, toLayer: string): string[] => {
        const fromIndex = layers.indexOf(fromLayer)
        const toIndex = layers.indexOf(toLayer)
        if (fromIndex < 0 || toIndex < 0) return layers
        return layers.slice(Math.min(fromIndex, toIndex), Math.max(fromIndex, toIndex) + 1)
      }
      for (const [i, point] of trace.route.entries()) {
        if (point.route_type === "via") {
          add(
            { kind: "capsule", start: point, end: point, radius: (trace.viaDiameter ?? viaPadDiameter) / 2 },
            viaLayerSpan(point.from_layer, point.to_layer),
            true,
          )
        }
        const next = trace.route[i + 1]
        if (!next) continue
        if (point.route_type === "wire" && next.route_type === "wire" && point.layer === next.layer) {
          add({ kind: "capsule", start: point, end: next, radius: point.width / 2 }, [point.layer])
        } else if (
          point.route_type === "wire" &&
          next.route_type === "via" &&
          (point.x !== next.x || point.y !== next.y) &&
          viaLayerSpan(next.from_layer, next.to_layer).includes(point.layer)
        ) {
          add({ kind: "capsule", start: point, end: next, radius: point.width / 2 }, [point.layer])
        } else if (
          point.route_type === "via" &&
          next.route_type === "wire" &&
          (point.x !== next.x || point.y !== next.y) &&
          viaLayerSpan(point.from_layer, point.to_layer).includes(next.layer)
        ) {
          add({ kind: "capsule", start: point, end: next, radius: next.width / 2 }, [next.layer])
        }
      }
    }
    for (const trace of input.traces ?? []) addTrace(trace, false)
    for (const trace of traces) addTrace(trace, true)
    const errors: Diagnostic[] = []
    const parent = copper.map(c => c.id)
    const root = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]]
        i = parent[i]
      }
      return i
    }
    const overlaps = new Set<string>()
    for (const layer of layers) {
      const active: Copper[] = []
      const ordered = copper.filter(c => c.layers.includes(layer)).sort((a, b) => a.bbox.left - b.bbox.left)
      for (const shape of ordered) {
        while (active.length && active[0].bbox.right + clearance < shape.bbox.left) active.shift()
        for (const other of active) {
          if (other.bbox.right + clearance < shape.bbox.left ||
              other.bbox.bottom - clearance > shape.bbox.top || shape.bbox.bottom - clearance > other.bbox.top) continue
          const sameNet = shape.root === other.root
          const needsClearance = !sameNet || (shape.via && other.via)
          if (!needsClearance && root(shape.id) === root(other.id)) continue
          const distance = copperDistance(shape.shape, other.shape)
          if (sameNet && distance <= epsilon) parent[root(shape.id)] = root(other.id)
          if (needsClearance && (shape.generated || other.generated) && distance < clearance - epsilon) {
            const id = `copper_clearance_${shape.traceId ?? shape.id}_${other.traceId ?? other.id}`
            if (!overlaps.has(id)) {
              overlaps.add(id)
              errors.push({ pcb_trace_error_id: id })
            }
          }
        }
        active.push(shape)
      }
    }
    for (const connection of connectionsByName.values()) {
      if (connection.pointsToConnect.length < 2) continue
      const net = connection.rootConnectionName ?? connection.name
      const represented = copper.some(c => c.traceId && c.root === net)
      if (!represented) continue
      const terminalGroups = new Map<number, string[]>()
      let missingIndex = -1
      for (const terminal of connection.pointsToConnect) {
        const id = terminal.pcb_port_id ?? terminal.pointId
        if (!id) continue
        const point = { kind: "capsule" as const, start: terminal, end: terminal, radius: 0 }
        const pads = padsByPort.get(id)?.filter(pad =>
          pad.root === net && (!terminal.layer || pad.layers.includes(terminal.layer)) &&
          copperDistance(pad.shape, point) <= epsilon) ?? []
        const candidates = pads.length ? pads : copper.filter(part =>
          part.root === net && (!terminal.layer || part.layers.includes(terminal.layer)) &&
          copperDistance(part.shape, point) <= epsilon)
        const group = candidates.length ? root(candidates[0].id) : missingIndex--
        const members = terminalGroups.get(group) ?? []
        members.push(id)
        terminalGroups.set(group, members)
      }
      if (terminalGroups.size <= 1) continue
      const islands = [...terminalGroups.values()].sort((a, b) => b.length - a.length)
      for (const port of islands.slice(1).flat()) {
        errors.push({ source_trace_id: connection.name, pcb_trace_error_id: `missing_connection_${connection.name}_${port}`,
          pcb_port_ids: [port] })
      }
    }
    return { errors }
  }
}
