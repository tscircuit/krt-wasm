import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const pad = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
  type: "rect" as const, center: { x, y }, width, height, layers: ["top"], connectedTo: [],
})

const terminals = [-4, 4, -3, 3].map((x, index) => ({
  ...topPoint(x, 0), pointId: `terminal_${index}`,
}))
const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.15,
  bounds: { minX: -5, maxX: 5, minY: -0.1, maxY: 0.1 },
  obstacles: terminals.map((terminal) => ({
    ...pad({ x: terminal.x, y: 0, width: 0.2, height: 0.2 }),
    connectedTo: [terminal.pointId, "signal"],
  })),
  connections: [
    { name: "outer", pointsToConnect: terminals.slice(0, 2) },
    { name: "inner", pointsToConnect: terminals.slice(2) },
  ],
}
const routingOptions = { clearance: 0.1, gridStep: 0.05 }

test("routes two aliases across shared same-net copper", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
