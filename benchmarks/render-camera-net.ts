import { resolve } from "node:path"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { applyToPoint, compose, scale, translate } from "transformation-matrix"

const [evaluator, board, routes, output] = process.argv.slice(2)
if (!evaluator || !board || !routes || !output) {
  throw new Error("Usage: bun benchmarks/render-camera-net.ts <autorouter checkout> <board SRJ> <route JSON> <output SVG>")
}

const { evaluateRelaxedDrc } = await import(resolve(evaluator, "lib/testing/evaluate-relaxed-drc.ts"))
const inputSrj = await Bun.file(board).json()
const { traces } = await Bun.file(routes).json()
const { circuitJson } = evaluateRelaxedDrc({ inputSrj, srjWithPointPairs: inputSrj, routedTraces: traces })

const viewport = { minX: -35.5, minY: -0.25, maxX: -27, maxY: 5 }
const width = 680
const height = 420
const pixelsPerMm = width / (viewport.maxX - viewport.minX)
const boardToSvgTransform = compose(
  scale(pixelsPerMm, -pixelsPerMm),
  translate(-viewport.minX, -viewport.maxY),
)
type Point = { x: number; y: number }
type Segment = Point & { route_type: string; layer?: string }
type Element = Point & { type: string; route?: Segment[]; source_trace_id?: string }
const project = (point: Point): Point => applyToPoint(boardToSvgTransform, point)
function nearby(element: Element) {
  if (["pcb_smtpad", "pcb_plated_hole", "pcb_via"].includes(element.type)) {
    return element.x >= viewport.minX - 1 && element.x <= viewport.maxX + 1 &&
      element.y >= viewport.minY - 1 && element.y <= viewport.maxY + 1
  }
  if (element.type !== "pcb_trace" || !element.route?.length) return false
  const xs = element.route.map((point) => point.x)
  const ys = element.route.map((point) => point.y)
  return Math.min(...xs) <= viewport.maxX && Math.max(...xs) >= viewport.minX &&
    Math.min(...ys) <= viewport.maxY && Math.max(...ys) >= viewport.minY
}
const svg = convertCircuitJsonToPcbSvg(circuitJson.filter(nearby), {
  viewport, width, height,
  includeVersion: false,
  showSolderMask: false,
  backgroundColor: "white",
})
const signalNames = new Set(["source_trace_73", "source_net_73"])
const signalCopper = (circuitJson as Element[]).filter((element) =>
  element.type === "pcb_trace" && signalNames.has(element.source_trace_id ?? ""),
)
const signal = inputSrj.connections.find((connection: { name: string }) => connection.name === "source_trace_73")
if (!signal) throw new Error("Camera signal was absent from the input")

const route = signalCopper.flatMap((trace) => (trace.route ?? []).flatMap((point, index) => {
  const next = trace.route?.[index + 1]
  if (point.route_type !== "wire" || next?.route_type !== "wire" || point.layer !== next.layer) return []
  const a = project(point)
  const b = project(next)
  const geometry = `x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"`
  return [`<line ${geometry} stroke="white" stroke-width="7"/><line ${geometry} stroke="#9c1781" stroke-width="4"/>`]
})).join("")
const pads = (signal.pointsToConnect as Point[]).map((terminal) => {
  const { x, y } = project(terminal)
  return `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="white" stroke-width="6"/><circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#9c1781" stroke-width="3"/>`
}).join("")
const overlay = `<g stroke-linecap="round">${route}${pads}</g>`
await Bun.write(output, svg.replace("</svg>", `${overlay}</svg>\n`))
