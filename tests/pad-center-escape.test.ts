import {expect, test} from "bun:test"
import {KiCadRoutingToolsAutorouter} from "../src/index"

test("an interior BGA pad can change layer when every planar exit is trapped", () => {
  const obstacles = []
  for (let x=-2; x<=2; x++) for (let y=-2; y<=2; y++) {
    obstacles.push({type: "rect", center: {x: x*0.5,y: y*0.5}, width: 0.25, height: 0.25,
      layers: ["top"], connectedTo: [x===0 && y===0 ? "P" : `foreign_${x}_${y}`]})
  }
  const traces = new KiCadRoutingToolsAutorouter({layerCount: 2, minTraceWidth: 0.1,
    bounds: {minX: -3,maxX: 3,minY: -3,maxY: 3}, obstacles,
    connections: [{name: "signal",pointsToConnect: [
      {x: 0,y: 0,layer: "top",pointId: "P"}, {x: 2,y: 0,layer: "bottom"},
    ]}],
  }, {gridStep: 0.05,clearance: 0.1}).solveSync()
  expect(traces).toHaveLength(1)
  const vias = traces[0].route.filter(p => p.route_type === "via")
  expect(vias.some(p => Math.abs(p.x) <= 0.125 && Math.abs(p.y) <= 0.125)).toBe(true)
  for (const via of vias) for (const obstacle of obstacles) {
    if (obstacle.connectedTo[0] === "P") continue
    const dx = Math.max(Math.abs(via.x-obstacle.center.x)-0.125, 0)
    const dy = Math.max(Math.abs(via.y-obstacle.center.y)-0.125, 0)
    expect(Math.hypot(dx,dy)-0.15).toBeGreaterThanOrEqual(0.1-1e-9)
  }
})
