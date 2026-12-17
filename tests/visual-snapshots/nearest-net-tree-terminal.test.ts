import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 2,
  minTraceWidth: 0.1,
  bounds: { minX: -3, maxX: 3, minY: -1, maxY: 3 },
  obstacles: [],
  connections: [{
    name: "signal",
    pointsToConnect: [topPoint(-2, 0), topPoint(2, 0), topPoint(-1, 2)],
  }],
}

test("joins a new branch from the nearest connected terminal", async () => {
  await expect(renderRoutingRepro({ inputSrj })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
