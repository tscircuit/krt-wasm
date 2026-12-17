import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -3, maxX: 3, minY: -1, maxY: 2 },
  obstacles: [],
  connections: [{
    name: "signal",
    pointsToConnect: [topPoint(-2, 0), topPoint(0, 1), topPoint(2, 0)],
  }],
}

test("keeps multi-pin terminals as distinct branch endpoints", async () => {
  await expect(renderRoutingRepro({ inputSrj })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
