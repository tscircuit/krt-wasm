import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 2,
  minTraceWidth: 0.15,
  bounds: { minX: -3, maxX: 3, minY: -1, maxY: 1 },
  obstacles: [],
  connections: [{ name: "clock", pointsToConnect: [topPoint(-2.5, 0), topPoint(2.5, 0)] }],
  buses: undefined,
}

test("routes an explicit phase with an undefined buses field", async () => {
  await expect(renderRoutingRepro({ inputSrj })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
