import { getSvgFromGraphicsObject, type GraphicsObject } from "graphics-debug"
import { applyToPoints, rotateDEG } from "transformation-matrix"
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { KiCadRoutingToolsAutorouter, type KiCadRoutingToolsAutorouterOptions } from "../../../src/index"

export type RoutingReproInput = Omit<SimpleRouteJson, "obstacles"> & {
  obstacles: Array<Omit<SimpleRouteJson["obstacles"][number], "type"> & {
    type: "rect" | "oval"
  }>
}

type RoutingOptions = KiCadRoutingToolsAutorouterOptions & {
  maxIterationsCeiling?: number
  maxRouteAttempts?: number
  maxRipUpAttempts?: number
}

const topCopperColor = "#b91c1c"
const bottomCopperColor = "#1d4ed8"
const retainedCopperColor = "#475569"

function addTrace(
  { trace, retained, viaDiameter }: { trace: SimplifiedPcbTrace; retained: boolean; viaDiameter: number },
  graphics: Required<Pick<GraphicsObject, "lines" | "circles">>,
): void {
  for (const [index, point] of trace.route.entries()) {
    if (point.route_type === "via") {
      graphics.circles.push({
        center: point,
        radius: viaDiameter / 2,
        fill: retained ? retainedCopperColor : "#0e7490",
        stroke: "#0f172a",
      })
    }
    const next = trace.route[index + 1]
    if (point.route_type !== "wire" || next?.route_type !== "wire" || point.layer !== next.layer) continue
    graphics.lines.push({
      points: [point, next],
      strokeWidth: point.width,
      strokeColor: retained ? retainedCopperColor : point.layer === "top" ? topCopperColor : bottomCopperColor,
      ...(point.layer === "top" ? {} : { strokeDash: "6 3" }),
    })
  }
}

export function renderRoutingRepro(
  { inputSrj, routingOptions }: { inputSrj: RoutingReproInput; routingOptions?: RoutingOptions },
): string {
  const { minX, minY, maxX, maxY } = inputSrj.bounds
  const width = maxX - minX
  const height = maxY - minY
  const terminalRadius = inputSrj.minTraceWidth * 0.43
  const padColor = "#cbd5e1"
  const graphics: Required<Pick<GraphicsObject, "lines" | "rects" | "circles" | "polygons">> = {
    lines: [],
    rects: [{
      center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      width,
      height,
      stroke: "#94a3b8",
      fill: "none",
    }],
    circles: [],
    polygons: [],
  }
  for (const obstacle of inputSrj.obstacles) {
    const { center, width, height, ccwRotationDegrees = 0 } = obstacle
    if (obstacle.type === "oval" && width === height) {
      graphics.circles.push({ center, radius: width / 2, fill: padColor, stroke: retainedCopperColor })
    } else {
      const corners = [-1, 1].flatMap((x) =>
        (x < 0 ? [-1, 1] : [1, -1]).map((y) => ({
          x: center.x + x * width / 2, y: center.y + y * height / 2,
        })),
      )
      const padRotation = rotateDEG(ccwRotationDegrees, center.x, center.y)
      graphics.polygons.push({
        points: applyToPoints(padRotation, corners),
        fill: padColor,
        stroke: retainedCopperColor,
      })
    }
  }
  for (const connection of inputSrj.connections) {
    for (const point of connection.pointsToConnect) {
      graphics.circles.push({ center: point, radius: terminalRadius, fill: "#0f172a" })
    }
  }

  let routedTraces: SimplifiedPcbTrace[] = []
  let completed = false
  try {
    // The published SRJ type excludes oval obstacles. KRT accepts their raw shape.
    routedTraces = new KiCadRoutingToolsAutorouter(inputSrj as SimpleRouteJson, routingOptions).solveSync()
    completed = true
  } catch (error) {
    const message = String(error)
    if (!message.includes("KRT GridRouter") && !message.startsWith("Invalid SimpleRouteJson:")) throw error
  }
  for (const trace of inputSrj.traces ?? []) {
    addTrace({ trace, retained: true, viaDiameter: trace.viaDiameter ?? 0.3 }, graphics)
  }
  for (const trace of routedTraces) {
    addTrace({ trace, retained: false, viaDiameter: 0.3 }, graphics)
  }
  const branchCount = routedTraces.length
  const branchLabel = completed ? `${branchCount} routed ${branchCount === 1 ? "branch" : "branches"}` : "Routing failed"
  const svg = getSvgFromGraphicsObject(graphics, {
    backgroundColor: "white",
    svgWidth: 620,
    svgHeight: 330,
  })
  const caption = `<text x="310" y="26" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#0f172a">${branchLabel}</text>`
  return svg
    .replace(/<script\b[\s\S]*?<\/script>/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace("</svg>", `${caption}</svg>`)
    .trim() + "\n"
}
