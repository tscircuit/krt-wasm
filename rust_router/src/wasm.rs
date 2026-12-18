use crate::obstacle_map::GridObstacleMap;
use crate::router::{GridRouter, TrackMarginArg};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

mod branch_recovery;
mod rip_up;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn upstream_version() -> String {
    env!("CARGO_PKG_VERSION").to_owned()
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SimpleRouteJson {
    layer_count: Option<usize>,
    obstacles: Vec<Obstacle>,
    connections: Vec<SimpleRouteConnection>,
    #[serde(default)]
    traces: Option<Vec<PreloadedTrace>>,
    #[serde(default)]
    buses: Vec<SimpleRouteBus>,
    bounds: Bounds,
    min_trace_width: Option<NumberOrString>,
    nominal_trace_width: Option<NumberOrString>,
    #[serde(default)]
    min_via_pad_diameter: Option<NumberOrString>,
    #[serde(default, rename = "min_via_pad_diameter")]
    legacy_min_via_pad_diameter: Option<NumberOrString>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SimpleRouteBus {
    #[serde(default)]
    name: Option<String>,
    connection_names: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Bounds {
    min_x: f64,
    max_x: f64,
    min_y: f64,
    max_y: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Obstacle {
    #[serde(default, rename = "type")]
    obstacle_type: Option<String>,
    center: Point2,
    width: f64,
    height: f64,
    #[serde(default)]
    ccw_rotation_degrees: f64,
    #[serde(default)]
    layers: Vec<String>,
    #[serde(default)]
    layer: Option<String>,
    #[serde(default)]
    connected_to: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SimpleRouteConnection {
    name: String,
    #[serde(default)]
    root_connection_name: Option<String>,
    #[serde(default, rename = "source_trace_id", alias = "sourceTraceId")]
    source_trace_id: Option<String>,
    points_to_connect: Vec<RoutePoint>,
    #[serde(default)]
    width: Option<NumberOrString>,
    #[serde(default)]
    nominal_trace_width: Option<NumberOrString>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoutePoint {
    x: f64,
    y: f64,
    #[serde(default)]
    layer: Option<String>,
    #[serde(default)]
    point_id: Option<String>,
    #[serde(default, rename = "pcb_port_id", alias = "pcbPortId")]
    pcb_port_id: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
struct Point2 {
    x: f64,
    y: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
enum NumberOrString {
    Number(f64),
    String(String),
}

impl NumberOrString {
    fn as_f64(&self) -> Option<f64> {
        match self {
            Self::Number(value) => Some(*value),
            Self::String(value) => value.parse::<f64>().ok(),
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
struct PreloadedTrace {
    #[serde(default)]
    connection_name: Option<String>,
    #[serde(default)]
    source_trace_id: Option<String>,
    #[serde(default, rename = "viaDiameter")]
    via_diameter: Option<f64>,
    route: Vec<RouteSegment>,
}

#[derive(Clone, Debug, Serialize)]
struct SimplifiedPcbTrace {
    #[serde(rename = "type")]
    trace_type: &'static str,
    pcb_trace_id: String,
    connection_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_trace_id: Option<String>,
    route: Vec<RouteSegment>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(tag = "route_type", rename_all = "snake_case")]
enum RouteSegment {
    Wire {
        x: f64,
        y: f64,
        layer: String,
        width: f64,
    },
    Via {
        x: f64,
        y: f64,
        from_layer: String,
        to_layer: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WasmRouterOptions {
    #[serde(default = "default_grid_step")]
    grid_step: f64,
    #[serde(default = "default_clearance")]
    clearance: f64,
    #[serde(default = "default_max_iterations")]
    max_iterations: u32,
    #[serde(default)]
    max_iterations_ceiling: u32,
    #[serde(default = "default_max_route_attempts")]
    max_route_attempts: usize,
    #[serde(default)]
    max_rip_up_attempts: usize,
    #[serde(default)]
    adaptive_routing: bool,
    #[serde(default)]
    rip_up_congestion_cost: i32,
    #[serde(default = "default_via_cost")]
    via_cost: i32,
    #[serde(default = "default_h_weight")]
    h_weight: f32,
    #[serde(default = "default_turn_cost")]
    turn_cost: i32,
    #[serde(default)]
    track_margin: i32,
    #[serde(default)]
    layer_costs: Option<Vec<i32>>,
    #[serde(default)]
    layer_direction_preferences: Option<Vec<u8>>,
    #[serde(default)]
    direction_preference_cost: i32,
    #[serde(default = "default_bus_attraction_radius")]
    bus_attraction_radius: f64,
    #[serde(default = "default_bus_attraction_bonus")]
    bus_attraction_bonus: i32,
}

impl Default for WasmRouterOptions {
    fn default() -> Self {
        Self {
            grid_step: default_grid_step(),
            clearance: default_clearance(),
            max_iterations: default_max_iterations(),
            max_iterations_ceiling: 0,
            max_route_attempts: default_max_route_attempts(),
            max_rip_up_attempts: 0,
            adaptive_routing: false,
            rip_up_congestion_cost: 0,
            via_cost: default_via_cost(),
            h_weight: default_h_weight(),
            turn_cost: default_turn_cost(),
            track_margin: 0,
            layer_costs: None,
            layer_direction_preferences: None,
            direction_preference_cost: 0,
            bus_attraction_radius: default_bus_attraction_radius(),
            bus_attraction_bonus: default_bus_attraction_bonus(),
        }
    }
}

fn default_grid_step() -> f64 {
    0.1
}

fn default_clearance() -> f64 {
    0.2
}

fn default_max_iterations() -> u32 {
    300_000
}

fn default_max_route_attempts() -> usize { 12 }

fn default_via_cost() -> i32 {
    50_000
}

fn default_h_weight() -> f32 {
    1.25
}

fn default_turn_cost() -> i32 {
    1_000
}

fn default_bus_attraction_radius() -> f64 {
    1.0
}

fn default_bus_attraction_bonus() -> i32 {
    5_000
}

#[derive(Debug)]
struct RoutePlanItem {
    connection_index: usize,
    reverse_direction: bool,
    join_existing_tree: bool,
    defer_collapsed_terminals: bool,
    attraction_connection_name: Option<String>,
}

#[derive(Clone, Copy, Debug)]
enum BusRouteOrder {
    CenterOut,
    AdjacentFirst,
    Physical,
    ReversePhysical,
}

#[derive(Clone, Copy, Debug)]
enum UngroupedRouteOrder {
    Original,
    ShortestFirst,
    Reverse,
    LongestFirst,
}

#[derive(Clone, Copy, Debug)]
struct RoutePlanStrategy {
    bus_order: BusRouteOrder,
    ungrouped_order: UngroupedRouteOrder,
}

#[derive(Clone, Debug)]
struct RoutedTraceGeometry {
    cells: Vec<(i32, i32, u8)>,
    via_positions: Vec<(i32, i32)>,
    trace_width: f64,
    via_pad_diameter: f64,
    connection_ids: Vec<String>,
    anchor: Option<String>,
    owner: Option<usize>,
}

#[wasm_bindgen(js_name = routeSimpleRouteJson)]
pub fn route_simple_route_json(input: JsValue, options: JsValue) -> Result<JsValue, JsValue> {
    let (input, options) = parse_router_arguments(input, options)?;
    let traces = route_simple_route_json_inner(&input, &options)?;
    serde_wasm_bindgen::to_value(&traces)
        .map_err(|error| JsValue::from_str(&format!("Could not serialize routes: {error}")))
}

#[wasm_bindgen(js_name = routeRepairCheckpoint)]
pub fn route_repair_checkpoint(input: JsValue, options: JsValue, max_attempts: usize) -> Result<JsValue, JsValue> {
    let (input, options) = parse_router_arguments(input, options)?;
    let checkpoint = branch_recovery::route_branch_checkpoint(&input, &options, max_attempts)?;
    serde_wasm_bindgen::to_value(&checkpoint)
        .map_err(|error| JsValue::from_str(&format!("Could not serialize branch checkpoint: {error}")))
}

#[cfg(feature = "benchmark-checkpoints")]
#[wasm_bindgen(js_name = routeBranchCheckpoint)]
pub fn route_branch_checkpoint(input: JsValue, options: JsValue, max_attempts: usize) -> Result<JsValue, JsValue> {
    route_repair_checkpoint(input, options, max_attempts)
}

fn parse_router_arguments(input: JsValue, options: JsValue) -> Result<(SimpleRouteJson, WasmRouterOptions), JsValue> {
    let input: SimpleRouteJson = serde_wasm_bindgen::from_value(input)
        .map_err(|error| JsValue::from_str(&format!("Invalid SimpleRouteJson: {error}")))?;
    let options: WasmRouterOptions = if options.is_undefined() || options.is_null() {
        WasmRouterOptions::default()
    } else {
        serde_wasm_bindgen::from_value(options)
            .map_err(|error| JsValue::from_str(&format!("Invalid router options: {error}")))?
    };

    if !options.grid_step.is_finite() || options.grid_step <= 0.0 {
        return Err(JsValue::from_str("gridStep must be finite and greater than zero"));
    }
    if !options.clearance.is_finite() || options.clearance < 0.0 {
        return Err(JsValue::from_str("clearance must be finite and nonnegative"));
    }

    Ok((input, options))
}

fn route_simple_route_json_inner(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
) -> Result<Vec<SimplifiedPcbTrace>, JsValue> {
    let initial_error = match route_on_grid(input, options) {
        Ok(traces) => return Ok(traces),
        Err(failure) if !options.adaptive_routing || !failure.retryable => return Err(failure.error),
        Err(failure) => failure.error,
    };

    const MIN_RETRY_GRID_STEP: f64 = 0.025;
    const MAX_GRID_RETRY_PLANS: usize = 4;
    const MAX_GRID_RIP_UP_ATTEMPTS: usize = 16;
    const MAX_CONGESTION_RETRIES: usize = 100;
    const MAX_BRANCH_RECOVERIES: usize = 420;
    let mut fallback = options.clone();
    let mut branch_options = options.clone();
    let mut errors = vec![initial_error.as_string().unwrap_or_default()];
    let finer_grid = options.grid_step / 2.0;

    // trackMargin is specified in cells. Keep its physical size by keeping
    // the original grid whenever that option contributes clearance.
    if finer_grid >= MIN_RETRY_GRID_STEP && options.track_margin <= 0 {
        fallback.grid_step = finer_grid;
        fallback.max_route_attempts = options.max_route_attempts.min(MAX_GRID_RETRY_PLANS);
        fallback.max_rip_up_attempts = MAX_GRID_RIP_UP_ATTEMPTS;
        if fallback.rip_up_congestion_cost == 0 {
            fallback.rip_up_congestion_cost = 4 * default_turn_cost();
        }
        match route_on_grid(input, &fallback) {
            Ok(traces) => return Ok(traces),
            Err(failure) => errors.push(failure.error.as_string().unwrap_or_default()),
        }
        branch_options = fallback.clone();

        if input.buses.is_empty() {
            // Most paths can use the starting grid or the finer grid. For a
            // crowded board, try a middle resolution with fewer search states.
            let middle_grid = default_middle_grid_step(options.grid_step);
            let mut layered = fallback.clone();
            layered.grid_step = middle_grid;
            layered.max_route_attempts = options.max_route_attempts;
            layered.max_rip_up_attempts = 0;
            layered.max_iterations = recovery_iterations(options, 3, 900_000);
            if layered.layer_direction_preferences.is_none() {
                let layer_count = input.layer_count.unwrap_or(2).max(1);
                layered.layer_direction_preferences = Some((0..layer_count).map(|layer| (layer % 2) as u8).collect());
                layered.direction_preference_cost = layered.direction_preference_cost.max(1_300);
            }
            if options.via_cost == default_via_cost() {
                layered.via_cost = 15_000;
            }
            match route_on_grid(input, &layered) {
                Ok(traces) => return Ok(traces),
                Err(failure) => errors.push(failure.error.as_string().unwrap_or_default()),
            }

            let mut congestion = options.clone();
            congestion.grid_step = middle_grid;
            congestion.max_route_attempts = 1;
            congestion.max_rip_up_attempts = MAX_CONGESTION_RETRIES;
            congestion.max_iterations = recovery_iterations(options, 5, 1_300_000);
            if congestion.rip_up_congestion_cost == 0 {
                congestion.rip_up_congestion_cost = 7_000;
            }
            if options.via_cost == default_via_cost() {
                congestion.via_cost = 18_000;
            }
            match route_on_grid(input, &congestion) {
                Ok(traces) => return Ok(traces),
                Err(failure) => errors.push(failure.error.as_string().unwrap_or_default()),
            }

            branch_options.grid_step = middle_grid;
            branch_options.max_iterations = recovery_iterations(options, 2, 500_000);
            if options.via_cost == default_via_cost() {
                branch_options.via_cost = 24_000;
            }
            if options.h_weight == default_h_weight() {
                branch_options.h_weight = 1.8;
            }
        }
    }

    // Branch recovery can reorder individual nets. Keep bus routing on the
    // ordered route planner so its lane constraints are preserved.
    if input.buses.is_empty() {
        match branch_recovery::route_complete(input, &branch_options, MAX_BRANCH_RECOVERIES) {
            Ok(traces) => return Ok(traces),
            Err(error) => errors.push(error.as_string().unwrap_or_default()),
        }
    }

    Err(JsValue::from_str(&errors.join("; ")))
}

fn default_middle_grid_step(starting_grid: f64) -> f64 {
    (starting_grid / WasmRouterOptions::default().grid_step) * 0.075
}

fn recovery_iterations(options: &WasmRouterOptions, factor: u32, default_cap: u32) -> u32 {
    let cap = if options.max_iterations_ceiling > 0 {
        options.max_iterations_ceiling
    } else {
        default_cap
    };
    options.max_iterations.saturating_mul(factor).min(cap.max(options.max_iterations))
}

struct RoutePlanFailure {
    error: JsValue,
    retryable: bool,
}

fn route_on_grid(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
) -> Result<Vec<SimplifiedPcbTrace>, RoutePlanFailure> {
    let mut attempt_errors = Vec::new();
    let strategies = [
        RoutePlanStrategy {
            bus_order: BusRouteOrder::CenterOut,
            ungrouped_order: UngroupedRouteOrder::Original,
        },
        RoutePlanStrategy {
            bus_order: BusRouteOrder::AdjacentFirst,
            ungrouped_order: UngroupedRouteOrder::ShortestFirst,
        },
        RoutePlanStrategy {
            bus_order: BusRouteOrder::Physical,
            ungrouped_order: UngroupedRouteOrder::Reverse,
        },
        RoutePlanStrategy {
            bus_order: BusRouteOrder::ReversePhysical,
            ungrouped_order: UngroupedRouteOrder::LongestFirst,
        },
    ];
    let mut priorities = Vec::new();
    for attempt in 0..options.max_route_attempts.max(1) {
        let strategy = strategies[attempt % strategies.len()];
        let mut failed_connection = None;
        let attempt_priorities = if attempt < strategies.len() { &[][..] } else { &priorities[..] };
        match route_connections_with_order(input, options, strategy, attempt_priorities, &mut failed_connection) {
            Ok(traces) => return Ok(traces),
            Err(error) => {
                let Some(index) = failed_connection else {
                    return Err(RoutePlanFailure { error, retryable: false });
                };
                attempt_errors.push(format!("attempt {} {strategy:?}: {}", attempt+1,
                    error.as_string().unwrap_or_else(|| "unknown routing error".to_string())));
                let connection = &input.connections[index];
                let root = connection.root_connection_name.as_ref().unwrap_or(&connection.name).clone();
                if attempt < strategies.len() {
                    if !priorities.contains(&root) { priorities.push(root); }
                } else {
                    priorities.retain(|candidate| candidate != &root);
                    priorities.insert(0, root);
                }
            },
        }
    }

    if options.max_rip_up_attempts > 0 && input.buses.is_empty() {
        match rip_up::route_with_rip_up(input, options, strategies[0]) {
            Ok(traces) => return Ok(traces),
            Err(error) => attempt_errors.push(error.as_string().unwrap_or_default()),
        }
    }

    Err(RoutePlanFailure {
        error: JsValue::from_str(&format!(
            "KRT GridRouter exhausted route-plan retries on a {} mm grid: {}",
            options.grid_step,
            attempt_errors.join("; ")
        )),
        retryable: true,
    })
}

fn route_connections_with_order(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    strategy: RoutePlanStrategy,
    priorities: &[String],
    failed_connection: &mut Option<usize>,
) -> Result<Vec<SimplifiedPcbTrace>, JsValue> {
    let layer_count = input.layer_count.unwrap_or(2).max(1);
    if layer_count > u8::MAX as usize {
        return Err(JsValue::from_str("layerCount must fit in u8"));
    }

    let layer_names = get_layer_names(layer_count);
    let mut state = RoutingState::new(input, options, layer_count)?;
    let mut route_plan = build_route_plan(input, strategy)?;
    if !priorities.is_empty() {
        route_plan.sort_by_key(|item| {
            let connection = &input.connections[item.connection_index];
            if input.buses.iter().any(|bus| bus.connection_names.contains(&connection.name)) {
                return (priorities.len()+1, std::cmp::Reverse(0));
            }
            let root = connection.root_connection_name.as_ref().unwrap_or(&connection.name);
            let priority = priorities.iter().position(|candidate| candidate == root).unwrap_or(priorities.len());
            (priority, std::cmp::Reverse(if priority < priorities.len() {connection.points_to_connect.len()} else {0}))
        });
    }
    for item in &route_plan {
        *failed_connection = Some(item.connection_index);
        route_connection(input, options, item, &mut state, &layer_names)?;
    }
    Ok(state.traces)
}

struct RoutingState {
    trial_costs: Option<GridObstacleMap>,
    geometry: Vec<RoutedTraceGeometry>,
    paths: HashMap<String, Vec<(i32, i32, u8)>>,
    components: HashMap<String, String>,
    joins: Vec<(usize, String, String)>,
    traces: Vec<SimplifiedPcbTrace>,
}

impl RoutingState {
    fn new(input: &SimpleRouteJson, options: &WasmRouterOptions, layer_count: usize) -> Result<Self, JsValue> {
        Ok(Self {
            trial_costs: None,
            geometry: preloaded_trace_geometry(input, options, layer_count)?,
            paths: HashMap::new(),
            components: HashMap::new(),
            joins: Vec::new(),
            traces: Vec::new(),
        })
    }

    fn remove_connections(&mut self, input: &SimpleRouteJson, indices: &HashSet<usize>) {
        let names: HashSet<_> = indices.iter().map(|&i| input.connections[i].name.as_str()).collect();
        self.geometry.retain(|geometry| !geometry.owner.is_some_and(|i| indices.contains(&i)));
        self.traces.retain(|trace| !names.contains(trace.connection_name.as_str()));
        self.paths.retain(|name, _| !names.contains(name.as_str()));
        self.joins.retain(|(i, _, _)| !indices.contains(i));
        self.components.clear();
        for (_, a, b) in &self.joins {
            let a = physical_root(&self.components, a);
            let b = physical_root(&self.components, b);
            if a != b { self.components.insert(b, a); }
        }
    }
}

fn route_connection(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    route_plan_item: &RoutePlanItem,
    state: &mut RoutingState,
    layer_names: &[String],
) -> Result<(), JsValue> {
    let connection_index = route_plan_item.connection_index;
    let layer_count = layer_names.len();
    let via_pad_diameter = get_via_pad_diameter(input);
    let connection = &input.connections[connection_index];
    if connection.points_to_connect.len() < 2 {
        return Ok(());
    }

    let width = get_trace_width(input, connection);
    let connection_ids = get_connection_ids(connection);
    let mut full_path: Vec<(i32, i32, u8)> = Vec::new();
    let route_points: Vec<&RoutePoint> = if route_plan_item.reverse_direction {
        connection.points_to_connect.iter().rev().collect()
    } else {
        connection.points_to_connect.iter().collect()
    };

    let mut obstacles = build_obstacle_map(
        input,
        options,
        layer_count,
        &connection_ids,
        &state.geometry,
        width,
        via_pad_diameter,
    );
    if let Some(costs) = &state.trial_costs {
        obstacles.layer_proximity_costs.clone_from(&costs.layer_proximity_costs);
    }
    let same_net_via_spacing = via_pad_diameter + options.clearance
        + options.track_margin.max(0) as f64 * options.grid_step;

    for segment_index in 0..(route_points.len() - 1) {
        let start = route_points[0];
        let end = route_points[segment_index + 1];
        let start_key = terminal_key(start);
        let end_key = terminal_key(end);
        let start_root = physical_root(&state.components, &start_key);
        let end_root = physical_root(&state.components, &end_key);
        if start_root == end_root {
            continue;
        }
        let mut sources = if route_plan_item.join_existing_tree {
            connected_terminal_states(state, &start_root)
        } else {
            Vec::new()
        };
        // An explicit source trace can require its named pad as the physical
        // endpoint. Only a net-level connection may join another tree there.
        let mut targets = if route_plan_item.join_existing_tree && connection.source_trace_id.is_none() {
            connected_terminal_states(state, &end_root)
        } else {
            Vec::new()
        };
        let joins_existing_copper = !sources.is_empty();
        let joins_existing_target = !targets.is_empty();
        if !joins_existing_copper {
            sources = point_states(input, start, layer_count, layer_names, options.grid_step);
        }
        if !joins_existing_target {
            targets = point_states(input, end, layer_count, layer_names, options.grid_step);
        }
        // Clear the previous leg's endpoint overrides before testing the new
        // candidates against the copper map.
        obstacles.clear_source_target_cells();
        obstacles.clear_allowed_cells();
        sources.retain(|&(x, y, layer)| !obstacles.is_blocked(x, y, layer as usize));
        targets.retain(|&(x, y, layer)| !obstacles.is_blocked(x, y, layer as usize));
        let endpoint_positions = endpoint_positions(&sources, &targets);

        obstacles.set_endpoint_exempt(endpoint_positions, 0);

        for &(gx, gy, layer) in sources.iter().chain(targets.iter()) {
            obstacles.add_source_target_cell(gx, gy, layer as usize);
            obstacles.add_allowed_cell(gx, gy);
        }

        let bus_attraction_radius = if options.bus_attraction_radius > 0.0 {
            (options.bus_attraction_radius / options.grid_step).round() as i32
        } else {
            0
        };
        let mut router = GridRouter::new(
            options.via_cost,
            options.h_weight,
            Some(options.turn_cost),
            Some(1),
            0,
            0,
            options.layer_costs.clone(),
            None,
            options.layer_direction_preferences.clone(),
            options.direction_preference_cost,
            0,
            bus_attraction_radius.max(1),
            Some(vec![options.bus_attraction_bonus.max(0); layer_count]),
        );
        if let Some(attraction_connection_name) = &route_plan_item.attraction_connection_name {
            if let Some(attraction_path) = state.paths.get(attraction_connection_name) {
                router.set_lane_path(attraction_path.clone());
            }
        }

        let (path, iterations, stats) = router.route_multi(
            &obstacles,
            sources,
            targets,
            options.max_iterations,
            false,
            0,
            None,
            None,
            2,
            TrackMarginArg::Scalar(0.0),
            options.max_iterations_ceiling,
            2.0,
            2.0,
            0,
            0,
        );

        let path = path.ok_or_else(|| {
            let reason = if stats.get("open_set_size").copied().unwrap_or(0.0) > 0.0 {
                "search limit reached; increase maxIterations or maxIterationsCeiling"
            } else {
                "search exhausted without a legal path"
            };
            JsValue::from_str(&format!(
                "KRT GridRouter {reason} for connection {} segment {} after {iterations} iterations",
                connection.name, segment_index
            ))
        })?;
        let path = attach_endpoint_cells(path,
            (!joins_existing_copper).then_some(start),
            (!joins_existing_target).then_some(end),
            options.grid_step,
        );
        if path.len() < 2 && !joins_existing_copper && !joins_existing_target
            && (start.x, start.y, &start.layer) != (end.x, end.y, &end.layer) {
            let share_copper = path.first().is_some_and(|&(_, _, layer)| {
                terminals_share_pad(input, start, end, layer as usize, layer_count, &connection_ids)
            });
            if !share_copper {
                if route_plan_item.defer_collapsed_terminals {
                    continue;
                }
                return Err(JsValue::from_str(&format!(
                    "KRT GridRouter resolved distinct terminals to one grid cell for connection {} segment {segment_index}",
                    connection.name
                )));
            }
        }
        state.components.insert(end_root, start_root);
        state.joins.push((connection_index, start_key.clone(), end_key));
        if path.len() < 2 {
            continue;
        }


        // Other copper is fixed throughout this connection. Its new branches
        // only affect same-net via spacing on the next search.
        let via_positions = get_path_via_positions(&path);
        for &(x, y) in &via_positions {
            reserve_via_halo(&mut obstacles, x, y, same_net_via_spacing, options.grid_step);
        }
        state.geometry.push(RoutedTraceGeometry {
            via_positions,
            cells: path.clone(),
            trace_width: width,
            via_pad_diameter,
            connection_ids: connection_ids.clone(),
            anchor: Some(start_key),
            owner: Some(connection_index),
        });
        if segment_index == 0 {
            full_path.extend(path.iter().copied());
        } else {
            full_path.extend(path.iter().copied().skip(1));
        }
        let mut output_path = path;
        if route_plan_item.reverse_direction {
            output_path.reverse();
        }
        let base_id = format!("kicad_rust_wasm_trace_{}", connection.name);
        let pcb_trace_id = if route_points.len() > 2 {
            format!("{base_id}_segment_{segment_index}")
        } else {
            base_id
        };
        // A PCB trace describes one continuous terminal-to-terminal branch.
        // Keep intermediate terminals as actual trace endpoints so consumers
        // can recover the connection graph without treating a net as a wire.
        state.traces.push(SimplifiedPcbTrace {
            trace_type: "pcb_trace",
            pcb_trace_id,
            connection_name: connection.name.clone(),
            source_trace_id: connection.source_trace_id.clone(),
            route: grid_path_to_route(&output_path, options.grid_step, width, &layer_names),
        });
    }
    state.paths.insert(connection.name.clone(), full_path);
    Ok(())
}

fn connected_terminal_states(state: &RoutingState, root: &str) -> Vec<(i32, i32, u8)> {
    let mut terminals = Vec::new();
    for geometry in &state.geometry {
        if geometry.anchor.as_ref().is_some_and(|anchor| {
            physical_root(&state.components, anchor) == root
        }) {
            // Start and end on explicit terminals to retain trace connectivity.
            terminals.extend(geometry.cells.first().copied());
            terminals.extend(geometry.cells.last().copied());
        }
    }
    terminals.sort_unstable();
    terminals.dedup();
    terminals
}

fn terminal_key(point: &RoutePoint) -> String {
    point.point_id.clone().or_else(|| point.pcb_port_id.clone()).unwrap_or_else(||
        format!("{}:{}:{}", point.x, point.y, point.layer.as_deref().unwrap_or("all")))
}

fn physical_root(components: &HashMap<String, String>, key: &str) -> String {
    let mut root = key;
    while let Some(parent) = components.get(root) {
        root = parent;
    }
    root.to_owned()
}

fn build_route_plan(
    input: &SimpleRouteJson,
    strategy: RoutePlanStrategy,
) -> Result<Vec<RoutePlanItem>, JsValue> {
    let mut connection_index_by_name = HashMap::new();
    for (connection_index, connection) in input.connections.iter().enumerate() {
        if connection_index_by_name
            .insert(connection.name.clone(), connection_index)
            .is_some()
        {
            return Err(JsValue::from_str(&format!(
                "SimpleRouteJson contains duplicate connection name {}",
                connection.name
            )));
        }
    }

    let mut bus_route_plan = Vec::new();
    let mut scheduled_connection_indices = HashSet::new();
    for bus in &input.buses {
        let bus_label = bus.name.as_deref().unwrap_or("<unnamed>");
        if bus.connection_names.len() < 2 {
            return Err(JsValue::from_str(&format!(
                "Bus {bus_label} must contain at least two connections"
            )));
        }

        let mut bus_connection_indices = Vec::new();
        for connection_name in &bus.connection_names {
            let Some(&connection_index) = connection_index_by_name.get(connection_name) else {
                return Err(JsValue::from_str(&format!(
                    "Bus {bus_label} references unknown connection {connection_name}"
                )));
            };
            if bus_connection_indices.contains(&connection_index) {
                return Err(JsValue::from_str(&format!(
                    "Bus {bus_label} contains connection {connection_name} more than once"
                )));
            }
            if scheduled_connection_indices.contains(&connection_index) {
                return Err(JsValue::from_str(&format!(
                    "Connection {connection_name} belongs to more than one bus"
                )));
            }
            if input.connections[connection_index].points_to_connect.len() < 2 {
                return Err(JsValue::from_str(&format!(
                    "Bus {bus_label} connection {connection_name} has fewer than two endpoints"
                )));
            }
            bus_connection_indices.push(connection_index);
        }

        let reverse_direction =
            bus_should_route_from_last_endpoints(input, &bus_connection_indices);
        let physically_ordered_connection_indices =
            physically_order_bus_connections(input, &bus_connection_indices, reverse_direction);
        let ordered_connection_indices =
            order_bus_connections(&physically_ordered_connection_indices, strategy.bus_order);
        let mut routed_bus_connection_indices = HashSet::new();

        for connection_index in ordered_connection_indices {
            let physical_position = physically_ordered_connection_indices
                .iter()
                .position(|candidate| *candidate == connection_index)
                .expect("bus connection must have a physical position");
            let attraction_connection_index = physical_position
                .checked_sub(1)
                .and_then(|position| physically_ordered_connection_indices.get(position))
                .filter(|candidate| routed_bus_connection_indices.contains(*candidate))
                .or_else(|| {
                    physically_ordered_connection_indices
                        .get(physical_position + 1)
                        .filter(|candidate| routed_bus_connection_indices.contains(*candidate))
                });

            bus_route_plan.push(RoutePlanItem {
                connection_index,
                reverse_direction,
                join_existing_tree: true,
                defer_collapsed_terminals: false,
                attraction_connection_name: attraction_connection_index
                    .map(|index| input.connections[*index].name.clone()),
            });
            routed_bus_connection_indices.insert(connection_index);
            scheduled_connection_indices.insert(connection_index);
        }
    }

    let mut ungrouped_connection_indices = Vec::new();
    for connection_index in 0..input.connections.len() {
        if !scheduled_connection_indices.contains(&connection_index) {
            ungrouped_connection_indices.push(connection_index);
        }
    }
    order_ungrouped_connections(
        input,
        &mut ungrouped_connection_indices,
        strategy.ungrouped_order,
    );

    let mut route_plan = ungrouped_connection_indices
        .into_iter()
        .map(|connection_index| RoutePlanItem {
            connection_index,
            reverse_direction: false,
            join_existing_tree: true,
            defer_collapsed_terminals: false,
            attraction_connection_name: None,
        })
        .collect::<Vec<_>>();
    route_plan.extend(bus_route_plan);

    Ok(route_plan)
}

fn bus_should_route_from_last_endpoints(
    input: &SimpleRouteJson,
    connection_indices: &[usize],
) -> bool {
    let first_endpoints: Vec<_> = connection_indices
        .iter()
        .filter_map(|index| input.connections[*index].points_to_connect.first())
        .collect();
    let last_endpoints: Vec<_> = connection_indices
        .iter()
        .filter_map(|index| input.connections[*index].points_to_connect.last())
        .collect();
    endpoint_span(&last_endpoints) < endpoint_span(&first_endpoints)
}

fn endpoint_span(points: &[&RoutePoint]) -> f64 {
    let min_x = points
        .iter()
        .map(|point| point.x)
        .fold(f64::INFINITY, f64::min);
    let max_x = points
        .iter()
        .map(|point| point.x)
        .fold(f64::NEG_INFINITY, f64::max);
    let min_y = points
        .iter()
        .map(|point| point.y)
        .fold(f64::INFINITY, f64::min);
    let max_y = points
        .iter()
        .map(|point| point.y)
        .fold(f64::NEG_INFINITY, f64::max);
    (max_x - min_x).hypot(max_y - min_y)
}

fn physically_order_bus_connections(
    input: &SimpleRouteJson,
    connection_indices: &[usize],
    use_last_endpoints: bool,
) -> Vec<usize> {
    let endpoint = |connection_index: usize| {
        if use_last_endpoints {
            input.connections[connection_index]
                .points_to_connect
                .last()
                .expect("bus connection must have endpoints")
        } else {
            input.connections[connection_index]
                .points_to_connect
                .first()
                .expect("bus connection must have endpoints")
        }
    };
    let min_x = connection_indices
        .iter()
        .map(|index| endpoint(*index).x)
        .fold(f64::INFINITY, f64::min);
    let max_x = connection_indices
        .iter()
        .map(|index| endpoint(*index).x)
        .fold(f64::NEG_INFINITY, f64::max);
    let min_y = connection_indices
        .iter()
        .map(|index| endpoint(*index).y)
        .fold(f64::INFINITY, f64::min);
    let max_y = connection_indices
        .iter()
        .map(|index| endpoint(*index).y)
        .fold(f64::NEG_INFINITY, f64::max);
    let sort_by_x = max_x - min_x >= max_y - min_y;
    let mut ordered = connection_indices.to_vec();
    ordered.sort_by(|left, right| {
        let left_endpoint = endpoint(*left);
        let right_endpoint = endpoint(*right);
        if sort_by_x {
            left_endpoint.x.total_cmp(&right_endpoint.x)
        } else {
            left_endpoint.y.total_cmp(&right_endpoint.y)
        }
    });
    ordered
}

fn order_bus_connections(
    physically_ordered_connection_indices: &[usize],
    bus_route_order: BusRouteOrder,
) -> Vec<usize> {
    match bus_route_order {
        BusRouteOrder::CenterOut => center_out_order(physically_ordered_connection_indices),
        BusRouteOrder::AdjacentFirst => {
            let mut ordered = physically_ordered_connection_indices.to_vec();
            if ordered.len() > 1 {
                ordered.swap(0, 1);
            }
            ordered
        }
        BusRouteOrder::Physical => physically_ordered_connection_indices.to_vec(),
        BusRouteOrder::ReversePhysical => physically_ordered_connection_indices
            .iter()
            .rev()
            .copied()
            .collect(),
    }
}

fn order_ungrouped_connections(
    input: &SimpleRouteJson,
    connection_indices: &mut [usize],
    ungrouped_route_order: UngroupedRouteOrder,
) {
    match ungrouped_route_order {
        UngroupedRouteOrder::Original => {}
        UngroupedRouteOrder::ShortestFirst => connection_indices.sort_by(|left, right| {
            connection_airwire_length(&input.connections[*left])
                .total_cmp(&connection_airwire_length(&input.connections[*right]))
        }),
        UngroupedRouteOrder::Reverse => connection_indices.reverse(),
        UngroupedRouteOrder::LongestFirst => connection_indices.sort_by(|left, right| {
            connection_airwire_length(&input.connections[*right])
                .total_cmp(&connection_airwire_length(&input.connections[*left]))
        }),
    }
}

fn connection_airwire_length(connection: &SimpleRouteConnection) -> f64 {
    connection
        .points_to_connect
        .windows(2)
        .map(|pair| (pair[1].x - pair[0].x).hypot(pair[1].y - pair[0].y))
        .sum()
}

fn center_out_order(physically_ordered_connection_indices: &[usize]) -> Vec<usize> {
    let mut ordered = Vec::with_capacity(physically_ordered_connection_indices.len());
    let middle = physically_ordered_connection_indices.len() / 2;
    ordered.push(physically_ordered_connection_indices[middle]);
    for offset in 1..physically_ordered_connection_indices.len() {
        if let Some(left_index) = middle.checked_sub(offset) {
            ordered.push(physically_ordered_connection_indices[left_index]);
        }
        if let Some(right_connection_index) =
            physically_ordered_connection_indices.get(middle + offset)
        {
            ordered.push(*right_connection_index);
        }
    }
    ordered
}

// Reserve existing copper just like copper produced earlier in this solve.
// Replaying a phase must not let a later route cross its tracks or vias.
fn preloaded_trace_geometry(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    layer_count: usize,
) -> Result<Vec<RoutedTraceGeometry>, JsValue> {
    let mut geometry = Vec::new();
    for trace in input.traces.iter().flatten() {
        let mut cells = Vec::new();
        let mut via_positions = Vec::new();
        let mut width: f64 = 0.0;
        let mut previous: Option<(f64, f64, usize)> = None;
        for point in &trace.route {
            match point {
                RouteSegment::Wire { x, y, layer, width: wire_width } => {
                    let index = layer_to_index(layer, layer_count)
                        .ok_or_else(|| JsValue::from_str(&format!("Unknown preloaded trace layer {layer}")))?;
                    width = width.max(*wire_width);
                    if let Some((px, py, prior_layer)) = previous {
                        if prior_layer == index {
                            // At most half a cell between samples also covers
                            // long, compacted and non-45-degree wire segments.
                            let steps = ((x - px).abs().max((y - py).abs()) / options.grid_step * 2.0).ceil().max(1.0) as usize;
                            for step in 0..=steps {
                                let t = step as f64 / steps as f64;
                                cells.push((to_grid(px + (x - px) * t, options.grid_step),
                                    to_grid(py + (y - py) * t, options.grid_step), index as u8));
                            }
                        }
                    }
                    cells.push((to_grid(*x, options.grid_step), to_grid(*y, options.grid_step), index as u8));
                    previous = Some((*x, *y, index));
                }
                RouteSegment::Via { x, y, .. } => {
                    via_positions.push((to_grid(*x, options.grid_step), to_grid(*y, options.grid_step)));
                    previous = None;
                }
            }
        }
        cells.sort_unstable();
        cells.dedup();
        let connection_ids = trace.connection_name.iter().chain(trace.source_trace_id.iter()).cloned().collect();
        geometry.push(RoutedTraceGeometry { cells, via_positions, trace_width: width,
            via_pad_diameter: trace.via_diameter.unwrap_or_else(|| get_via_pad_diameter(input)), connection_ids, anchor: None, owner: None });
    }
    Ok(geometry)
}

fn build_obstacle_map(
    input: &SimpleRouteJson,
    options: &WasmRouterOptions,
    layer_count: usize,
    connection_ids: &[String],
    routed_trace_geometry: &[RoutedTraceGeometry],
    current_trace_width: f64,
    current_via_pad_diameter: f64,
) -> GridObstacleMap {
    let mut obstacles = GridObstacleMap::new(layer_count);
    let min_gx = to_grid(input.bounds.min_x, options.grid_step);
    let max_gx = to_grid(input.bounds.max_x, options.grid_step);
    let min_gy = to_grid(input.bounds.min_y, options.grid_step);
    let max_gy = to_grid(input.bounds.max_y, options.grid_step);
    let extra_margin = options.track_margin.max(0) as f64 * options.grid_step;
    let obstacle_to_wire_margin = current_trace_width / 2.0 + options.clearance + extra_margin;
    let obstacle_to_via_margin = current_via_pad_diameter / 2.0 + options.clearance + extra_margin;

    for obstacle in &input.obstacles {
        let connected_to_current_net = obstacle.connected_to.iter().any(|id| {
            connection_ids
                .iter()
                .any(|connection_id| connection_id == id)
        });

        if connected_to_current_net {
            continue;
        }

        let (obs_min_gx, obs_max_gx, obs_min_gy, obs_max_gy) = obstacle_grid_bounds(
            obstacle,
            obstacle_to_wire_margin,
            options.grid_step,
            min_gx,
            max_gx,
            min_gy,
            max_gy,
        );

        let layers = obstacle_layers(obstacle, layer_count);
        let step = options.grid_step;
        for gx in obs_min_gx..=obs_max_gx {
            for gy in obs_min_gy..=obs_max_gy {
                if obstacle_blocks_cell(obstacle, gx, gy, step, obstacle_to_wire_margin) {
                    for &layer in &layers {
                        obstacles.add_blocked_cell(gx, gy, layer);
                    }
                }
            }
        }
        let (min_x, max_x, min_y, max_y) = obstacle_grid_bounds(
            obstacle, obstacle_to_wire_margin + step, step, min_gx, max_gx, min_gy, max_gy,
        );
        for gx in min_x..=max_x {
            for gy in min_y..=max_y {
                if obstacle_blocks_cell(obstacle, gx, gy, step, obstacle_to_wire_margin) {
                    continue;
                }
                for (dx, dy) in [(1, 0), (0, 1), (1, 1), (1, -1)] {
                    let next = (gx + dx, gy + dy);
                    if obstacle_blocks_cell(obstacle, next.0, next.1, step, obstacle_to_wire_margin) {
                        continue;
                    }
                    if pad_blocks_edge(obstacle, (gx, gy), next, step, obstacle_to_wire_margin) {
                        for &layer in &layers {
                            obstacles.add_blocked_edge((gx, gy), next, layer);
                        }
                    }
                }
            }
        }

        let (via_min_gx, via_max_gx, via_min_gy, via_max_gy) = obstacle_grid_bounds(
            obstacle,
            obstacle_to_via_margin,
            options.grid_step,
            min_gx,
            max_gx,
            min_gy,
            max_gy,
        );
        for gx in via_min_gx..=via_max_gx {
            for gy in via_min_gy..=via_max_gy {
                if obstacle_blocks_cell(obstacle, gx, gy, options.grid_step, obstacle_to_via_margin) {
                    obstacles.add_blocked_via(gx, gy);
                }
            }
        }
    }

    for routed_trace in routed_trace_geometry {
        if routed_trace
            .connection_ids
            .iter()
            .any(|id| connection_ids.contains(id))
        {
            // Same-net tracks may join, but independently drilled vias still
            // need physical spacing even when their electrical net matches.
            for &(gx, gy) in &routed_trace.via_positions {
                reserve_via_halo(&mut obstacles, gx, gy,
                    routed_trace.via_pad_diameter / 2.0 + current_via_pad_diameter / 2.0
                        + options.clearance + extra_margin,
                    options.grid_step);
            }
            continue;
        }

        let wire_to_wire_clearance = routed_trace.trace_width / 2.0
            + current_trace_width / 2.0
            + options.clearance
            + extra_margin;
        let previous_wire_to_via_clearance = routed_trace.trace_width / 2.0
            + current_via_pad_diameter / 2.0
            + options.clearance
            + extra_margin;
        let previous_via_to_wire_clearance = routed_trace.via_pad_diameter / 2.0
            + current_trace_width / 2.0
            + options.clearance
            + extra_margin;
        let via_to_via_clearance = routed_trace.via_pad_diameter / 2.0
            + current_via_pad_diameter / 2.0
            + options.clearance
            + extra_margin;

        for &(gx, gy, layer) in &routed_trace.cells {
            reserve_cell_halo(
                &mut obstacles,
                gx,
                gy,
                layer as usize,
                wire_to_wire_clearance,
                options.grid_step,
            );
            reserve_via_halo(
                &mut obstacles,
                gx,
                gy,
                previous_wire_to_via_clearance,
                options.grid_step,
            );
        }

        for &(gx, gy) in &routed_trace.via_positions {
            for layer in 0..layer_count {
                reserve_cell_halo(
                    &mut obstacles,
                    gx,
                    gy,
                    layer,
                    previous_via_to_wire_clearance,
                    options.grid_step,
                );
            }
            reserve_via_halo(
                &mut obstacles,
                gx,
                gy,
                via_to_via_clearance,
                options.grid_step,
            );
        }
    }

    add_board_bounds(&mut obstacles, min_gx, max_gx, min_gy, max_gy);

    obstacles
}

fn add_board_bounds(
    obstacles: &mut GridObstacleMap,
    min_gx: i32,
    max_gx: i32,
    min_gy: i32,
    max_gy: i32,
) {
    let far_min = i32::MIN / 4;
    let far_max = i32::MAX / 4;
    obstacles.set_bga_zone(far_min, far_min, min_gx - 1, far_max);
    obstacles.set_bga_zone(max_gx + 1, far_min, far_max, far_max);
    obstacles.set_bga_zone(min_gx, far_min, max_gx, min_gy - 1);
    obstacles.set_bga_zone(min_gx, max_gy + 1, max_gx, far_max);
}

fn reserve_cell_halo(
    obstacles: &mut GridObstacleMap,
    gx: i32,
    gy: i32,
    layer: usize,
    clearance: f64,
    grid_step: f64,
) {
    let radius = (clearance / grid_step).ceil().max(0.0) as i32;
    let clearance_squared = clearance * clearance;
    for dx in -radius..=radius {
        for dy in -radius..=radius {
            let x_distance = dx as f64 * grid_step;
            let y_distance = dy as f64 * grid_step;
            if x_distance * x_distance + y_distance * y_distance + 1e-12 < clearance_squared {
                obstacles.add_blocked_cell(gx + dx, gy + dy, layer);
            }
        }
    }
}

fn reserve_via_halo(
    obstacles: &mut GridObstacleMap,
    gx: i32,
    gy: i32,
    clearance: f64,
    grid_step: f64,
) {
    let radius = (clearance / grid_step).ceil().max(0.0) as i32;
    let clearance_squared = clearance * clearance;
    for dx in -radius..=radius {
        for dy in -radius..=radius {
            let x_distance = dx as f64 * grid_step;
            let y_distance = dy as f64 * grid_step;
            if x_distance * x_distance + y_distance * y_distance + 1e-12 < clearance_squared {
                obstacles.add_blocked_via(gx + dx, gy + dy);
            }
        }
    }
}

fn obstacle_grid_bounds(
    obstacle: &Obstacle,
    margin: f64,
    grid_step: f64,
    min_gx: i32,
    max_gx: i32,
    min_gy: i32,
    max_gy: i32,
) -> (i32, i32, i32, i32) {
    let (sin, cos) = obstacle.ccw_rotation_degrees.to_radians().sin_cos();
    let half_width = (obstacle.width / 2.0 + margin) * cos.abs() + (obstacle.height / 2.0 + margin) * sin.abs();
    let half_height = (obstacle.width / 2.0 + margin) * sin.abs() + (obstacle.height / 2.0 + margin) * cos.abs();
    let obs_min_gx = to_grid_floor(obstacle.center.x - half_width, grid_step).max(min_gx);
    let obs_max_gx = to_grid_ceil(obstacle.center.x + half_width, grid_step).min(max_gx);
    let obs_min_gy = to_grid_floor(obstacle.center.y - half_height, grid_step).max(min_gy);
    let obs_max_gy = to_grid_ceil(obstacle.center.y + half_height, grid_step).min(max_gy);

    (obs_min_gx, obs_max_gx, obs_min_gy, obs_max_gy)
}

fn obstacle_layers(obstacle: &Obstacle, layer_count: usize) -> Vec<usize> {
    let mut layers = Vec::new();

    for layer in &obstacle.layers {
        if let Some(index) = layer_to_index(layer, layer_count) {
            layers.push(index);
        }
    }

    if layers.is_empty() {
        if let Some(index) = obstacle
            .layer
            .as_deref()
            .and_then(|layer| layer_to_index(layer, layer_count))
        {
            layers.push(index);
        }
    }

    if layers.is_empty() {
        return (0..layer_count).collect();
    }

    layers.sort_unstable();
    layers.dedup();
    layers
}

fn point_states(
    input: &SimpleRouteJson,
    point: &RoutePoint,
    layer_count: usize,
    layer_names: &[String],
    grid_step: f64,
) -> Vec<(i32, i32, u8)> {
    let gx = to_grid(point.x, grid_step);
    let gy = to_grid(point.y, grid_step);

    let explicit_layer = point.layer.as_deref().and_then(|layer| {
        layer_names
            .iter()
            .position(|name| name == layer)
            .or_else(|| layer_to_index(layer, layer_count))
    });

    if let Some(explicit_layer) = explicit_layer {
        let inferred_states = infer_point_states(input, point, layer_count, grid_step);
        let filtered_states: Vec<_> = inferred_states
            .into_iter()
            .filter(|(_, _, layer)| *layer as usize == explicit_layer)
            .collect();
        if !filtered_states.is_empty() {
            return filtered_states;
        }

        return vec![(gx, gy, explicit_layer as u8)];
    }

    let inferred_states = infer_point_states(input, point, layer_count, grid_step);
    if !inferred_states.is_empty() {
        return inferred_states;
    }

    (0..layer_count)
        .map(|layer| (gx, gy, layer as u8))
        .collect()
}

fn infer_point_states(
    input: &SimpleRouteJson,
    point: &RoutePoint,
    layer_count: usize,
    grid_step: f64,
) -> Vec<(i32, i32, u8)> {
    let point_ids = point_ids(point);
    if point_ids.is_empty() {
        return Vec::new();
    }

    let center_gx = to_grid(point.x, grid_step);
    let center_gy = to_grid(point.y, grid_step);
    let mut states = Vec::new();
    for obstacle in &input.obstacles {
        if !obstacle
            .connected_to
            .iter()
            .any(|connected_id| point_ids.iter().any(|point_id| *point_id == connected_id))
        {
            continue;
        }

        if !point_inside_obstacle(point, obstacle) {
            continue;
        }

        let layers = obstacle_layers(obstacle, layer_count);
        if layers.len() == 1 {
            add_single_layer_pad_breakout_states(&mut states, obstacle, layers[0] as u8, grid_step);
        } else {
            for &layer in &layers {
                push_unique_state(&mut states, center_gx, center_gy, layer as u8);
            }
        }
    }

    states
}

fn add_single_layer_pad_breakout_states(
    states: &mut Vec<(i32, i32, u8)>,
    obstacle: &Obstacle,
    layer: u8,
    grid_step: f64,
) {
    let (sin, cos) = obstacle.ccw_rotation_degrees.to_radians().sin_cos();
    // An interior BGA pin may have no planar escape but still admit a via.
    // Keep its actual terminal as a search state; foreign-copper wire and via
    // clearance remain enforced by the obstacle map and the search kernel.
    push_unique_state(states, to_grid(obstacle.center.x, grid_step),
        to_grid(obstacle.center.y, grid_step), layer);
    for (x, y) in [
        (-obstacle.width / 2.0 - grid_step, 0.0),
        (obstacle.width / 2.0 + grid_step, 0.0),
        (0.0, -obstacle.height / 2.0 - grid_step),
        (0.0, obstacle.height / 2.0 + grid_step),
    ] {
        push_unique_state(states,
            to_grid(obstacle.center.x + x * cos - y * sin, grid_step),
            to_grid(obstacle.center.y + x * sin + y * cos, grid_step),
            layer);
    }
}

fn push_unique_state(states: &mut Vec<(i32, i32, u8)>, gx: i32, gy: i32, layer: u8) {
    let state = (gx, gy, layer);
    if !states.contains(&state) {
        states.push(state);
    }
}

fn attach_endpoint_cells(
    mut path: Vec<(i32, i32, u8)>,
    start: Option<&RoutePoint>,
    end: Option<&RoutePoint>,
    grid_step: f64,
) -> Vec<(i32, i32, u8)> {
    if let (Some(start), Some(&(first_x, first_y, first_layer))) = (start, path.first()) {
        let start_cell = (
            to_grid(start.x, grid_step),
            to_grid(start.y, grid_step),
            first_layer,
        );
        if (first_x, first_y, first_layer) != start_cell {
            path.insert(0, start_cell);
        }
    }

    if let (Some(end), Some(&(last_x, last_y, last_layer))) = (end, path.last()) {
        let end_cell = (
            to_grid(end.x, grid_step),
            to_grid(end.y, grid_step),
            last_layer,
        );
        if (last_x, last_y, last_layer) != end_cell {
            path.push(end_cell);
        }
    }

    path
}

fn point_ids(point: &RoutePoint) -> Vec<&String> {
    let mut ids = Vec::new();
    if let Some(id) = &point.point_id {
        ids.push(id);
    }
    if let Some(id) = &point.pcb_port_id {
        ids.push(id);
    }
    ids
}

fn obstacle_local_position(x: f64, y: f64, obstacle: &Obstacle) -> (f64, f64) {
    let (sin, cos) = obstacle.ccw_rotation_degrees.to_radians().sin_cos();
    let dx = x - obstacle.center.x;
    let dy = y - obstacle.center.y;
    (dx * cos + dy * sin, -dx * sin + dy * cos)
}

fn obstacle_blocks_cell(obstacle: &Obstacle, gx: i32, gy: i32, step: f64, margin: f64) -> bool {
    // Rotate the grid center into the pad frame instead of treating its
    // axis-aligned bounding box as copper.
    let (x, y) = obstacle_local_position(gx as f64 * step, gy as f64 * step, obstacle);
    let margin = margin - step * 1e-9;
    if matches!(obstacle.obstacle_type.as_deref(), Some("oval" | "circle")) {
        let radius = obstacle.width.min(obstacle.height) / 2.0 + margin;
        let (dx, dy) = if obstacle.width >= obstacle.height {
            ((x.abs() - (obstacle.width-obstacle.height)/2.0).max(0.0), y.abs())
        } else {
            (x.abs(), (y.abs() - (obstacle.height-obstacle.width)/2.0).max(0.0))
        };
        dx * dx + dy * dy < radius * radius
    } else {
        x.abs() < obstacle.width / 2.0 + margin
            && y.abs() < obstacle.height / 2.0 + margin
    }
}

type LocalPoint = (f64, f64);

fn point_segment_distance_squared(point: LocalPoint, start: LocalPoint, end: LocalPoint) -> f64 {
    let dx = end.0 - start.0;
    let dy = end.1 - start.1;
    let length_squared = dx * dx + dy * dy;
    let t = if length_squared == 0.0 {
        0.0
    } else {
        (((point.0 - start.0) * dx + (point.1 - start.1) * dy) / length_squared)
            .clamp(0.0, 1.0)
    };
    (point.0 - start.0 - t * dx).powi(2) + (point.1 - start.1 - t * dy).powi(2)
}

fn pad_blocks_edge(
    obstacle: &Obstacle,
    start: (i32, i32),
    end: (i32, i32),
    step: f64,
    margin: f64,
) -> bool {
    // A capsule is a degenerate rectangle expanded by its round end radius.
    let mut half_width = obstacle.width / 2.0;
    let mut half_height = obstacle.height / 2.0;
    let mut margin = margin - step * 1e-9;
    if matches!(obstacle.obstacle_type.as_deref(), Some("oval" | "circle")) {
        let radius = half_width.min(half_height);
        half_width -= radius;
        half_height -= radius;
        margin += radius;
    }
    let a = obstacle_local_position(start.0 as f64 * step, start.1 as f64 * step, obstacle);
    let b = obstacle_local_position(end.0 as f64 * step, end.1 as f64 * step, obstacle);
    let margin_squared = margin * margin;
    let distance_to_rectangle = |(x, y): LocalPoint| {
        (x.abs() - half_width).max(0.0).powi(2) + (y.abs() - half_height).max(0.0).powi(2)
    };
    if distance_to_rectangle(a).min(distance_to_rectangle(b)) < margin_squared {
        return true;
    }
    // If the segment misses the rectangular core, the closest pair is either
    // a segment endpoint against an edge or a corner against the segment.
    if [-half_width, half_width].into_iter().any(|x| {
        [-half_height, half_height].into_iter().any(|y| {
            point_segment_distance_squared((x, y), a, b) < margin_squared
        })
    }) {
        return true;
    }
    let mut enter: f64 = 0.0;
    let mut leave: f64 = 1.0;
    for (from, to, half) in [(a.0, b.0, half_width), (a.1, b.1, half_height)] {
        let delta = to - from;
        if delta.abs() < 1e-12 {
            if from.abs() > half {
                return false;
            }
        } else {
            let t1 = (-half - from) / delta;
            let t2 = (half - from) / delta;
            enter = enter.max(t1.min(t2));
            leave = leave.min(t1.max(t2));
        }
    }
    enter <= leave
}

fn point_inside_obstacle(point: &RoutePoint, obstacle: &Obstacle) -> bool {
    let (x, y) = obstacle_local_position(point.x, point.y, obstacle);
    if matches!(obstacle.obstacle_type.as_deref(), Some("oval" | "circle")) {
        let radius = obstacle.width.min(obstacle.height) / 2.0 + 1e-9;
        let (dx, dy) = if obstacle.width >= obstacle.height {
            ((x.abs() - (obstacle.width-obstacle.height)/2.0).max(0.0), y.abs())
        } else {
            (x.abs(), (y.abs() - (obstacle.height-obstacle.width)/2.0).max(0.0))
        };
        dx * dx + dy * dy <= radius * radius
    } else {
        x.abs() <= obstacle.width / 2.0 + 1e-9 && y.abs() <= obstacle.height / 2.0 + 1e-9
    }
}

fn endpoint_positions(sources: &[(i32, i32, u8)], targets: &[(i32, i32, u8)]) -> Vec<(i32, i32)> {
    let mut positions = Vec::new();
    for &(gx, gy, _) in sources.iter().chain(targets.iter()) {
        if !positions.contains(&(gx, gy)) {
            positions.push((gx, gy));
        }
    }
    positions
}

fn grid_path_to_route(
    path: &[(i32, i32, u8)],
    grid_step: f64,
    width: f64,
    layer_names: &[String],
) -> Vec<RouteSegment> {
    let mut route = Vec::new();
    let Some(&(first_x, first_y, first_layer)) = path.first() else {
        return route;
    };

    route.push(RouteSegment::Wire {
        x: from_grid(first_x, grid_step),
        y: from_grid(first_y, grid_step),
        layer: layer_name(first_layer, layer_names),
        width,
    });

    for (index, pair) in path.windows(2).enumerate() {
        let (prev_x, prev_y, prev_layer) = pair[0];
        let (x, y, layer) = pair[1];

        if layer != prev_layer {
            let via_x = from_grid(prev_x, grid_step);
            let via_y = from_grid(prev_y, grid_step);
            route.push(RouteSegment::Via {
                x: via_x,
                y: via_y,
                from_layer: layer_name(prev_layer, layer_names),
                to_layer: layer_name(layer, layer_names),
            });
            route.push(RouteSegment::Wire {
                x: via_x,
                y: via_y,
                layer: layer_name(layer, layer_names),
                width,
            });
            continue;
        }

        if let Some(&(next_x, next_y, next_layer)) = path.get(index + 2) {
            let (dx, dy) = (i64::from(x) - i64::from(prev_x), i64::from(y) - i64::from(prev_y));
            let (next_dx, next_dy) = (i64::from(next_x) - i64::from(x), i64::from(next_y) - i64::from(y));
            // A pad escape can share the next step's octant at a different
            // angle. Removing that bend would move the emitted copper.
            if layer == next_layer && dx * next_dy == dy * next_dx && dx * next_dx + dy * next_dy > 0 {
                continue;
            }
        }

        route.push(RouteSegment::Wire {
            x: from_grid(x, grid_step),
            y: from_grid(y, grid_step),
            layer: layer_name(layer, layer_names),
            width,
        });
    }

    route
}

fn get_trace_width(input: &SimpleRouteJson, connection: &SimpleRouteConnection) -> f64 {
    connection
        .width
        .as_ref()
        .and_then(NumberOrString::as_f64)
        .or_else(|| {
            connection
                .nominal_trace_width
                .as_ref()
                .and_then(NumberOrString::as_f64)
        })
        .or_else(|| {
            input
                .nominal_trace_width
                .as_ref()
                .and_then(NumberOrString::as_f64)
        })
        .or_else(|| {
            input
                .min_trace_width
                .as_ref()
                .and_then(NumberOrString::as_f64)
        })
        .unwrap_or(0.2)
}

fn get_via_pad_diameter(input: &SimpleRouteJson) -> f64 {
    input
        .min_via_pad_diameter
        .as_ref()
        .and_then(NumberOrString::as_f64)
        .or_else(|| {
            input
                .legacy_min_via_pad_diameter
                .as_ref()
                .and_then(NumberOrString::as_f64)
        })
        .unwrap_or(0.3)
}

fn get_path_via_positions(path: &[(i32, i32, u8)]) -> Vec<(i32, i32)> {
    let mut via_positions = Vec::new();
    for pair in path.windows(2) {
        if pair[0].2 != pair[1].2 {
            let position = (pair[0].0, pair[0].1);
            if !via_positions.contains(&position) {
                via_positions.push(position);
            }
        }
    }
    via_positions
}

fn get_connection_ids(connection: &SimpleRouteConnection) -> Vec<String> {
    let mut ids = vec![connection.name.clone()];
    if let Some(root_name) = &connection.root_connection_name {
        ids.push(root_name.clone());
    }
    if let Some(id) = &connection.source_trace_id {
        ids.push(id.clone());
    }
    for point in &connection.points_to_connect {
        if let Some(id) = &point.point_id {
            ids.push(id.clone());
        }
        if let Some(id) = &point.pcb_port_id {
            ids.push(id.clone());
        }
    }
    ids
}

fn get_layer_names(layer_count: usize) -> Vec<String> {
    if layer_count <= 1 {
        return vec!["top".to_string()];
    }
    if layer_count == 2 {
        return vec!["top".to_string(), "bottom".to_string()];
    }

    let mut layers = vec!["top".to_string()];
    for index in 1..(layer_count - 1) {
        layers.push(format!("inner{index}"));
    }
    layers.push("bottom".to_string());
    layers
}

fn layer_name(layer: u8, layer_names: &[String]) -> String {
    layer_names
        .get(layer as usize)
        .cloned()
        .unwrap_or_else(|| format!("inner{layer}"))
}

fn layer_to_index(layer: &str, layer_count: usize) -> Option<usize> {
    match layer {
        "top" | "F.Cu" => Some(0),
        "bottom" | "B.Cu" => Some(layer_count.saturating_sub(1)),
        _ if layer.starts_with("inner") => layer[5..].parse::<usize>().ok(),
        _ => None,
    }
    .filter(|index| *index < layer_count)
}

fn to_grid(value: f64, grid_step: f64) -> i32 {
    (value / grid_step).round() as i32
}

fn to_grid_floor(value: f64, grid_step: f64) -> i32 {
    (value / grid_step).floor() as i32
}

fn to_grid_ceil(value: f64, grid_step: f64) -> i32 {
    (value / grid_step).ceil() as i32
}

fn from_grid(value: i32, grid_step: f64) -> f64 {
    let scaled = value as f64 * grid_step;
    (scaled * 1_000_000.0).round() / 1_000_000.0
}

fn terminals_share_pad(
    input: &SimpleRouteJson,
    start: &RoutePoint,
    end: &RoutePoint,
    layer: usize,
    layer_count: usize,
    connection_ids: &[String],
) -> bool {
    input.obstacles.iter().any(|pad| {
        pad.connected_to.iter().any(|id| connection_ids.contains(id))
            && obstacle_layers(pad, layer_count).contains(&layer)
            && point_inside_obstacle(start, pad)
            && point_inside_obstacle(end, pad)
    })
}


#[cfg(test)]
mod route_geometry_tests {
    use super::*;

    #[test]
    fn compaction_preserves_a_pad_escape_at_a_different_angle() {
        let path = [(0, 0, 0), (2, 1, 0), (3, 2, 0), (4, 3, 0)];
        let route = grid_path_to_route(&path, 0.1, 0.1, &["top".to_owned()]);
        let points: Vec<_> = route.iter().filter_map(|segment| match segment {
            RouteSegment::Wire { x, y, .. } => Some((*x, *y)),
            _ => None,
        }).collect();
        assert_eq!(points, [(0.0, 0.0), (0.2, 0.1), (0.4, 0.3)]);
    }
}
