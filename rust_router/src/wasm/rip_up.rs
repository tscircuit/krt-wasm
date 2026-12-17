use super::*;
use std::collections::VecDeque;
use std::hash::{DefaultHasher, Hash, Hasher};

fn connection_root(connection: &SimpleRouteConnection) -> &str {
    connection
        .root_connection_name
        .as_deref()
        .unwrap_or(&connection.name)
}

pub(super) fn route_with_rip_up(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    strategy: RoutePlanStrategy,
) -> Result<Vec<SimplifiedPcbTrace>, JsValue> {
    let layer_count = input.layer_count.unwrap_or(2).max(1);
    if layer_count > u8::MAX as usize {
        return Err(JsValue::from_str("layerCount must fit in u8"));
    }
    let layer_names = get_layer_names(layer_count);
    let plan = build_route_plan(input, strategy)?;
    let mut queue: VecDeque<_> = (0..plan.len()).collect();
    let mut state = RoutingState::new(input, options, layer_count)?;
    let fixed = state.geometry.clone();
    let mut empty_board = input.clone();
    empty_board.obstacles.clear();
    let via_diameter = get_via_pad_diameter(input);
    let mut attempts = 0;
    let mut failed_pairs = HashSet::new();
    let mut deferred = Vec::new();
    while let Some(index) = queue.pop_front() {
        let item = &plan[index];
        let connection = &input.connections[item.connection_index];
        let Err(error) = route_connection(input, options, item, &mut state, &layer_names) else {
            continue;
        };
        state.remove_connections(input, &HashSet::from([item.connection_index]));
        if attempts >= options.max_rip_up_attempts {
            return Err(error);
        }
        attempts += 1;

        // Find a route through physical obstacles and retained copper first.
        // Its clearance footprint identifies movable nets worth rebuilding.
        let probe_costs = if options.rip_up_congestion_cost > 0 {
            Some(build_trial_costs(
                input,
                options,
                &state,
                connection,
                layer_count,
            ))
        } else {
            None
        };
        let mut probe = RoutingState {
            trial_costs: probe_costs,
            geometry: fixed.clone(),
            paths: HashMap::new(),
            components: HashMap::new(),
            joins: Vec::new(),
            traces: Vec::new(),
        };
        if route_connection(input, options, item, &mut probe, &layer_names).is_err() {
            if probe.trial_costs.take().is_some() {
                probe.remove_connections(input, &HashSet::from([item.connection_index]));
                if route_connection(input, options, item, &mut probe, &layer_names).is_err() {
                    deferred.push((index, error));
                    continue;
                }
            } else {
                deferred.push((index, error));
                continue;
            }
        }
        let mut interference_by_root: HashMap<&str, usize> = HashMap::new();
        let mut maps_by_trace_width = HashMap::new();
        for geometry in &state.geometry {
            let Some(owner) = geometry.owner else {
                continue;
            };
            let root = connection_root(&input.connections[owner]);
            if root == connection_root(connection) {
                continue;
            }
            let envelope = maps_by_trace_width
                .entry(geometry.trace_width.to_bits())
                .or_insert_with(|| {
                    build_obstacle_map(
                        &empty_board,
                        options,
                        layer_count,
                        &[],
                        &probe.geometry[fixed.len()..],
                        geometry.trace_width,
                        via_diameter,
                    )
                });
            let collisions = geometry
                .cells
                .iter()
                .filter(|&&(x, y, layer)| envelope.is_blocked(x, y, layer as usize))
                .count()
                + geometry
                    .via_positions
                    .iter()
                    .filter(|&&(x, y)| envelope.is_via_blocked(x, y))
                    .count();
            if collisions > 0 {
                *interference_by_root.entry(root).or_default() += collisions;
            }
        }
        let mut blockers: Vec<_> = interference_by_root.into_iter().collect();
        blockers.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
        let mut signature = DefaultHasher::new();
        if options.rip_up_congestion_cost > 0 {
            for geometry in &state.geometry {
                geometry.owner.hash(&mut signature);
                geometry.cells.hash(&mut signature);
            }
        }
        if blockers.is_empty() || !failed_pairs.insert((index, blockers[0].0, signature.finish())) {
            deferred.push((index, error));
            continue;
        }
        let blockers: HashSet<_> = blockers.iter().take(6).map(|&(root, _)| root).collect();
        // Include aliases previously satisfied by another branch, even when
        // they didn't contribute a trace of their own.
        let removed: HashSet<_> = plan
            .iter()
            .filter_map(|item| {
                let owner = item.connection_index;
                blockers
                    .contains(connection_root(&input.connections[owner]))
                    .then_some(owner)
            })
            .collect();
        state.remove_connections(input, &removed);
        queue.retain(|&i| !removed.contains(&plan[i].connection_index));
        deferred.retain(|(i, _)| !removed.contains(&plan[*i].connection_index));
        queue.extend((0..plan.len()).filter(|&i| removed.contains(&plan[i].connection_index)));
        queue.extend(deferred.drain(..).map(|(index, _)| index));
        queue.push_front(index);
    }
    if let Some((_, error)) = deferred.into_iter().next() {
        Err(error)
    } else {
        Ok(state.traces)
    }
}

