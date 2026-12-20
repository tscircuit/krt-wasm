import type { SimpleRouteJson } from "tscircuit"

type NetAliasId = string

export function expandObstacleConnectedToSameNetIds(
  input: SimpleRouteJson,
): SimpleRouteJson {
  const obstacles = input.obstacles
  const parent = new Map<NetAliasId, NetAliasId>()

  for (const obstacle of obstacles) {
    const connectedTo = getConnectedToIds(obstacle)
    if (connectedTo.length === 0) continue

    getSameNetRoot(parent, connectedTo[0])
    for (let i = 1; i < connectedTo.length; i++) {
      unionSameNetIds(parent, { firstId: connectedTo[0], secondId: connectedTo[i] })
    }
  }

  // Source connections define electrical identity too. Give routed copper
  // the same canonical net identity already used for pad obstacles.
  for (const connection of input.connections) {
    const ids = [
      connection.name,
      connection.source_trace_id,
      connection.rootConnectionName,
      ...connection.pointsToConnect.flatMap((point) => [
        point.pointId,
        point.pcb_port_id,
      ]),
    ].filter(isNonEmptyNetId)
    if (ids.length === 0) continue

    getSameNetRoot(parent, ids[0])
    for (let i = 1; i < ids.length; i++) {
      unionSameNetIds(parent, { firstId: ids[0], secondId: ids[i] })
    }
  }

  const idsByRoot = new Map<NetAliasId, NetAliasId[]>()
  for (const id of parent.keys()) {
    const root = getSameNetRoot(parent, id)
    const ids = idsByRoot.get(root)
    if (ids) {
      ids.push(id)
    } else {
      idsByRoot.set(root, [id])
    }
  }

  const normalizedObstacles = obstacles.map((obstacle) => {
    const connectedTo = getConnectedToIds(obstacle)
    if (connectedTo.length === 0) {
      if (Array.isArray(obstacle?.connectedTo) && obstacle.connectedTo.length > 0) {
        return {
          ...obstacle,
          connectedTo: [],
        }
      }
      return obstacle
    }

    const sameNetIds =
      idsByRoot.get(getSameNetRoot(parent, connectedTo[0])) ?? connectedTo
    if (
      Array.isArray(obstacle.connectedTo) &&
      obstacle.connectedTo.length === connectedTo.length &&
      sameNetIds.length === connectedTo.length
    ) {
      return obstacle
    }

    return {
      ...obstacle,
      connectedTo: [...sameNetIds],
    }
  })

  return {
    ...input,
    obstacles: normalizedObstacles,
    connections: input.connections.map((connection) => {
      const canonicalId = isNonEmptyNetId(connection.name)
        ? getSameNetRoot(parent, connection.name)
        : connection.rootConnectionName
      return {
        ...connection,
        rootConnectionName: canonicalId,
      }
    }),
    traces: input.traces?.map((trace) => ({
      ...trace,
      connection_name:
        isNonEmptyNetId(trace.connection_name) &&
        parent.has(trace.connection_name)
          ? getSameNetRoot(parent, trace.connection_name)
          : trace.connection_name,
    })),
  }
}

function isNonEmptyNetId(id: unknown): id is string {
  return typeof id === "string" && id.trim().length > 0
}

function getSameNetRoot(parent: Map<NetAliasId, NetAliasId>, id: string): string {
  const currentParent = parent.get(id)
  if (currentParent === undefined) {
    parent.set(id, id)
    return id
  }

  let root = currentParent
  while (parent.get(root) !== undefined && parent.get(root) !== root) {
    root = parent.get(root)!
  }

  let current = id
  while (parent.get(current) !== undefined && parent.get(current) !== root) {
    const next = parent.get(current)!
    parent.set(current, root)
    current = next
  }

  return root
}

function unionSameNetIds(
  parent: Map<NetAliasId, NetAliasId>,
  { firstId, secondId }: { firstId: NetAliasId; secondId: NetAliasId },
) {
  const rootA = getSameNetRoot(parent, firstId)
  const rootB = getSameNetRoot(parent, secondId)
  if (rootA !== rootB) {
    parent.set(rootB, rootA)
  }
}

function getConnectedToIds(
  obstacle: SimpleRouteJson["obstacles"][number],
): string[] {
  if (!Array.isArray(obstacle?.connectedTo)) return []

  const ids: string[] = []
  for (const id of obstacle.connectedTo) {
    if (isNonEmptyNetId(id) && !ids.includes(id)) {
      ids.push(id)
    }
  }
  return ids
}
