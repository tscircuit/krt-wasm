use super::*;
use std::collections::VecDeque;

type Cell = (i32, i32, u8);

struct Branch {
    original: usize,
    start: usize,
    end: usize,
    length: f64,
}

fn point_distance(a: &RoutePoint, b: &RoutePoint) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn planned_branches(input: &SimpleRouteJson) -> Vec<Branch> {
    // Plan explicit pairs first. Then join the terminal components of each
    // multi-pin connection, starting with its shortest remaining edges.
    let mut components = HashMap::new();
    let mut branches = Vec::new();
    let mut add = |original: usize, start: usize, end: usize| {
        let points = &input.connections[original].points_to_connect;
        let a = physical_root(&components, &terminal_key(&points[start]));
        let b = physical_root(&components, &terminal_key(&points[end]));
        if a != b {
            components.insert(b, a);
            branches.push(Branch {
                original,
                start,
                end,
                length: point_distance(&points[start], &points[end]),
            });
        }
    };
    for (original, connection) in input.connections.iter().enumerate() {
        if connection.points_to_connect.len() == 2 {
            add(original, 0, 1);
        }
    }
    for (original, connection) in input.connections.iter().enumerate() {
        let points = &connection.points_to_connect;
        if points.len() < 3 {
            continue;
        }
        let mut edges = Vec::new();
        for start in 0..points.len() {
            for end in start + 1..points.len() {
                let distance = point_distance(&points[start], &points[end]);
                let layer_penalty = if points[start].layer != points[end].layer {
                    0.5
                } else {
                    0.0
                };
                edges.push((start, end, distance + layer_penalty));
            }
        }
        edges.sort_by(|a, b| a.2.total_cmp(&b.2));
        for (start, end, _) in edges {
            add(original, start, end);
        }
    }
    branches
}

fn pressure_score(input: &SimpleRouteJson, point: &RoutePoint) -> f64 {
    input
        .obstacles
        .iter()
        .filter_map(|obstacle| {
            if point
                .layer
                .as_ref()
                .is_some_and(|layer| !obstacle.layers.contains(layer))
            {
                return None;
            }
            let dx = ((point.x - obstacle.center.x).abs() - obstacle.width / 2.0).max(0.0);
            let dy = ((point.y - obstacle.center.y).abs() - obstacle.height / 2.0).max(0.0);
            Some((0.8 - dx.hypot(dy)).max(0.0))
        })
        .sum()
}

fn copy_for_branches(input: &SimpleRouteJson, branches: &[Branch]) -> SimpleRouteJson {
    let mut split = input.clone();
    split.connections = branches
        .iter()
        .enumerate()
        .map(|(i, branch)| {
            let mut connection = input.connections[branch.original].clone();
            let points = &connection.points_to_connect;
            connection.points_to_connect =
                vec![points[branch.start].clone(), points[branch.end].clone()];
            connection.root_connection_name = Some(
                connection
                    .root_connection_name
                    .unwrap_or_else(|| connection.name.clone()),
            );
            connection.name = format!("{}__branch_{i}", connection.name);
            connection
        })
        .collect();
    split
}

fn solve_branch(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    state: &mut RoutingState,
    layers: &[String],
    index: usize,
    checkpoint: bool,
) -> Result<(), JsValue> {
    // Partial checkpoints may reuse live copper. The recovery pass audits
    // actual terminal continuity after displacement before returning routes.
    state.components.clear();
    state.joins.clear();
    let mut plan = RoutePlanItem {
        connection_index: index,
        reverse_direction: false,
        join_existing_tree: checkpoint,
        defer_collapsed_terminals: checkpoint,
        attraction_connection_name: None,
    };
    let first = route_connection(input, options, &plan, state, layers);
    if first.is_ok() || checkpoint {
        return first;
    }
    // Search heuristics and pad escape can make one direction converge sooner.
    plan.reverse_direction = true;
    route_connection(input, options, &plan, state, layers)
}