fn build_trial_costs(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    state: &RoutingState,
    connection: &SimpleRouteConnection,
    layer_count: usize,
) -> GridObstacleMap {
    let mut costs = GridObstacleMap::new(layer_count);
    let root = connection_root(connection);
    let trace_radius = get_trace_width(input, connection) / 2.0;
    let mut stamp = |x: i32, y: i32, layer: usize, radius: f64| {
        let cells = (radius / options.grid_step).ceil() as i32;
        let radius_squared = (radius / options.grid_step).powi(2);
        for dx in -cells..=cells {
            for dy in -cells..=cells {
                if ((dx * dx + dy * dy) as f64) < radius_squared {
                    costs.set_layer_proximity(
                        x + dx,
                        y + dy,
                        layer,
                        options.rip_up_congestion_cost,
                    );
                }
            }
        }
    };
    for trace in &state.geometry {
        let Some(owner) = trace.owner else {
            continue;
        };
        if connection_root(&input.connections[owner]) == root {
            continue;
        }
        let margin = trace_radius + options.clearance;
        for &(x, y, layer) in &trace.cells {
            stamp(x, y, layer as usize, trace.trace_width / 2.0 + margin);
        }
        for &(x, y) in &trace.via_positions {
            for layer in 0..layer_count {
                stamp(x, y, layer, trace.via_pad_diameter / 2.0 + margin);
            }
        }
    }
    costs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trial_costs_price_foreign_tracks_without_turning_them_into_keepouts() {
        let connections = ["signal", "foreign"].map(|name| SimpleRouteConnection {
            name: name.to_owned(),
            root_connection_name: None,
            source_trace_id: None,
            points_to_connect: Vec::new(),
            width: Some(NumberOrString::Number(0.1)),
            nominal_trace_width: None,
        });
        let input = SimpleRouteJson {
            layer_count: Some(2),
            obstacles: Vec::new(),
            connections: connections.into(),
            traces: None,
            buses: Vec::new(),
            bounds: Bounds {
                min_x: -5.0,
                max_x: 5.0,
                min_y: -5.0,
                max_y: 5.0,
            },
            min_trace_width: None,
            nominal_trace_width: None,
            min_via_pad_diameter: None,
            legacy_min_via_pad_diameter: None,
        };
        let options = WasmRouterOptions {
            grid_step: 0.1,
            clearance: 0.1,
            rip_up_congestion_cost: 3000,
            ..WasmRouterOptions::default()
        };
        let mut state = RoutingState::new(&input, &options, 2).unwrap();
        for (x, owner) in [(-10, 0), (10, 1)] {
            state.geometry.push(RoutedTraceGeometry {
                cells: vec![(x, 0, 0)],
                via_positions: vec![(x, 0)],
                trace_width: 0.1,
                via_pad_diameter: 0.3,
                connection_ids: vec![input.connections[owner].name.clone()],
                anchor: None,
                owner: Some(owner),
            });
        }
        let costs = build_trial_costs(&input, &options, &state, &input.connections[0], 2);
        assert_eq!(costs.get_layer_proximity_cost(-10, 0, 0), 0);
        assert_eq!(costs.get_layer_proximity_cost(10, 0, 0), 3000);
        assert_eq!(costs.get_layer_proximity_cost(10, 0, 1), 3000);
        assert!(!costs.is_blocked(10, 0, 0));
        assert!(!costs.is_via_blocked(10, 0));
    }
}
