import { expect, test } from "bun:test"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"
import "./fixtures/svg-snapshot-matcher"

const point = (x: number, y: number, pointId: string) => ({ x, y, pointId, layer: "top" })

const pad = (
  x: number, y: number, width: number, height: number, ccwRotationDegrees: number, ...connectedTo: string[]
) => ({
  type: "rect" as const, center: { x, y }, width, height, ccwRotationDegrees, layers: ["top"], connectedTo,
})

// Two traces escaping parallel rotated pads from dataset 18 sample004.
const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -7, maxX: 2, minY: 1, maxY: 8 },
  obstacles: [
    pad(-4.902757, 2.203103, 0.875, 0.25, 225),
    pad(-5.256311, 2.556656, 0.875, 0.25, 225, "a"),
    pad(-5.609864, 2.910210, 0.875, 0.25, 225, "c"),
    pad(0.111928, 3.467872, 0.4, 1.9, 315, "d"),
  ],
  connections: [
    { name: "first", pointsToConnect: [point(-5.256311, 2.556656, "a"), point(-1.585128, 5.164928, "b")] },
    { name: "second", pointsToConnect: [point(-5.609864, 2.910210, "c"), point(0.111928, 3.467872, "d")] },
  ],
}

test("a rotated pad escape retains its bend when the trace is simplified", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions: { clearance: 0.1 } }))
    .toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