fn prune_selected(input: &SimpleRouteJson, state: &mut RoutingState, blockers: &HashSet<usize>) {
    state
        .geometry
        .retain(|g| !g.owner.is_some_and(|index| blockers.contains(&index)));
    let names: HashSet<_> = blockers
        .iter()
        .map(|&i| input.connections[i].name.as_str())
        .collect();
    state
        .traces
        .retain(|trace| !names.contains(trace.connection_name.as_str()));
    state.paths.retain(|name, _| !names.contains(name.as_str()));
}

fn stamp_cost(costs: &mut GridObstacleMap, cells: &[Cell], radius: f64, value: i32) {
    let limit = radius.ceil() as i32;
    let radius_squared = radius * radius;
    for &(x, y, layer) in cells {
        for dx in -limit..=limit {
            for dy in -limit..=limit {
                if ((dx * dx + dy * dy) as f64) < radius_squared {
                    costs.set_layer_proximity(x + dx, y + dy, layer as usize, value);
                }
            }
        }
    }
}

fn congestion_map(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    state: &RoutingState,
    index: usize,
    layers: usize,
    history: &HashMap<Cell, i32>,
) -> GridObstacleMap {
    let mut costs = GridObstacleMap::new(layers);
    for (&(x, y, layer), &value) in history {
        costs.set_layer_proximity(x, y, layer as usize, value);
    }
    let current = &input.connections[index];
    let margin = get_trace_width(input, current) / 2.0 + options.clearance;
    let cost = options.rip_up_congestion_cost.max(5_000);
    for trace in &state.geometry {
        if trace.owner.is_none_or(|owner| {
            input.connections[owner].root_connection_name == current.root_connection_name
        }) {
            continue;
        }
        stamp_cost(
            &mut costs,
            &trace.cells,
            (trace.trace_width / 2.0 + margin) / options.grid_step,
            cost,
        );
        for &(x, y) in &trace.via_positions {
            let cells: Vec<_> = (0..layers).map(|l| (x, y, l as u8)).collect();
            stamp_cost(
                &mut costs,
                &cells,
                (trace.via_pad_diameter / 2.0 + margin) / options.grid_step,
                cost,
            );
        }
    }
    costs
}

