import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -3, maxX: 3, minY: -2, maxY: 2 },
  obstacles: [],
  connections: [
    { name: "long", pointsToConnect: [topPoint(-3, 0), topPoint(3, 0)] },
    { name: "crossing", pointsToConnect: [topPoint(0, -1), topPoint(0, 1)] },
  ],
}
const routingOptions = { gridStep: 0.1, clearance: 0.1, maxRouteAttempts: 1, maxRipUpAttempts: 2 }

test("moves a blocking route and restores both connections", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
