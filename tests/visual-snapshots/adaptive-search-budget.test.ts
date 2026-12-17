import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -5, maxX: 5, minY: -1, maxY: 1 },
  obstacles: [],
  connections: [{ name: "signal", pointsToConnect: [topPoint(-4, 0), topPoint(4, 0)] }],
}
const routingOptions = { maxIterations: 10, maxIterationsCeiling: 200 }

test("finishes a route with an adaptive search budget", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
