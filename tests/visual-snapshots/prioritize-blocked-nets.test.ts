import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const pad = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
  type: "rect" as const, center: { x, y }, width, height, layers: ["top"], connectedTo: [],
})

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -5, maxX: 5, minY: -3, maxY: 3 },
  obstacles: [
    pad({ x: 0, y: 0, width: 2, height: 10 }),
    pad({ x: 3.5, y: 0, width: 3, height: 10 }),
  ],
  connections: [
    { name: "A", pointsToConnect: [topPoint(-5, 0), topPoint(-1.2, 0)] },
    { name: "B", pointsToConnect: [topPoint(-3, -1), topPoint(-3, 1)] },
    { name: "D", pointsToConnect: [topPoint(1.5, -1), topPoint(1.5, 1)] },
    { name: "C", pointsToConnect: [topPoint(1.2, 0), topPoint(1.8, 0)] },
  ],
}
const routingOptions = { gridStep: 0.05, clearance: 0.1, maxIterations: 100_000, maxRouteAttempts: 5 }

test("routes both narrow rooms with congestion-aware ordering", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