fn restore_connection_names(
    input: &SimpleRouteJson,
    split: &SimpleRouteJson,
    branches: &[Branch],
    traces: &mut [SimplifiedPcbTrace],
) {
    let names: HashMap<_, _> = split
        .connections
        .iter()
        .zip(branches)
        .map(|(c, branch)| {
            (
                c.name.as_str(),
                input.connections[branch.original].name.as_str(),
            )
        })
        .collect();
    for trace in traces {
        if let Some(&name) = names.get(trace.connection_name.as_str()) {
            trace.connection_name = name.to_owned();
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BranchCheckpoint {
    planned_branches: usize,
    routed_branches: usize,
    traces: Vec<SimplifiedPcbTrace>,
}

pub(super) fn route_complete(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    max_attempts: usize,
) -> Result<Vec<SimplifiedPcbTrace>, JsValue> {
    let result = route_branches(input, options, max_attempts, false)?;
    if result.routed_branches == result.planned_branches {
        Ok(result.traces)
    } else {
        Err(JsValue::from_str(&format!(
            "Branch recovery reached {}/{} branches within {max_attempts} retries",
            result.routed_branches, result.planned_branches
        )))
    }
}

pub(super) fn route_branch_checkpoint(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    max_attempts: usize,
) -> Result<BranchCheckpoint, JsValue> {
    route_branches(input, options, max_attempts, true)
}

fn route_branches(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    max_attempts: usize,
    keep_partial_routes: bool,
) -> Result<BranchCheckpoint, JsValue> {
    if !input.buses.is_empty() {
        return Err(JsValue::from_str(
            "Branch checkpoint routing does not support buses",
        ));
    }
    let layers = input.layer_count.unwrap_or(2).max(1);
    if layers > u8::MAX as usize {
        return Err(JsValue::from_str("layerCount must fit in u8"));
    }
    let layer_names = get_layer_names(layers);
    let mut branches = planned_branches(input);
    let scores: Vec<Vec<_>> = input
        .connections
        .iter()
        .map(|c| {
            c.points_to_connect
                .iter()
                .map(|p| pressure_score(input, p))
                .collect()
        })
        .collect();
    let score = |branch: &Branch| {
        let scores = &scores[branch.original];
        -scores[branch.start].max(scores[branch.end]) + branch.length * 0.035
    };
    branches.sort_by(|a, b| score(a).total_cmp(&score(b)));
    let split = copy_for_branches(input, &branches);
    let mut state = RoutingState::new(&split, options, layers)?;
    let fixed = state.geometry.clone();
    let mut bare_board = split.clone();
    bare_board.obstacles.clear();
    let via_diameter = get_via_pad_diameter(input);
    let mut queue: VecDeque<_> = (0..branches.len()).collect();
    let mut deferred = Vec::new();
    let mut history = HashMap::<Cell, i32>::new();
    let mut visits = vec![0usize; branches.len()];
    let mut solved = vec![false; branches.len()];
    let mut failures = 0;
    let mut completed = 0;
    let mut best = 0;
    let mut best_traces = Vec::new();
    while let Some(index) = queue.pop_front() {
        if solved[index] && !keep_partial_routes {
            continue;
        }
        visits[index] += 1;
        if visits[index] > 1 && !history.is_empty() {
            let mut costs = GridObstacleMap::new(layers);
            for (&(x, y, layer), &value) in &history {
                costs.set_layer_proximity(x, y, layer as usize, value);
            }
            state.trial_costs = Some(costs);
        }
        let routed = solve_branch(&split, options, &mut state, &layer_names, index, keep_partial_routes);
        state.trial_costs = None;
        if routed.is_ok() {
            if !std::mem::replace(&mut solved[index], true) {
                completed += 1;
            }
            if completed == branches.len() {
                break;
            }
            if completed > best {
                best = completed;
                if keep_partial_routes {
                    best_traces.clone_from(&state.traces);
                }
            }
            continue;
        }
        if failures >= max_attempts {
            if keep_partial_routes {
                break;
            }
            continue;
        }
        failures += 1;

        let mut trial = RoutingState {
            trial_costs: Some(congestion_map(
                &split, options, &state, index, layers, &history,
            )),
            geometry: fixed.clone(),
            paths: HashMap::new(),
            components: HashMap::new(),
            joins: Vec::new(),
            traces: Vec::new(),
        };
        if solve_branch(&split, options, &mut trial, &layer_names, index, keep_partial_routes).is_err() {
            trial.trial_costs = None;
            if solve_branch(&split, options, &mut trial, &layer_names, index, keep_partial_routes).is_err() {
                deferred.push(index);
                continue;
            }
        }
        let mut maps = HashMap::new();
        let mut blockers = HashSet::new();
        let own_root = &split.connections[index].root_connection_name;
        for trace in &state.geometry {
            let Some(owner) = trace.owner else {
                continue;
            };
            let envelope = maps.entry(trace.trace_width.to_bits()).or_insert_with(|| {
                build_obstacle_map(
                    &bare_board,
                    options,
                    layers,
                    &[],
                    &trial.geometry[fixed.len()..],
                    trace.trace_width,
                    via_diameter,
                )
            });
            let same_net = &split.connections[owner].root_connection_name == own_root;
            let mut collides = false;
            for &cell in &trace.cells {
                if !same_net && envelope.is_blocked(cell.0, cell.1, cell.2 as usize) {
                    *history.entry(cell).or_default() += 200;
                    collides = true;
                }
            }
            for &(x, y) in &trace.via_positions {
                if envelope.is_via_blocked(x, y) {
                    collides = true;
                }
            }
            if collides {
                blockers.insert(owner);
            }
        }
        if blockers.is_empty() {
            deferred.push(index);
            continue;
        }
        prune_selected(&split, &mut state, &blockers);
        let mut displaced: Vec<_> = blockers.into_iter().collect();
        displaced.sort_unstable();
        for &blocked in &displaced {
            if std::mem::replace(&mut solved[blocked], false) {
                completed -= 1;
            }
        }
        // Route the blocked branch next, then restore displaced branches.
        queue.push_front(index);
        queue.extend(displaced);
        queue.extend(deferred.drain(..));
    }
    let (routed_branches, mut traces) = if completed == branches.len() {
        (completed, state.traces)
    } else {
        (best, best_traces)
    };
    restore_connection_names(input, &split, &branches, &mut traces);
    Ok(BranchCheckpoint {
        planned_branches: branches.len(),
        routed_branches,
        traces,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_multipin_net_keeps_its_explicit_pair_and_adds_only_one_branch() {
        let point = |id: &str, x: f64| RoutePoint {
            x,
            y: 0.0,
            layer: Some("top".to_owned()),
            point_id: Some(id.to_owned()),
            pcb_port_id: None,
        };
        let terminals = [point("a", 0.0), point("b", 2.0), point("c", 3.0)];
        let connection = |name: &str, points_to_connect| SimpleRouteConnection {
            name: name.to_owned(),
            root_connection_name: Some("net".to_owned()),
            source_trace_id: None,
            points_to_connect,
            width: None,
            nominal_trace_width: None,
        };
        let input = SimpleRouteJson {
            layer_count: Some(2),
            obstacles: Vec::new(),
            connections: vec![
                connection("net", terminals.to_vec()),
                connection("explicit_trace", terminals[..2].to_vec()),
            ],
            traces: None,
            buses: Vec::new(),
            bounds: Bounds {
                min_x: -4.0,
                max_x: 4.0,
                min_y: -4.0,
                max_y: 4.0,
            },
            min_trace_width: None,
            nominal_trace_width: None,
            min_via_pad_diameter: None,
            legacy_min_via_pad_diameter: None,
        };
        let branches = planned_branches(&input);
        let edges: Vec<_> = branches
            .iter()
            .map(|branch| (branch.original, branch.start, branch.end))
            .collect();
        assert_eq!(edges, [(1, 0, 1), (0, 1, 2)]);
    }

    #[test]
    fn a_movable_branch_attaches_to_its_own_terminals() {
        let point = |x: f64| RoutePoint {
            x,
            y: 0.0,
            layer: Some("top".to_owned()),
            point_id: None,
            pcb_port_id: None,
        };
        let connection = |name: &str, end: f64| SimpleRouteConnection {
            name: name.to_owned(),
            root_connection_name: Some("net".to_owned()),
            source_trace_id: None,
            points_to_connect: vec![point(0.0), point(end)],
            width: None,
            nominal_trace_width: None,
        };
        let input = SimpleRouteJson {
            layer_count: Some(1),
            obstacles: Vec::new(),
            connections: vec![connection("short", 1.0), connection("long", 2.0)],
            traces: None,
            buses: Vec::new(),
            bounds: Bounds {
                min_x: -1.0,
                max_x: 3.0,
                min_y: -1.0,
                max_y: 1.0,
            },
            min_trace_width: None,
            nominal_trace_width: None,
            min_via_pad_diameter: None,
            legacy_min_via_pad_diameter: None,
        };
        let traces = route_complete(&input, &WasmRouterOptions::default(), 2).unwrap();
        let route = &traces.iter().find(|trace| trace.connection_name == "long").unwrap().route;
        assert!(matches!(route.first(), Some(RouteSegment::Wire { x, .. }) if *x == 0.0));
        assert!(matches!(route.last(), Some(RouteSegment::Wire { x, .. }) if *x == 2.0));
    }
}
