import { expect, test } from "bun:test"
import type { SimplifiedPcbTrace } from "tscircuit"
import { rerouteBlockedLink } from "../benchmarks/reroute-blocked-link"

test("branch recovery can move a nearby trace while leaving protected copper in place", () => {
  const makeTrace = (name: string, x: number): SimplifiedPcbTrace => ({
    type: "pcb_trace",
    pcb_trace_id: name,
    connection_name: name,
    route: [
      { route_type: "wire", x, y: -0.5, layer: "top", width: 0.1 },
      { route_type: "wire", x, y: 0.5, layer: "top", width: 0.1 },
    ],
  })
  const fixed = makeTrace("fixed", 0)
  const blocker = makeTrace("blocker", 0.2)
  const other = makeTrace("other", 6)
  const connector = makeTrace("connector", 0.25)
  const replacement = makeTrace("replacement", 0.3)

  const result = rerouteBlockedLink({
    link: {
      name: "connector",
      from: { x: 0, y: 0, layer: "top" },
      to: { x: 2, y: 0, layer: "top" },
    },
    traces: [fixed, blocker, other],
    protectedTraceIds: new Set([fixed.pcb_trace_id]),
    options: { gridStep: 0.05, clearance: 0.1 },
    mode: "whole_branches",
  }, {
    routeLink: ({ name }, { retained }) => {
      if (!retained.includes(fixed)) throw new Error("Moved protected copper")
      return name === "blocker" ? [replacement] : [connector]
    },
    allowsPartialRouting: (traces) => !(traces.includes(blocker) && traces.includes(connector)),
    getNetName: (name) => name,
    getTerminal: (point) => point,
  }).next()

  expect(result.value).toEqual({
    traces: [fixed, other, connector, replacement],
    addedTraceIds: new Set(["connector", "replacement"]),
  })
})
