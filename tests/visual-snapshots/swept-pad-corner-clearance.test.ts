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
  bounds: { minX: 0, maxX: 0.2, minY: -0.2, maxY: 0 },
  obstacles: [pad({ x: -0.2, y: 0.2, width: 0.4, height: 0.4 })],
  connections: [{ name: "signal", pointsToConnect: [topPoint(0, -0.2), topPoint(0.2, 0)] }],
}
const routingOptions = { gridStep: 0.2, clearance: 0.1 }

test("keeps the full trace width clear of the pad corner", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
