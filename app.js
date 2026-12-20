"use strict";
/*
 * Mixed Traffic Workbench controller.
 * Engine: mixed.js (continuous-space Model extending lane engine.js Simulation); engine files
 * are never modified here. Renderer, inspectors and comparison helpers live in view.js.
 * This file owns state, the canvas camera, menus, tools, run control, live metrics, the run
 * chart, file/localStorage handling and the scenario library / confirm / help dialogs.
 */

const byId = (id) => document.getElementById(id);
const { DT, STOP_SPEED } = Traffic;
const STORAGE_KEY = "mixed-traffic-workbench-v1";
const canvas = byId("network");
const ctx = canvas.getContext("2d");

// The mixed Model normalizes a clone of the scenario, so `scenario` is always complete
// (fleet, obstacles, road widths, route compositions).
let simulation = new Mixed.Model(Mixed.example(0));
let scenario = simulation.scenario;
let mode = "idle";            // run state: idle | running | paused | finished | stopped
let tool = "select";
let selection;                // { type: "road"|"node"|"route"|"vehicle"|"fleet"|"obstacle", id }
let anchor;
let pan;                      // active pan gesture { x, y, pointerId, moved }
let clockDebt = 0;
let previousFrame;
let width = 1;
let height = 1;
let density = 1;
let camera = { x: 0, y: 0, scale: 1 };
let autoFit = true;
let edited = false;           // scenario edited since it was loaded / saved
let activeView = "network";   // network | analytics | compare
let compareToken = 0;         // incremented whenever comparison output is reset
let compareBusy = false;
let cachedMetrics = { sim: null, tick: -1, value: null };
let domMetrics = { sim: null, tick: -1, mode: null };
let lastAudit = { sim: null, tick: -1, collisions: 0, boundary: 0 };
let heavy = { sim: null, tick: -1, at: 0 };
let confirmResolve = null;

function status(message, kind = "") {
  const el = byId("status");
  if (!el) return;
  el.textContent = message;
  el.title = message;
  if (kind) el.dataset.kind = kind; else delete el.dataset.kind;
}

function node(id) {
  return scenario.nodes.find((n) => n.id === id);
}

function make(tag, content, attributes = {}) {
  const element = document.createElement(tag);
  if (content !== undefined && content !== null) element.textContent = String(content);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/* Wraps a UI action so thrown errors and rejected promises are reported in the status bar.
   Synchronous throws are reported synchronously so form validation feedback is immediate. */
function safe(action) {
  return (...args) => {
    try {
      const result = action(...args);
      if (result && typeof result.then === "function") {
        result.catch((error) => status((error && error.message) || String(error), "error"));
      }
      return result;
    } catch (error) {
      status((error && error.message) || String(error), "error");
      return undefined;
    }
  };
}

function nextName(base, rows) {
  let i = 1;
  while (rows.some((r) => r.id === base + " " + i)) i++;
  return base + " " + i;
}

/* ============================ Confirmation dialog ============================ */
function askConfirm({ title = "Confirm action", message = "", confirmLabel = "Confirm" } = {}) {
  const backdrop = byId("confirmBackdrop");
  if (!backdrop) return Promise.resolve(window.confirm(message));
  if (confirmResolve) { const previous = confirmResolve; confirmResolve = null; previous(false); }
  byId("confirmTitle").textContent = title;
  byId("confirmMessage").textContent = message;
  const ok = byId("confirmOk");
  ok.textContent = confirmLabel;
  backdrop.hidden = false;
  try { ok.focus(); } catch (e) { /* ignore */ }
  return new Promise((resolve) => { confirmResolve = resolve; });
}

function settleConfirm(result) {
  const backdrop = byId("confirmBackdrop");
  if (!confirmResolve) { if (backdrop) backdrop.hidden = true; return; }
  const resolve = confirmResolve;
  confirmResolve = null;
  if (backdrop) backdrop.hidden = true;
  resolve(result);
}

/* Returns true synchronously when no confirmation is needed, otherwise a Promise<boolean>. */
function confirmReplace(actionLabel) {
  if (!edited && simulation.tick === 0) return true;
  const detail = simulation.tick > 0
    ? "The current run (" + simulation.time.toFixed(1) + " s simulated) and its results will be discarded"
    : "Unsaved edits to this scenario will be discarded";
  return askConfirm({
    title: "Replace current scenario?",
    message: "“" + scenario.name + "” will be replaced by " + actionLabel + ". " + detail + ". This cannot be undone.",
    confirmLabel: "Replace scenario"
  });
}

/* ============================ Scenario state ============================ */
function resetComparison() {
  compareToken++;
  const body = byId("comparisonRows");
  if (body) {
    const tr = make("tr");
    tr.append(make("td", "No comparison yet. Choose “Compare both modes” to run this scenario in both lateral modes.", { colspan: "5" }));
    body.replaceChildren(tr);
  }
  const out = byId("comparison");
  if (out) out.textContent = "Runs the current scenario twice with identical roads, demand, composition, fleet, signals, seed and arrival schedule; only lateral freedom differs.";
  const cmpBody = byId("compareBody");
  if (cmpBody) cmpBody.hidden = true;
  const config = byId("compareConfig");
  if (config) config.replaceChildren();
  const charts = byId("compareCharts");
  if (charts) charts.replaceChildren();
}

function setScenario(next, message, fit = false) {
  const loaded = new Mixed.Model(next);
  simulation = loaded;
  scenario = loaded.scenario;
  mode = "idle";
  edited = false;
  clockDebt = 0;
  anchor = undefined;
  pan = undefined;
  cachedMetrics = { sim: null, tick: -1, value: null };
  domMetrics = { sim: null, tick: -1, mode: null };
  lastAudit = { sim: null, tick: -1, collisions: 0, boundary: 0 };
  heavy = { sim: null, tick: -1, at: 0 };
  pendingExample = null;
  if (fit) { selection = undefined; fitNetwork(); }
  resetComparison();
  renderInterface();
  status(message, "ok");
}

function change(transform, message = "Scenario updated. Run reset.") {
  if (mode === "running") throw new Error("Pause or stop the run before editing.");
  const next = structuredClone(scenario);
  transform(next);
  setScenario(next, message);
  edited = true;
}

/* ============================ Camera and painting ============================ */
function fitNetwork() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const include = (x, y) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (const n of scenario.nodes) include(n.x, n.y);
  for (const r of simulation.roads.values()) {
    for (let i = 0; i <= 24; i++) {
      const s = r.length * i / 24;
      const w = r.at(s).w;
      for (const side of [-1, 1]) { const p = r.at(s, side * w / 2); include(p.x, p.y); }
    }
  }
  for (const o of scenario.obstacles) {
    const r = simulation.roads.get(o.road);
    if (!r) continue;
    const p = r.at(Math.min(r.length, Math.max(0, o.s)), 0);
    include(p.x - o.length / 2, p.y - o.length / 2);
    include(p.x + o.length / 2, p.y + o.length / 2);
  }
  autoFit = true;
  if (!Number.isFinite(x0)) {
    camera = { x: 0, y: 0, scale: Math.max(1, Math.min(3, Math.min(width, height) / 420)) };
    return;
  }
  const padX = Math.max(36, Math.min(60, width * 0.055));
  const padY = Math.max(46, Math.min(64, height * 0.085));
  const availW = Math.max(60, width - padX * 2);
  const availH = Math.max(60, height - padY * 2);
  const spanX = Math.max(24, x1 - x0);
  const spanY = Math.max(24, y1 - y0);
  const scale = Math.max(0.01, Math.min(9, availW / spanX, availH / spanY));
  camera = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale };
}

function screen(x, y) {
  return [(x - camera.x) * camera.scale + width / 2, (y - camera.y) * camera.scale + height / 2];
}

function world(x, y) {
  return { x: (x - width / 2) / camera.scale + camera.x, y: (y - height / 2) / camera.scale + camera.y };
}

function zoom(factor, x = width / 2, y = height / 2) {
  if (activeView !== "network") showView("network");
  autoFit = false;
  const anchored = world(x, y);
  camera.scale = Math.max(0.005, Math.min(30, camera.scale * factor));
  const updated = world(x, y);
  camera.x += anchored.x - updated.x;
  camera.y += anchored.y - updated.y;
}

function fitAndPaint() {
  fitNetwork();
  paint();
}

function gridStep(minimumWorld) {
  const power = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, minimumWorld))));
  for (const m of [1, 2, 5, 10]) if (power * m >= minimumWorld) return power * m;
  return power * 10;
}

function strokeScreen(a, b, color, weight) {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.stroke();
}

function paint() {
  if (width < 2 || height < 2) return;
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.fillStyle = "#edf1f4";
  ctx.fillRect(0, 0, width, height);
  const gridSize = gridStep(26 / camera.scale);
  const grid = gridSize * camera.scale;
  const major = grid * 5;
  const [sx, sy] = screen(0, 0);
  // Origin-relative minor and major grid lines.
  for (let x = ((sx % grid) + grid) % grid; x < width; x += grid) {
    const isMajor = Math.abs(((x - sx) % major + major) % major) < 0.5 || Math.abs(((x - sx) % major + major) % major - major) < 0.5;
    strokeScreen([Math.round(x) + 0.5, 0], [Math.round(x) + 0.5, height], isMajor ? "#d6dfe6" : "#e3e9ee", 1);
  }
  for (let y = ((sy % grid) + grid) % grid; y < height; y += grid) {
    const isMajor = Math.abs(((y - sy) % major + major) % major) < 0.5 || Math.abs(((y - sy) % major + major) % major - major) < 0.5;
    strokeScreen([0, Math.round(y) + 0.5], [width, Math.round(y) + 0.5], isMajor ? "#d6dfe6" : "#e3e9ee", 1);
  }
  // World origin axes (subtle) when in view.
  if (sx >= 0 && sx <= width) strokeScreen([Math.round(sx) + 0.5, 0], [Math.round(sx) + 0.5, height], "#c3d0da", 1.2);
  if (sy >= 0 && sy <= height) strokeScreen([0, Math.round(sy) + 0.5], [width, Math.round(sy) + 0.5], "#c3d0da", 1.2);
  drawNetwork();
  const scaleEl = byId("scale");
  if (scaleEl) {
    scaleEl.style.width = Math.max(24, Math.round(grid)) + "px";
    scaleEl.textContent = gridSize >= 1000 ? (gridSize / 1000) + " km" : gridSize + " m";
  }
  const gridLabel = byId("gridLabel");
  if (gridLabel) gridLabel.textContent = "Grid " + (gridSize >= 1000 ? (gridSize / 1000) + " km" : gridSize + " m") + " · " + camera.scale.toFixed(2) + " px/m";
}

/* ============================ Selection and tools ============================ */
function select(type, id) {
  selection = type ? { type, id } : undefined;
  anchor = tool === "road" ? anchor : undefined;
  renderInterface();
}

function setTool(next) {
  tool = next;
  anchor = undefined;
  for (const button of document.querySelectorAll("#tools .tb-btn[data-tool]")) {
    button.setAttribute("aria-pressed", button.dataset.tool === tool ? "true" : "false");
  }
  const stage = byId("stage");
  if (stage) {
    stage.classList.toggle("tool-road", tool === "road");
    stage.classList.toggle("tool-pan", tool === "pan");
  }
  const hint = byId("hint");
  if (hint) {
    hint.textContent = {
      select: "Select: click a road, junction, vehicle or obstacle on the canvas, or use the Network Explorer.",
      road: "Draw road: click the start point, then the end point. Click near a junction to attach. Endpoints must be at least 15 m apart.",
      pan: "Pan: drag the workspace. The middle mouse button pans in any tool; the wheel zooms at the pointer."
    }[tool] || "";
  }
  syncMenus();
  if (activeView === "network") paint();
}

function clickMap(x, y) {
  const snapped = scenario.nodes.find((n) => {
    const [nx, ny] = screen(n.x, n.y);
    return Math.hypot(nx - x, ny - y) <= 11;
  });
  if (tool === "road") {
    if (mode === "running") { status("Pause or stop the run before editing.", "error"); return; }
    const point = snapped || world(x, y);
    if (!anchor) {
      anchor = point;
      status("Start point set. Choose the road end. Direction runs from the first point to the second.", "info");
      return;
    }
    const start = anchor;
    anchor = undefined;
    const startWorld = start.id ? node(start.id) : start;
    const endWorld = point.id ? node(point.id) : point;
    if (!startWorld || !endWorld) return;
    if (Math.hypot(endWorld.x - startWorld.x, endWorld.y - startWorld.y) < 15) {
      throw new Error("Roads need endpoints at least 15 m apart.");
    }
    const id = nextName("Road", scenario.roads);
    change((draft) => {
      const endpoint = (p) => {
        if (p.id) return p.id;
        const nid = nextName("Node", draft.nodes);
        draft.nodes.push({ id: nid, x: Math.round(p.x), y: Math.round(p.y) });
        return nid;
      };
      draft.roads.push({ id, from: endpoint(start), to: endpoint(point), width: 7, endWidth: 7, lanes: 2, speed: 50, marks: true, bend: 0, median: 1, priority: 0 });
    }, "Road “" + id + "” added. Draw another road or switch back to Select.");
    select("road", id);
    return;
  }
  if (tool !== "select") return;
  let bestVehicle, bestDistance = 11;
  for (const v of simulation.vehicles.values()) {
    const [vx, vy] = screen(v.x, v.y);
    const d = Math.hypot(vx - x, vy - y);
    if (d < bestDistance) { bestDistance = d; bestVehicle = v; }
  }
  if (bestVehicle) { select("vehicle", bestVehicle.id); return; }
  for (let i = 0; i < simulation.obstacles.length; i++) {
    const o = simulation.obstacles[i];
    const [ox, oy] = screen(o.x, o.y);
    if (Math.hypot(ox - x, oy - y) < Math.max(10, Math.min(o.length, o.width) * camera.scale * 0.6)) { select("obstacle", i); return; }
  }
  if (snapped) { select("node", snapped.id); return; }
  const r = nearestRoad(x, y);
  select(r ? "road" : undefined, r ? r.id : undefined);
}

function addJunction() {
  if (mode === "running") throw new Error("Pause or stop the run before editing.");
  if (scenario.nodes.length >= 500) throw new Error("At most 500 nodes are supported per scenario.");
  const centre = world(width / 2, height / 2);
  const id = nextName("Node", scenario.nodes);
  change((draft) => {
    draft.nodes.push({ id, x: Math.round(centre.x), y: Math.round(centre.y) });
  }, "Junction " + id + " added at the centre of the view. Attach roads to it with Draw road.");
  const section = document.querySelector('.exp-section[data-section="junctions"]');
  if (section) section.open = true;
  select("node", id);
  showView("network");
}

function configureSignals() {
  if (mode === "running") throw new Error("Pause or stop the run before editing.");
  const incomingOf = (id) => scenario.roads.filter((r) => r.to === id);
  let target;
  if (selection && selection.type === "node" && incomingOf(selection.id).length >= 2) target = selection.id;
  if (!target) {
    const candidates = scenario.nodes.filter((n) => incomingOf(n.id).length >= 2);
    const signalised = candidates.find((n) => scenario.signals.some((s) => s.node === n.id));
    const big = candidates.find((n) => incomingOf(n.id).length + scenario.roads.filter((r) => r.from === n.id).length >= 3);
    target = (signalised || big || candidates[0] || {}).id;
  }
  if (!target) throw new Error("Select a junction with two or more incoming roads first, then choose Configure traffic signals.");
  select("node", target);
  showView("network");
  const group = byId("grpObject");
  if (group) group.open = true;
  const section = document.querySelector('.exp-section[data-section="signals"]');
  if (section) section.open = true;
  const forms = byId("properties").querySelectorAll("form");
  const signalForm = forms[forms.length - 1];
  if (signalForm && signalForm.querySelector('[name="greenA"]')) signalForm.scrollIntoView({ block: "center" });
  status("Signal settings for junction " + target + " are shown in the Properties Inspector.", "info");
}

function addRouteTemplate() {
  if (mode === "running") throw new Error("Pause or stop the run before editing.");
  const group = byId("grpObject");
  if (group) group.open = true;
  const section = document.querySelector('.exp-section[data-section="routes"]');
  if (section) section.open = true;
  select("route");
  const first = byId("properties").querySelector("form input");
  if (first) { try { first.focus(); } catch (e) { /* ignore */ } }
  status("New route template opened in the Properties Inspector. Enter roads, demand and composition, then choose Apply.", "info");
}

function addObstacle() {
  if (mode === "running") throw new Error("Pause or stop the run before editing.");
  if (!selection || selection.type !== "road") throw new Error("Select a road first, then choose Add obstacle.");
  const roadId = selection.id;
  const r = simulation.roads.get(roadId);
  if (!r) throw new Error("Selected road no longer exists.");
  if (scenario.obstacles.length >= 50) throw new Error("At most 50 obstacles are supported per scenario.");
  const index = scenario.obstacles.length;
  const s = Math.round(r.length / 2 * 10) / 10;
  change((draft) => {
    draft.obstacles.push({ road: roadId, s, d: 0, length: 6, width: 2 });
  }, "Obstacle added at mid-road. Adjust it in the Properties Inspector.");
  select("obstacle", index);
}

function focusScenario() {
  const group = byId("grpScenario");
  if (group) group.open = true;
  const form = byId("scenario");
  form.scrollIntoView({ block: "start" });
  const nameInput = form.elements.name;
  if (nameInput && !nameInput.disabled) { try { nameInput.focus(); nameInput.select(); } catch (e) { /* ignore */ } }
  if (mode === "running") status("Pause or stop the run before editing scenario settings.", "info");
}

/* ============================ Workspace tabs ============================ */
const VIEWS = ["network", "analytics", "compare"];

function showView(name) {
  if (!VIEWS.includes(name)) return;
  activeView = name;
  for (const tab of document.querySelectorAll(".doc-tab")) {
    const on = tab.dataset.view === name;
    tab.setAttribute("aria-selected", on ? "true" : "false");
    tab.tabIndex = on ? 0 : -1;
  }
  for (const v of VIEWS) {
    const el = byId("view-" + v);
    if (el) el.hidden = v !== name;
  }
  if (name === "network") {
    syncCanvasSize();
    if (width > 1 && height > 1) {
      if (autoFit && !simulation.tick) fitNetwork();
      paint();
    }
  }
  if (name === "analytics") {
    heavy.sim = null;
    setTimeout(() => { if (activeView === "analytics") drawChart(); }, 0);
  }
  syncMenus();
}

/* ============================ Form helpers ============================ */
let pendingExample = null; // built-in scenario staged in the header picker but not loaded yet

function field(title, name, value, options = {}, tag = "input") {
  const label = make("label");
  label.append(make("span", title, { class: "field-label" }));
  let control;
  if (tag === "select") {
    control = make("select", undefined, { name });
    for (const [val, text] of options.choices || []) control.append(make("option", text, { value: String(val) }));
    if (options.multiple) { control.multiple = true; control.size = Math.min(Number(options.size) || 4, Math.max(2, (options.choices || []).length)); }
    if (options.title) control.title = options.title;
    if (Array.isArray(value)) {
      for (const opt of control.options) opt.selected = value.includes(opt.value);
    } else if (value !== undefined && value !== null) {
      control.value = String(value);
    }
  } else if (tag === "textarea") {
    control = make("textarea", value === undefined || value === null ? "" : String(value), { name, rows: String(options.rows || 2), spellcheck: "false" });
    if (options.placeholder) control.placeholder = options.placeholder;
    if (options.title) control.title = options.title;
  } else {
    const attrs = { name, type: options.type || "text" };
    for (const key of ["min", "max", "step", "placeholder", "title", "maxlength", "pattern", "list"]) {
      if (options[key] !== undefined) attrs[key] = String(options[key]);
    }
    if (options.required !== undefined) attrs.required = "";
    control = make("input", undefined, attrs);
    if (value !== undefined && value !== null) control.value = String(value);
  }
  label.append(control);
  return label;
}

function submitForm(fields, onApply, actions = []) {
  const form = make("form", undefined, { autocomplete: "off" });
  form.append(...fields);
  const bar = make("div", "", { class: "form-actions" });
  const apply = make("button", "Apply", { type: "submit", class: "btn primary" });
  bar.append(apply);
  for (const [label, handler] of actions) {
    const btn = make("button", label, { type: "button", class: "btn danger" });
    btn.addEventListener("click", safe(handler));
    bar.append(btn);
  }
  form.append(bar);
  form.addEventListener("submit", safe((e) => {
    e.preventDefault();
    onApply(new FormData(form));
  }));
  for (const el of form.elements) el.disabled = mode === "running";
  return form;
}

/* Nine-class composition editor with a live total. Returns { el, note, inputs }. */
function mixEditor(mix) {
  const set = make("fieldset", undefined, { class: "mix-grid" });
  set.append(make("legend", "Composition (%) — total must be 100"));
  const inputs = [];
  const note = make("p", "", { class: "mix-note" });
  const refresh = () => {
    const total = inputs.reduce((sum, el) => sum + (Number(el.value) || 0), 0);
    const rounded = Math.round(total * 100) / 100;
    note.textContent = "Total: " + rounded + "%";
    note.classList.toggle("bad", Math.abs(total - 100) > 1e-6);
  };
  Mixed.fleet.forEach((t, k) => {
    const label = make("label", undefined, { title: t.name + " share of vehicles generated on this route" });
    const chip = make("span", "", { class: "chip" });
    chip.style.background = Mixed.colors[k];
    const input = make("input", undefined, { name: "mix-" + k, type: "number", min: "0", max: "100", step: "any", value: String(mix[k] ?? 0), "aria-label": t.name + " share (%)" });
    input.addEventListener("input", refresh);
    inputs.push(input);
    label.append(chip, make("span", t.name, { class: "mix-name" }), input);
    set.append(label);
  });
  set.append(note);
  refresh();
  return { el: set, note, inputs };
}

function signalCycle(p) {
  return p.greenA + p.greenB + 2 * p.amber + 2; // each amber is followed by a 1 s all-red
}

/* ============================ Selection descriptions ============================ */
function vehicleDetailText(v) {
  const name = (Mixed.fleet[v.kind] && Mixed.fleet[v.kind].name) || (v.type && v.type.name) || "Vehicle";
  let where = "exit road";
  if (v.next) where = "in junction → " + v.next.id;
  else if (v.route && v.route.path && v.route.path[v.index + 1]) where = "approaching " + v.route.path[v.index + 1].id;
  const off = (v.d >= 0 ? "+" : "") + v.d.toFixed(2);
  return "#" + v.id + " " + name + " · " + v.road.id + " (" + where + ") · " + (v.speed * 3.6).toFixed(1) + " km/h · s " + v.s.toFixed(1) + " m · offset " + off + " m · wait " + v.wait.toFixed(1) + " s · guards " + (v.fallbacks || 0);
}

function roadDetailText(r) {
  const aspect = simulation.signal(r);
  return r.length.toFixed(1) + " m · " + r.items.length + " on road · " + (aspect ? "signal " + aspect : "no signal") + " · priority " + r.priority + " · " + (r.median > 0 ? "two-way carriageway" : "one-way carriageway");
}

function describeSelection() {
  if (!selection) return "None";
  switch (selection.type) {
    case "road": return "Road · " + selection.id;
    case "node": return "Junction · " + selection.id;
    case "route": return selection.id == null ? "New route" : "Route · " + selection.id;
    case "fleet": return "Class · " + ((scenario.fleet[selection.id] && scenario.fleet[selection.id].name) || selection.id);
    case "obstacle": return "Obstacle " + (selection.id + 1);
    case "vehicle": return "Vehicle #" + selection.id;
    default: return "None";
  }
}

function junctionInfo() {
  const rows = [];
  for (const n of scenario.nodes) {
    const incoming = scenario.roads.filter((r) => r.to === n.id);
    const outgoing = scenario.roads.filter((r) => r.from === n.id);
    const signal = scenario.signals.some((p) => p.node === n.id);
    if (incoming.length + outgoing.length >= 3 || incoming.length >= 2 || signal) rows.push({ node: n, incoming, outgoing, signal });
  }
  return rows;
}

/* ============================ Network Explorer ============================ */
function syncExampleSelect() {
  const sel = byId("examples");
  if (!sel) return;
  const builtin = Mixed.names.indexOf(scenario.name);
  const custom = builtin < 0 ? scenario.name : null;
  const wanted = Mixed.names.map((name, i) => (i + 1) + ". " + name);
  const present = [...sel.options].filter((o) => o.value !== "").map((o) => o.textContent);
  if (wanted.length !== present.length || wanted.some((t, i) => t !== present[i])) {
    sel.replaceChildren(...Mixed.names.map((name, i) => make("option", (i + 1) + ". " + name, { value: String(i) })));
    if (custom) sel.append(make("option", "Custom · " + custom, { value: "" }));
  } else {
    const existing = sel.querySelector('option[value=""]');
    if (custom && !existing) sel.append(make("option", "Custom · " + custom, { value: "" }));
    if (existing) {
      if (custom) existing.textContent = "Custom · " + custom;
      else existing.remove();
    }
  }
  let desired;
  if (pendingExample !== null && (pendingExample !== "" || builtin < 0)) desired = pendingExample;
  else desired = builtin >= 0 ? String(builtin) : "";
  sel.value = desired;
  if (sel.selectedIndex < 0) sel.selectedIndex = 0;
}

function entryButton(type, id, children, title) {
  const button = make("button", undefined, { type: "button", class: "entry", title: title || "" });
  if (selection && selection.type === type && selection.id === id) button.setAttribute("aria-pressed", "true");
  button.append(...children);
  button.addEventListener("click", safe(() => select(type, id)));
  return button;
}

function renderExplorer() {
  const junctions = junctionInfo();
  const totalRate = scenario.routes.reduce((sum, r) => sum + (Number(r.rate) || 0), 0);

  // Road network
  const roadsHost = byId("roads");
  roadsHost.replaceChildren(...scenario.roads.map((sr) => {
    const r = simulation.roads.get(sr.id);
    if (!r) return null;
    const aspect = simulation.signal(r);
    const dot = make("span", "", { class: "e-dot" + (aspect === "green" ? " on" : aspect ? " warn" : "") });
    const title = "Road " + sr.id + " — " + r.length.toFixed(1) + " m, " + r.lanes + " lane(s), " + r.speed + " km/h" + (aspect ? ", signal " + aspect : "");
    return entryButton("road", sr.id, [dot, make("span", sr.id, { class: "e-name" }), make("span", Math.round(r.length) + " m · " + r.lanes + " ln", { class: "e-meta" })], title);
  }).filter(Boolean));
  byId("countRoads").textContent = String(scenario.roads.length);
  byId("roadsEmpty").hidden = scenario.roads.length > 0;

  // Junctions
  const junctionHost = byId("junctions");
  junctionHost.replaceChildren(...junctions.map((j) => {
    const dot = make("span", "", { class: "e-dot" + (j.signal ? " on" : "") });
    const meta = j.incoming.length + " in · " + j.outgoing.length + " out" + (j.signal ? " · signal" : "");
    return entryButton("node", j.node.id, [dot, make("span", j.node.id, { class: "e-name" }), make("span", meta, { class: "e-meta" })], "Junction " + j.node.id + " — " + j.incoming.length + " incoming, " + j.outgoing.length + " outgoing road(s) at (" + j.node.x + ", " + j.node.y + ")" + (j.signal ? ", fixed-time signal" : ""));
  }));
  byId("countJunctions").textContent = String(junctions.length);
  byId("junctionsEmpty").hidden = junctions.length > 0;

  // Routes (vehicle routes section)
  const routesHost = byId("routes");
  routesHost.replaceChildren(...scenario.routes.map((r) => {
    const button = make("button", undefined, { type: "button", class: "entry", title: "Route " + r.id + ": " + r.roads.join(" → ") + " — " + Math.round(r.rate) + " veh/h" + (r.until != null ? " until " + r.until + " s" : "") });
    if (selection && selection.type === "route" && selection.id === r.id) button.setAttribute("aria-pressed", "true");
    const text = make("span", undefined, { class: "route-text" });
    text.append(make("span", r.id, { class: "e-name" }), make("span", r.roads.join(" → "), { class: "e-path" }));
    button.append(make("span", "", { class: "e-dot" }), text, make("span", Math.round(r.rate) + " veh/h", { class: "e-meta" }));
    button.addEventListener("click", safe(() => select("route", r.id)));
    return button;
  }));
  byId("countRoutes").textContent = String(scenario.routes.length);
  byId("routesEmpty").hidden = scenario.routes.length > 0;

  // Traffic demand (vehicle inputs)
  const demandHost = byId("demandList");
  demandHost.replaceChildren(...scenario.routes.map((r) => entryButton("route", r.id, [
    make("span", "", { class: "e-dot" + (Number(r.rate) > 0 ? " on" : "") }),
    make("span", r.id, { class: "e-name" }),
    make("span", Math.round(Number(r.rate) || 0) + " veh/h", { class: "e-meta" })
  ], "Vehicle input " + r.id + ": " + Math.round(r.rate) + " veh/h on " + r.roads.join(" → "))));
  byId("countDemand").textContent = String(scenario.routes.length);
  byId("demandEmpty").hidden = scenario.routes.length > 0;

  // Vehicle composition (fleet classes)
  const fleetHost = byId("fleet");
  const shares = Mixed.fleet.map((t, k) => {
    if (totalRate > 0) return scenario.routes.reduce((sum, r) => sum + (Number(r.rate) || 0) * ((r.mix && r.mix[k]) || 0), 0) / totalRate;
    if (scenario.routes.length) return scenario.routes.reduce((sum, r) => sum + ((r.mix && r.mix[k]) || 0), 0) / scenario.routes.length;
    return Mixed.mix[k];
  });
  fleetHost.replaceChildren(...scenario.fleet.map((t, k) => {
    const button = make("button", undefined, { type: "button", class: "entry", title: t.name + " — " + t.length + " × " + t.width + " m, desired " + t.desired + " km/h. Select to edit dimensions and behaviour." });
    if (selection && selection.type === "fleet" && selection.id === k) button.setAttribute("aria-pressed", "true");
    const chip = make("span", "", { class: "chip" });
    chip.style.background = Mixed.colors[k];
    const s = shares[k];
    const shareText = (Math.abs(s - Math.round(s)) < 0.05 ? Math.round(s) : s.toFixed(1)) + "%";
    button.append(chip, make("span", t.name, { class: "e-name" }), make("span", t.length + " × " + t.width + " m", { class: "e-dim" }), make("span", shareText, { class: "e-share", title: "Demand-weighted share of generated vehicles" }));
    button.addEventListener("click", safe(() => select("fleet", k)));
    return button;
  }));
  byId("countFleet").textContent = String(scenario.fleet.length);

  // Traffic signals
  const signalsHost = byId("signals");
  signalsHost.replaceChildren(...scenario.signals.map((p) => {
    const others = scenario.roads.filter((r) => r.to === p.node && !p.first.includes(r.id)).map((r) => r.id);
    const title = "Signal at junction " + p.node + " — Phase A: " + p.first.join(", ") + " (green " + p.greenA + " s); Phase B: " + others.join(", ") + " (green " + p.greenB + " s); amber " + p.amber + " s; offset " + p.offset + " s";
    return entryButton("node", p.node, [make("span", "", { class: "e-dot on" }), make("span", "Signal · " + p.node, { class: "e-name" }), make("span", "cycle " + signalCycle(p) + " s", { class: "e-meta" })], title);
  }));
  byId("countSignals").textContent = String(scenario.signals.length);
  byId("signalsEmpty").hidden = scenario.signals.length > 0;

  // Roadside obstacles
  const obstacleHost = byId("obstacles");
  obstacleHost.replaceChildren(...scenario.obstacles.map((o, i) => entryButton("obstacle", i, [
    make("span", "", { class: "e-dot warn" }),
    make("span", "Obstacle " + (i + 1), { class: "e-name" }),
    make("span", o.road + " · s " + o.s, { class: "e-meta" })
  ], "Obstacle " + (i + 1) + " on " + o.road + " at s = " + o.s + " m, lateral offset " + o.d + " m, " + o.length + " × " + o.width + " m")));
  byId("countObstacles").textContent = String(scenario.obstacles.length);
  byId("obstaclesEmpty").hidden = scenario.obstacles.length > 0;
  byId("countLayers").textContent = "7";

  populateObjects(junctions);
}

function populateObjects(junctions = junctionInfo()) {
  const sel = byId("objects");
  if (!sel) return;
  const value = (type, id) => JSON.stringify([type, id]);
  const options = [make("option", "— Select an object —", { value: "" })];
  const addGroup = (label, items) => {
    if (!items.length) return;
    const group = make("optgroup", undefined, { label });
    for (const [val, text] of items) group.append(make("option", text, { value: val }));
    options.push(group);
  };
  addGroup("Roads", scenario.roads.map((r) => [value("road", r.id), r.id]));
  addGroup("Junctions", junctions.map((j) => [value("node", j.node.id), j.node.id + (j.signal ? " (signal)" : "")]));
  addGroup("Routes", scenario.routes.map((r) => [value("route", r.id), r.id]));
  addGroup("Fleet classes", Mixed.fleet.map((t, k) => [value("fleet", k), (k + 1) + ". " + t.name]));
  addGroup("Obstacles", scenario.obstacles.map((o, i) => [value("obstacle", i), "Obstacle " + (i + 1) + " · " + o.road]));
  const vehicles = [...simulation.vehicles.values()].sort((a, b) => a.id - b.id);
  addGroup("Vehicles on network", vehicles.map((v) => [value("vehicle", v.id), "#" + v.id + " " + ((Mixed.fleet[v.kind] && Mixed.fleet[v.kind].name) || "Vehicle")]));
  sel.replaceChildren(...options);
  sel.value = selection ? value(selection.type, selection.id === undefined ? null : selection.id) : "";
  if (sel.selectedIndex < 0) sel.value = "";
}

/* ============================ Run controls ============================ */
const RUN_LABELS = { running: "Pause", paused: "Resume", finished: "Run again", stopped: "Run again" };
const RUN_TITLES = {
  running: "Pause the simulation (Space)",
  paused: "Resume the simulation (Space)",
  finished: "Run again from 0 s using the current scenario (Space)",
  stopped: "Run again from 0 s using the current scenario (Space)",
  idle: "Run the simulation (Space)"
};
const RUN_ICONS = {
  pause: '<path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/>',
  play: '<path d="M4 2.5l9 5.5-9 5.5z" fill="currentColor"/>'
};
const STATE_LABELS = { idle: "Idle", running: "Running", paused: "Paused", finished: "Completed", stopped: "Stopped" };

function updateRunControls() {
  const run = byId("run");
  if (run) {
    const label = RUN_LABELS[mode] || "Run";
    const span = run.querySelector("span");
    if (span) span.textContent = label;
    const icon = run.querySelector("svg");
    if (icon) icon.innerHTML = mode === "running" ? RUN_ICONS.pause : RUN_ICONS.play;
    run.classList.toggle("paused", mode === "paused");
    run.title = RUN_TITLES[mode] || RUN_TITLES.idle;
  }
  const stop = byId("stop");
  if (stop) stop.disabled = !(mode === "running" || mode === "paused");
  const step = byId("step");
  if (step) step.disabled = mode === "running";
  const stateText = STATE_LABELS[mode] || "Idle";
  for (const id of ["runState", "liveState", "sbState"]) {
    const el = byId(id);
    if (el) el.textContent = stateText;
  }
  const chip = byId("runState");
  if (chip) chip.dataset.state = mode;
}

function syncModeRadios() {
  const lane = byId("mode-lane");
  const mixed = byId("mode-mixed");
  const locked = mode === "running";
  if (lane) { lane.checked = scenario.mode === "lane"; lane.disabled = locked; }
  if (mixed) { mixed.checked = scenario.mode !== "lane"; mixed.disabled = locked; }
}

function syncLayerUi() {
  const speed = byId("speedColor");
  const legend = byId("speedLegend");
  if (legend && speed) legend.hidden = !speed.checked;
}

/* ============================ Properties Inspector ============================ */
function propTitle(text, tagText, subText) {
  const head = make("div", "", { class: "prop-title" });
  head.append(make("span", text));
  if (tagText) head.append(make("span", tagText, { class: "tag" }));
  if (subText) head.append(make("span", subText, { class: "sub" }));
  return head;
}

function renderProperties() {
  const panel = byId("properties");
  const badge = byId("objectBadge");
  panel.replaceChildren();
  const sel = selection;
  let valid = !!sel;
  let roadRaw, roadSim, nodeRaw, routeRaw;
  if (valid) {
    switch (sel.type) {
      case "road": roadRaw = scenario.roads.find((x) => x.id === sel.id); roadSim = simulation.roads.get(sel.id); valid = !!(roadRaw && roadSim); break;
      case "node": nodeRaw = scenario.nodes.find((x) => x.id === sel.id); valid = !!nodeRaw; break;
      case "route": routeRaw = sel.id == null ? null : scenario.routes.find((x) => x.id === sel.id); if (sel.id != null) valid = !!routeRaw; break;
      case "fleet": valid = scenario.fleet[sel.id] != null; break;
      case "obstacle": valid = scenario.obstacles[sel.id] != null; break;
      case "vehicle": valid = simulation.vehicles.has(sel.id); break;
      default: valid = false;
    }
  }
  if (!valid && selection) selection = undefined;
  const current = valid ? selection : undefined;
  if (!current) {
    if (badge) { badge.textContent = "None"; badge.classList.remove("accent"); }
    const empty = make("div", "", { class: "prop-empty" });
    empty.append(make("b", "Nothing selected. "), document.createTextNode("Click a road, junction, vehicle, obstacle or fleet class on the canvas or in the Network Explorer. Editable properties appear here; scenario-wide settings are in Scenario settings above."));
    panel.append(empty);
    return;
  }
  const setBadge = (text, accent = true) => {
    if (!badge) return;
    badge.textContent = text;
    badge.classList.toggle("accent", accent);
  };
  const id = current.id;

  if (current.type === "vehicle") {
    const v = simulation.vehicles.get(id);
    const name = (Mixed.fleet[v.kind] && Mixed.fleet[v.kind].name) || (v.type && v.type.name) || "Vehicle";
    setBadge("Vehicle");
    panel.append(propTitle("Vehicle #" + v.id, name, "live"));
    const detail = make("div", "", { class: "detail-line", id: "vehicleDetail" });
    detail.textContent = vehicleDetailText(v);
    panel.append(detail);
    const routeText = v.route ? v.route.id + " (" + v.route.roads.join(" → ") + ")" : "—";
    panel.append(make("p", "Route: " + routeText + ". Length " + v.type.length + " m, width " + v.type.width + " m. Live values refresh as the simulation advances; pause the run to inspect a vehicle without it moving.", { class: "note" }));
    return;
  }

  if (current.type === "fleet") {
    const t = scenario.fleet[id];
    setBadge("Vehicle class");
    panel.append(propTitle(t.name, "Class " + (id + 1), "physical dimensions & behaviour"));
    fleetForm();
    return;
  }

  if (current.type === "obstacle") {
    const o = scenario.obstacles[id];
    setBadge("Obstacle");
    panel.append(propTitle("Obstacle " + (id + 1), o.road, "roadside obstacle"));
    obstacleForm();
    return;
  }

  if (current.type === "road") {
    setBadge("Road");
    panel.append(propTitle(roadRaw.id, "Road", roadRaw.lanes + (roadRaw.lanes === 1 ? " lane" : " lanes") + " · " + roadRaw.speed + " km/h"));
    const from = node(roadRaw.from), to = node(roadRaw.to);
    const chord = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    const bendLimit = Math.max(0, Math.floor(chord * 0.22 * 10) / 10);
    const form = submitForm([
      field("Width at start (m)", "width", roadRaw.width, { type: "number", min: 2, max: 20, step: "any", required: "", title: "Carriageway width at the start node, 2–20 m" }),
      field("Width at end (m)", "endWidth", roadRaw.endWidth, { type: "number", min: 2, max: 20, step: "any", required: "", title: "Carriageway width at the end node, 2–20 m. May differ from the start width to model a taper." }),
      field("Speed limit (km/h)", "speed", roadRaw.speed, { type: "number", min: 5, max: 130, step: "any", required: "" }),
      field("Lanes", "lanes", roadRaw.lanes, { type: "number", min: 1, max: 4, step: "1", required: "", title: "Number of lanes (1–4). Lane markings are visual in non-lane-based mode; lane-based mode keeps vehicles at lane centres." }),
      field("Median between carriageways (m)", "median", roadRaw.median, { type: "number", min: 0, max: 6, step: "any", required: "", title: "Median strip drawn alongside the road when opposing carriageways are modelled as separate directed roads." }),
      field("Priority (0–10)", "priority", roadRaw.priority, { type: "number", min: 0, max: 10, step: "any", required: "", title: "Junction priority for unsignalised movements" }),
      field("Bend (m)", "bend", roadRaw.bend, { type: "number", min: -bendLimit, max: bendLimit, step: "any", required: "", title: "Mid-block lateral curve. Maximum ±22% of the straight-line distance (" + bendLimit + " m)." }),
      field("Lane markings", "marks", String(roadRaw.marks), { choices: [["true", "Dashed lane markings + arrows"], ["false", "No lane markings"]], title: "Dashed lane dividers are a display layer only; they do not restrict movement in non-lane-based mode." }, "select")
    ], (data) => {
      const values = {
        width: Number(data.get("width")), endWidth: Number(data.get("endWidth")), speed: Number(data.get("speed")),
        lanes: Math.round(Number(data.get("lanes"))), median: Number(data.get("median")), priority: Number(data.get("priority")),
        bend: Number(data.get("bend")), marks: data.get("marks") === "true"
      };
      change((draft) => {
        const target = draft.roads.find((x) => x.id === roadRaw.id);
        Object.assign(target, values);
      }, "Road " + roadRaw.id + " updated. Run reset.");
    }, [["Delete road", async () => { await deleteSelected(); }]]);
    panel.append(form);
    panel.append(make("p", "Geometry is validated by the engine: widths 2–20 m, bend up to 22% of the " + chord.toFixed(1) + " m straight-line distance, and no duplicate directed road between the same two nodes. Lane markings never restrict movement in non-lane-based mode.", { class: "note" }));
    const detail = make("div", "", { class: "detail-line", id: "roadDetail" });
    detail.textContent = roadDetailText(roadSim);
    panel.append(detail);
    return;
  }

  if (current.type === "route") {
    setBadge("Route");
    const isNew = !routeRaw;
    panel.append(propTitle(isNew ? "New route / vehicle input" : routeRaw.id, isNew ? "template" : "Route", isNew ? "not saved yet" : Math.round(routeRaw.rate) + " veh/h"));
    const editor = mixEditor(routeRaw ? routeRaw.mix.slice() : Mixed.mix.slice());
    const form = submitForm([
      field("Route name", "id", routeRaw ? routeRaw.id : nextName("Route", scenario.routes), { type: "text", maxlength: "80", required: "", placeholder: "e.g. Eastbound flow" }),
      field("Roads in order (comma-separated ids)", "roads", routeRaw ? routeRaw.roads.join(", ") : (scenario.roads[0] ? scenario.roads[0].id : ""), { rows: 2, placeholder: "e.g. Eastbound, Eastbound link", required: "", title: "Enter the road ids in travel order, separated by commas. Each road must start where the previous one ends." }, "textarea"),
      field("Demand rate (veh/h)", "rate", routeRaw ? routeRaw.rate : 420, { type: "number", min: 0, max: 6000, step: "any", required: "", title: "Vehicles generated per hour, 0–6000" }),
      field("Stop generating after (s, optional)", "until", routeRaw && routeRaw.until != null ? routeRaw.until : "", { type: "number", min: 0, max: 7200, step: "any", placeholder: "Full duration", title: "Optional cutoff: stop releasing new vehicles after this simulated second" }),
      editor.el
    ], (data) => {
      const routeId = String(data.get("id") || "").trim();
      if (!routeId) throw new Error("Enter a route name (1–80 characters).");
      const roads = String(data.get("roads") || "").split(",").map((s) => s.trim()).filter(Boolean);
      if (!roads.length) throw new Error("Enter at least one road id, in travel order, separated by commas.");
      const mix = editor.inputs.map((el) => Number(el.value));
      if (mix.some((x) => !Number.isFinite(x) || x < 0 || x > 100)) throw new Error("Each composition share must be between 0 and 100%.");
      const total = mix.reduce((a, b) => a + b, 0);
      if (Math.abs(total - 100) > 1e-6) {
        editor.note.classList.add("bad");
        throw new Error("Composition must total 100% (currently " + (Math.round(total * 100) / 100) + "%). Adjust the class shares and apply again.");
      }
      const rate = Number(data.get("rate"));
      const untilRaw = String(data.get("until") == null ? "" : data.get("until")).trim();
      const until = untilRaw === "" ? null : Number(untilRaw);
      change((draft) => {
        if (isNew) {
          draft.routes.push({ id: routeId, roads, rate, truck: 0, mix, until });
        } else {
          const index = draft.routes.findIndex((r) => r.id === id);
          draft.routes[index] = { ...draft.routes[index], id: routeId, roads, rate, mix, until };
        }
      }, (isNew ? "Route " + routeId + " added." : "Route " + routeId + " updated.") + " Run reset.");
      select("route", routeId);
    }, isNew ? [] : [["Delete route", async () => { await deleteSelected(); }]]);
    panel.append(form);
    panel.append(make("p", "A route is also a vehicle input: entry sequence, demand rate (veh/h, released during each 0.1 s tick), optional cutoff and nine-class composition. Composition shares are percentages of vehicles generated on this route and must total 100%.", { class: "note" }));
    return;
  }

  if (current.type === "node") {
    const incoming = scenario.roads.filter((r) => r.to === id);
    const outgoing = scenario.roads.filter((r) => r.from === id);
    const sig = scenario.signals.find((p) => p.node === id);
    setBadge(sig ? "Junction · signal" : "Junction");
    panel.append(propTitle("Junction " + id, "Node", "(" + nodeRaw.x + ", " + nodeRaw.y + ")"));
    const posForm = submitForm([
      field("X coordinate (m)", "x", nodeRaw.x, { type: "number", min: -100000, max: 100000, step: "any", required: "" }),
      field("Y coordinate (m)", "y", nodeRaw.y, { type: "number", min: -100000, max: 100000, step: "any", required: "" })
    ], (data) => {
      const x = Number(data.get("x")), y = Number(data.get("y"));
      if (String(data.get("x")).trim() === "" || !Number.isFinite(x) || String(data.get("y")).trim() === "" || !Number.isFinite(y)) throw new Error("Enter numeric X and Y coordinates.");
      change((draft) => {
        const target = draft.nodes.find((n) => n.id === id);
        target.x = x; target.y = y;
      }, "Junction " + id + " moved. Run reset.");
    }, [["Delete junction", async () => { await deleteSelected(); }]]);
    panel.append(posForm);
    panel.append(make("p", "Incoming: " + (incoming.map((r) => r.id).join(", ") || "none") + ". Outgoing: " + (outgoing.map((r) => r.id).join(", ") || "none") + ".", { class: "note" }));

    const head = make("div", "", { class: "section-head" });
    head.append(make("span", "Traffic signal"), make("span", sig ? "fixed-time · cycle " + signalCycle(sig) + " s" : "unsignalised", { class: "section-note" }));
    panel.append(head);
    if (incoming.length < 2) {
      panel.append(make("p", "A fixed-time signal needs at least two incoming roads. This junction has " + incoming.length + ". Attach another incoming road to configure a signal.", { class: "note" }));
      return;
    }
    if (!sig) {
      const add = make("button", "Add signal", { type: "button", class: "btn", title: "Add a two-group fixed-time signal to this junction" });
      add.disabled = mode === "running";
      add.addEventListener("click", safe(() => {
        const first = incoming.slice(0, Math.max(1, Math.floor(incoming.length / 2))).map((r) => r.id);
        change((draft) => {
          if (draft.signals.some((p) => p.node === id)) throw new Error("This junction already has a signal.");
          draft.signals.push({ node: id, first, greenA: 24, greenB: 18, amber: 3, offset: 0 });
        }, "Signal added to junction " + id + ". Run reset.");
        select("node", id);
      }));
      const bar = make("div", "", { class: "form-actions" });
      bar.append(add);
      panel.append(bar);
      panel.append(make("p", "Phase A would receive " + incoming.slice(0, Math.max(1, Math.floor(incoming.length / 2))).map((r) => r.id).join(", ") + " (green 24 s) and the remaining incoming roads phase B (green 18 s), with 3 s amber and 1 s all-red after each phase. Edit the groups and timings after adding the signal.", { class: "note" }));
      return;
    }
    const others = incoming.filter((r) => !sig.first.includes(r.id)).map((r) => r.id);
    panel.append(make("p", "Phase A: " + sig.first.join(", ") + " — green " + sig.greenA + " s. Phase B: " + others.join(", ") + " — green " + sig.greenB + " s. Each phase is followed by " + sig.amber + " s amber and a 1 s all-red. Offset " + sig.offset + " s shifts the whole cycle.", { class: "note" }));
    const firstField = field("Phase A green roads (Ctrl/Cmd-click for several)", "first", sig.first, {
      choices: incoming.map((r) => [r.id, r.id]), multiple: true, size: Math.min(6, incoming.length),
      title: "Incoming roads that receive green during phase A. Every other incoming road receives phase B. At least one road must remain in each group."
    }, "select");
    const sigForm = submitForm([
      firstField,
      field("Phase A green (s)", "greenA", sig.greenA, { type: "number", min: 1, max: 600, step: "any", required: "" }),
      field("Phase B green (s)", "greenB", sig.greenB, { type: "number", min: 1, max: 600, step: "any", required: "" }),
      field("Amber (s)", "amber", sig.amber, { type: "number", min: 1, max: 15, step: "any", required: "" }),
      field("Offset (s)", "offset", sig.offset, { type: "number", min: 0, max: 3600, step: "any", required: "" })
    ], (data) => {
      const first = data.getAll("first").map(String);
      if (!first.length) throw new Error("Select at least one incoming road for phase A.");
      if (first.length >= incoming.length) throw new Error("Leave at least one incoming road for phase B; phase A cannot contain every incoming road.");
      const greenA = Number(data.get("greenA")), greenB = Number(data.get("greenB")), amber = Number(data.get("amber")), offset = Number(data.get("offset"));
      change((draft) => {
        const p = draft.signals.find((x) => x.node === id);
        Object.assign(p, { first, greenA, greenB, amber, offset });
      }, "Signal timing for junction " + id + " updated. Run reset.");
    }, [["Remove signal", async () => {
      const ok = await askConfirm({
        title: "Remove signal",
        message: "Remove the fixed-time signal from junction " + id + "? The junction reverts to priority / gap-acceptance rules and the run resets.",
        confirmLabel: "Remove signal"
      });
      if (!ok) return;
      change((draft) => { draft.signals = draft.signals.filter((p) => p.node !== id); }, "Signal removed from junction " + id + ". Run reset.");
      select("node", id);
    }]]);
    panel.append(sigForm);
  }
}

/* ============================ Full interface refresh ============================ */
function renderInterface() {
  const running = mode === "running";
  const project = byId("projectName");
  if (project) {
    project.textContent = scenario.name + (edited ? " *" : "");
    project.title = "Current project: " + scenario.name + (edited ? " (edited, not saved)" : "");
  }
  document.title = scenario.name + " — Mixed Traffic Workbench";
  syncExampleSelect();

  const form = byId("scenario");
  if (form) {
    for (const el of form.elements) el.disabled = running;
    const active = document.activeElement;
    if (form.elements.name && active !== form.elements.name) form.elements.name.value = scenario.name;
    if (form.elements.seed && active !== form.elements.seed) form.elements.seed.value = scenario.seed;
    if (form.elements.duration && active !== form.elements.duration) form.elements.duration.value = scenario.duration;
  }
  const mini = byId("scenarioModeMini");
  if (mini) mini.textContent = scenario.mode === "lane" ? "Lane-based" : "Non-lane (mixed)";
  syncModeRadios();
  const badge = byId("modeBadge");
  if (badge) {
    badge.dataset.mode = scenario.mode === "lane" ? "lane" : "mixed";
    const text = byId("modeBadgeText");
    if (text) text.textContent = scenario.mode === "lane" ? "Lane-based · lane centres only" : "Non-lane-based · Indian mixed traffic";
  }
  const sbMode = byId("sbMode");
  if (sbMode) sbMode.textContent = scenario.mode === "lane" ? "Lane-based" : "Non-lane (mixed)";

  // Toolbar enabled / pressed states.
  const roadTool = document.querySelector('#tools .tb-btn[data-tool="road"]');
  if (roadTool) roadTool.disabled = running;
  for (const id of ["addJunction", "signalsBtn", "route", "addRouteSide"]) {
    const el = byId(id);
    if (el) el.disabled = running;
  }
  const obstacleBtn = byId("obstacle");
  if (obstacleBtn) {
    const allowed = !running && selection && selection.type === "road";
    obstacleBtn.disabled = !allowed;
    obstacleBtn.title = running ? "Pause or stop the run before editing"
      : allowed ? "Add an obstacle at mid-road on the selected road (" + selection.id + ")"
      : "Select a road first, then add an obstacle";
  }
  for (const button of document.querySelectorAll("#tools .tb-btn[data-tool]")) {
    button.setAttribute("aria-pressed", button.dataset.tool === tool ? "true" : "false");
  }

  const total = byId("totalDuration");
  if (total) total.textContent = String(scenario.duration);
  const progress = byId("progress");
  if (progress) progress.max = scenario.duration;
  const selected = byId("sbSelected");
  if (selected) { selected.textContent = describeSelection(); selected.title = describeSelection(); }

  syncLayerUi();
  renderExplorer();
  updateRunControls();
  renderProperties();
  updateMetrics();
  analysis();
  syncMenus();
  if (activeView === "analytics") drawChart();
  if (activeView === "network" && width > 1 && height > 1) paint();
}

/* ============================ Metrics ============================ */
// [label, unit suffix, decimal places]. Only values the engine actually reports are shown.
const METRIC_LABELS = {
  demand: ["Demand generated", "", 0],
  demandRate: ["Demand rate", " veh/h", 1],
  admitted: ["Entered network", "", 0],
  pending: ["Waiting to enter", "", 0],
  active: ["On network", "", 0],
  completed: ["Completed trips", "", 0],
  throughput: ["Exit rate since start", " veh/h", 1],
  volume: ["Entry volume", " veh/h", 1],
  density: ["Density", " veh/km", 1],
  occupancy: ["Area occupancy", " %", 1],
  speed: ["Mean active speed", " km/h", 1],
  timeMeanSpeed: ["Time-mean speed", " km/h", 1],
  travel: ["Mean completed travel time", " s", 1],
  waiting: ["Mean stopped time", " s", 1],
  delay: ["Mean free-flow delay", " s", 1],
  space: ["Mean spacing", " m", 1],
  temporal: ["Mean temporal headway", " s", 2],
  queue: ["Stopped vehicles", "", 0],
  maxQueue: ["Peak stopped vehicles", "", 0],
  queueM: ["Longest stopped queue", " m", 1],
  queueMean: ["Mean queue per occupied road", " m", 1],
  clearance: ["Last queue clearance", " s", 1],
  congestion: ["Congested signal time", " s", 1],
  lateralMean: ["Mean lateral offset", " m", 2],
  lateralSd: ["Lateral spread (SD)", " m", 2],
  ttc: ["Minimum TTC", " s", 2],
  crossings: ["Junction crossings", "", 0],
  guards: ["Collision-guard fallbacks", "", 0]
};

const METRIC_GROUPS = {
  flow: ["demand", "demandRate", "admitted", "pending", "active", "completed", "throughput", "volume", "density", "occupancy"],
  performance: ["speed", "timeMeanSpeed", "travel", "waiting", "delay", "space", "temporal", "queue", "maxQueue", "queueM", "queueMean", "clearance", "congestion"],
  hetero: ["lateralMean", "lateralSd"],
  safety: ["ttc", "crossings", "guards"]
};

function buildMetricRows() {
  const host = byId("metrics");
  if (!host) return;
  for (const [group, keys] of Object.entries(METRIC_GROUPS)) {
    const list = host.querySelector('.metric-list[data-group="' + group + '"]');
    if (!list) continue;
    list.replaceChildren(...keys.flatMap((key) => {
      const [label, unit] = METRIC_LABELS[key];
      const dt = make("dt", label, { title: label + (unit ? " (" + unit.trim() + ")" : "") });
      const dd = make("dd", "—", { id: "metric-" + key, title: label });
      return [dt, dd];
    }));
  }
}

function fmtMetric(key, m) {
  const spec = METRIC_LABELS[key];
  const value = m[key];
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return (spec[2] ? value.toFixed(spec[2]) : String(Math.round(value))) + spec[1];
}

function currentMetrics() {
  if (cachedMetrics.sim !== simulation || cachedMetrics.tick !== simulation.tick) {
    cachedMetrics = { sim: simulation, tick: simulation.tick, value: simulation.metrics() };
  }
  return cachedMetrics.value;
}

/* Live UI safety audit, sampled on each refresh. Mirrors the checks in mixed.test.js:
   exact footprint overlaps within the 16 m grid neighbourhood and road-boundary limits. */
function safetyAudit() {
  if (lastAudit.sim === simulation && lastAudit.tick === simulation.tick) return lastAudit;
  let collisions = 0, boundary = 0;
  for (const v of simulation.vehicles.values()) {
    const r = v.road, t = v.type, line = r.length - r.trim;
    const committed = !!(v.next && v.s + t.length / 2 > line + 1e-7);
    if (!committed && Math.abs(v.d) > Mixed.limits(r, v.s, t) + 1e-3) boundary++;
    for (const o of simulation.grid.near(v, 13)) {
      if (o === v) continue;
      if (o.kind !== "Obstacle" && o.id <= v.id) continue;
      if (Mixed.overlap(v.body, o.body)) collisions++;
    }
  }
  lastAudit = { sim: simulation, tick: simulation.tick, collisions, boundary };
  return lastAudit;
}

function updateMetrics() {
  const m = currentMetrics();
  const changed = domMetrics.sim !== simulation || domMetrics.tick !== simulation.tick || domMetrics.mode !== mode;
  if (changed) {
    domMetrics = { sim: simulation, tick: simulation.tick, mode };
    const time = simulation.time;
    const set = (id, text) => { const el = byId(id); if (el) el.textContent = text; };
    const clock = byId("clock");
    if (clock) clock.value = time.toFixed(1) + " s";
    const prog = byId("progress");
    if (prog) { prog.max = scenario.duration; prog.value = Math.min(scenario.duration, Math.max(0, time)); }
    const pct = byId("progressPct");
    if (pct) pct.textContent = Math.round(Math.max(0, Math.min(1, time / scenario.duration)) * 100) + "%";
    for (const key of Object.keys(METRIC_LABELS)) set("metric-" + key, fmtMetric(key, m));

    // Always-visible live metrics: inspector summary, Analytics snapshot.
    set("liveActive", m.active);
    set("liveCompleted", m.completed);
    set("liveSpeed", m.speed == null ? "—" : m.speed.toFixed(1) + " km/h");
    set("liveQueue", m.queueM == null ? "—" : m.queueM.toFixed(1) + " m");
    set("liveDelay", m.delay == null ? "—" : m.delay.toFixed(1) + " s");
    set("liveThroughput", m.throughput == null ? "—" : Math.round(m.throughput) + " veh/h");
    set("kpiActive", m.active);
    set("kpiCompleted", m.completed);
    set("kpiSpeed", m.speed == null ? "—" : m.speed.toFixed(1) + " km/h");
    set("kpiQueue", (m.queueM == null ? 0 : m.queueM).toFixed(1) + " m");
    set("kpiDelay", m.delay == null ? "—" : m.delay.toFixed(1) + " s");
    set("kpiThroughput", m.throughput == null ? "—" : m.throughput.toFixed(1) + " veh/h");

    // Status bar: state-supported values only.
    set("sbActive", m.active);
    set("sbCompleted", m.completed);
    const audit = safetyAudit();
    const col = byId("sbCollisions");
    if (col) { col.textContent = String(audit.collisions); col.classList.toggle("alert", audit.collisions > 0); }
    const bnd = byId("sbBoundary");
    if (bnd) { bnd.textContent = String(audit.boundary); bnd.classList.toggle("alert", audit.boundary > 0); }
    const stateText = STATE_LABELS[mode] || "Idle";
    set("sbState", stateText);
    set("liveState", stateText);
    const chip = byId("runState");
    if (chip) { chip.textContent = stateText; chip.dataset.state = mode; }
    set("analyticsState",
      mode === "running" ? "Running · " + time.toFixed(1) + " s of " + scenario.duration + " s simulated. Detailed metrics refresh as the run advances."
      : mode === "paused" ? "Paused at " + time.toFixed(1) + " s. Values reflect the current tick."
      : mode === "finished" ? "Run complete at " + time.toFixed(1) + " s · " + m.completed + " completed trips."
      : mode === "stopped" ? "Stopped at " + time.toFixed(1) + " s. Results kept for export; press Run to restart."
      : "Idle at 0.0 s. Press Run in the control bar below.");
    const ctx = byId("docContext");
    if (ctx) ctx.textContent = scenario.name + " · " + m.active + " active · " + m.completed + " completed · " + stateText;
  }
  // Detail lines exist only while a road or vehicle inspector is open; refresh them every call.
  const vd = byId("vehicleDetail");
  if (vd) {
    const v = selection && selection.type === "vehicle" ? simulation.vehicles.get(selection.id) : undefined;
    vd.textContent = v ? vehicleDetailText(v) : "Exited the network (or removed on reset).";
  }
  const rd = byId("roadDetail");
  if (rd) {
    const r = selection && selection.type === "road" ? simulation.roads.get(selection.id) : undefined;
    if (r) rd.textContent = roadDetailText(r);
  }
}

/* ============================ Run chart ============================ */
function drawChart() {
  const c = byId("chart");
  if (!c) return;
  const g = c.getContext("2d");
  const cssW = c.clientWidth || 640;
  const cssH = c.clientHeight || 190;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const bw = Math.max(1, Math.round(cssW * dpr));
  const bh = Math.max(1, Math.round(cssH * dpr));
  if (c.width !== bw) c.width = bw;
  if (c.height !== bh) c.height = bh;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, cssW, cssH);

  const m = currentMetrics();
  const duration = Math.max(1, scenario.duration);
  const now = Math.min(duration, simulation.time);
  const series = simulation.history.map((p) => [p.time, p.active, p.queue]);
  if (!series.length || series[series.length - 1][0] < now - 1e-9) series.push([now, m.active, m.queue]);

  const padL = 38, padR = 12, padT = 22, padB = 22;
  const w = Math.max(10, cssW - padL - padR), h = Math.max(10, cssH - padT - padB);
  let peak = 4;
  for (const p of series) peak = Math.max(peak, p[1], p[2]);
  const step = peak <= 8 ? 2 : peak <= 20 ? 5 : peak <= 50 ? 10 : peak <= 100 ? 20 : Math.ceil(peak / 5 / 10) * 10;
  const top = Math.ceil(peak / step) * step;
  const X = (t) => padL + (t / duration) * w;
  const Y = (v) => padT + h - (v / top) * h;
  const font = "10px 'Segoe UI', Arial, sans-serif";

  // Horizontal grid and y labels.
  g.font = font;
  g.lineWidth = 1;
  g.textAlign = "right";
  g.textBaseline = "middle";
  const steps = Math.round(top / step);
  for (let i = 0; i <= steps; i++) {
    const v = step * i;
    const y = Math.round(Y(v)) + 0.5;
    g.strokeStyle = "#e1e7ec";
    g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + w, y); g.stroke();
    g.fillStyle = "#61758a";
    g.fillText(String(v), padL - 5, y);
  }
  // Vertical grid and x labels.
  g.textAlign = "center";
  g.textBaseline = "top";
  for (let i = 0; i <= 5; i++) {
    const t = duration * i / 5;
    const x = Math.round(X(t)) + 0.5;
    g.strokeStyle = "#e1e7ec";
    g.beginPath(); g.moveTo(x, padT); g.lineTo(x, padT + h); g.stroke();
    g.fillStyle = "#61758a";
    const label = (i === 5 ? t : Math.round(t)) + " s";
    g.fillText(label, Math.min(padL + w - 14, Math.max(padL + 12, x)), padT + h + 5);
  }
  // Axes.
  g.strokeStyle = "#9fb0bd";
  g.beginPath();
  g.moveTo(padL + 0.5, padT);
  g.lineTo(padL + 0.5, padT + h + 0.5);
  g.lineTo(padL + w, padT + h + 0.5);
  g.stroke();
  // Series.
  const plot = (index, color) => {
    g.strokeStyle = color;
    g.lineWidth = 1.8;
    g.lineJoin = "round";
    g.beginPath();
    series.forEach((p, i) => {
      const x = X(p[0]), y = Y(p[index]);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    });
    g.stroke();
    g.fillStyle = color;
    for (const p of [series[0], series[series.length - 1]]) {
      g.beginPath();
      g.arc(X(p[0]), Y(p[index]), 2.4, 0, Math.PI * 2);
      g.fill();
    }
  };
  plot(1, "#0d726d");
  plot(2, "#c07a1e");
  // Legend (top right).
  g.font = font;
  g.textBaseline = "middle";
  g.textAlign = "left";
  const legendY = 10;
  let lx = padL + 4;
  for (const [label, color] of [["Active vehicles", "#0d726d"], ["Stopped queue", "#c07a1e"]]) {
    g.strokeStyle = color; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(lx, legendY); g.lineTo(lx + 14, legendY); g.stroke();
    g.fillStyle = "#3c5062";
    g.fillText(label, lx + 18, legendY + 0.5);
    lx += 18 + g.measureText(label).width + 16;
  }
  c.setAttribute("aria-label", "Chart at " + now.toFixed(1) + " s: " + m.active + " active vehicles, " + m.queue + " stopped, " + m.completed + " completed trips.");
}

/* ============================ Scenario actions ============================ */
/* Replaces the current scenario immediately when nothing is at risk; otherwise asks first. */
function guardedReplace(label, action, onCancel) {
  const ok = confirmReplace(label);
  if (ok === true) { action(); return; }
  ok.then((yes) => {
    if (!yes) { if (onCancel) onCancel(); return; }
    try { action(); } catch (error) { status((error && error.message) || String(error), "error"); }
  });
}

function loadExample(i) {
  const index = Number(i);
  if (!Number.isInteger(index) || index < 0 || index >= Mixed.names.length) throw new Error("Choose one of the five built-in scenarios.");
  const run = () => {
    pendingExample = null;
    setScenario(Mixed.example(index), "Example " + (index + 1) + " loaded: " + Mixed.names[index] + ". Press Run, edit demand, or switch lateral mode.", true);
    showView("network");
  };
  guardedReplace("example " + (index + 1) + " (“" + Mixed.names[index] + "”)", run, () => { pendingExample = null; syncExampleSelect(); });
}

function loadDemo() {
  guardedReplace("the demo scenario (“Mixed urban road”)", () => {
    pendingExample = null;
    setScenario(Mixed.example(0), "Demo scenario loaded: Mixed urban road. Press Run, edit demand, or switch lateral mode.", true);
    showView("network");
  }, () => { syncExampleSelect(); });
}

function newScenario() {
  guardedReplace("a new blank scenario", () => {
    const blank = {
      version: 1, name: "Untitled network", seed: 42, duration: 240, mode: "mixed",
      nodes: [], roads: [], routes: [], signals: [], obstacles: [], fleet: structuredClone(scenario.fleet)
    };
    setScenario(blank, "New blank scenario ready. Choose Draw road, then click a start point and an end point on the canvas (at least 15 m apart).", true);
    setTool("road");
    showView("network");
  });
}

function saveLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scenario));
  } catch (error) {
    throw new Error("Could not save the scenario in this browser: " + ((error && error.message) || error));
  }
  edited = false;
  status("Scenario saved in this browser.", "ok");
  const project = byId("projectName");
  if (project) { project.textContent = scenario.name; project.title = "Current project: " + scenario.name; }
}

function readLocalScenario() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) throw new Error("No saved scenario found in this browser. Use Save locally first.");
  let data;
  try { data = JSON.parse(raw); } catch (error) { throw new Error("The locally saved copy is not valid JSON."); }
  try { new Mixed.Model(data); } catch (error) { throw new Error("The locally saved scenario is invalid: " + error.message); }
  return data;
}

function loadLocal() {
  const data = readLocalScenario();
  const name = data.name || "saved scenario";
  guardedReplace("the locally saved scenario (“" + name + "”)", () => {
    pendingExample = null;
    setScenario(data, "Local scenario loaded: " + name + ".", true);
    showView("network");
  }, () => syncExampleSelect());
}

function download(name, data, type) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (error) { /* ignore */ } }, 1500);
}

function exportJson() {
  download("scenario.json", JSON.stringify(scenario, null, 2), "application/json");
  status("Scenario exported as scenario.json.", "ok");
}

function exportCsv() {
  const last = currentMetrics();
  const rows = simulation.history.map((row) => ({ ...row }));
  if (rows.length && Math.abs(rows[rows.length - 1].time - last.time) < 1e-9) rows[rows.length - 1] = { ...last };
  else rows.push({ ...last });
  const columns = Object.keys(last).filter((key) => {
    if (key === "classes") return false;
    const value = last[key];
    return value === null || typeof value !== "object";
  });
  const escape = (value) => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  const csv = [columns.join(",")].concat(rows.map((row) => columns.map((key) => escape(row[key])).join(","))).join("\r\n");
  download("traffic-metrics.csv", csv, "text/csv;charset=utf-8");
  status("Metrics CSV exported: " + rows.length + " samples plus header.", "ok");
}

async function importFile(file) {
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) throw new Error("Import failed: the file is larger than 2 MB.");
  const text = await file.text();
  let data;
  try { data = JSON.parse(text); } catch (error) { throw new Error("Import failed: the file is not valid JSON."); }
  let checked;
  try { checked = new Mixed.Model(data); } catch (error) { throw new Error("Import failed: " + error.message); }
  const name = checked.scenario.name;
  const ok = await confirmReplace("the imported scenario (“" + name + "”)");
  if (ok === true) {
    pendingExample = null;
    setScenario(data, "Scenario imported.", true);
    showView("network");
  }
  closeLibrary();
}

/* ============================ Dialogs ============================ */
const LIBRARY_DESCRIPTIONS = [
  "Two-way urban arterial with one lane in each direction and mixed traffic in both directions. A good starting point for watching lateral filtering and road-space sharing.",
  "Four-arm fixed-time signalised junction with eight directed roads, through and turning movements, and a two-phase signal (16 movements).",
  "Single carriageway that narrows mid-block under a short, heavy peak of 4,800 veh/h for 160 s with a commuter-heavy vehicle mix.",
  "Gently bent road with a roadside work-zone obstacle narrowing the carriageway near the middle. Vehicles must pass beside it within the road boundary.",
  "Straight two-lane road with steady demand and a balanced nine-class mix, intended for comparing lane-based and non-lane-based movement on identical inputs."
];

function openLibrary() {
  closeMenus();
  const host = byId("libraryList");
  if (!host) return;
  host.replaceChildren(...Mixed.names.map((name, i) => {
    const ex = Mixed.example(i);
    const current = scenario.name === name;
    const card = make("article", "", { class: "lib-card" + (current ? " current" : "") });
    const head = make("div", "", { class: "lib-head" });
    head.append(make("h3", name), make("span", "0" + (i + 1), { class: "lib-num" }));
    const metaParts = [
      ex.roads.length + (ex.roads.length === 1 ? " road" : " roads"),
      ex.routes.length + (ex.routes.length === 1 ? " route" : " routes")
    ];
    if (ex.signals.length) metaParts.push(ex.signals.length + (ex.signals.length === 1 ? " signal" : " signals"));
    if (ex.obstacles.length) metaParts.push(ex.obstacles.length + (ex.obstacles.length === 1 ? " obstacle" : " obstacles"));
    metaParts.push(ex.duration + " s");
    const meta = make("div", metaParts.join(" · ") + (current ? " · currently loaded" : ""), { class: "lib-meta" });
    const button = make("button", "Load scenario", { type: "button", class: "btn" + (current ? " primary" : ""), title: "Load " + name + " (" + metaParts.join(", ") + ")" });
    button.addEventListener("click", safe(() => { closeLibrary(); loadExample(i); }));
    card.append(head, make("p", LIBRARY_DESCRIPTIONS[i]), meta, button);
    return card;
  }));
  byId("libraryBackdrop").hidden = false;
  const first = host.querySelector("button");
  if (first) { try { first.focus(); } catch (error) { /* ignore */ } }
}

function closeLibrary() {
  const el = byId("libraryBackdrop");
  if (el) el.hidden = true;
}

function setHelpTab(tab) {
  for (const button of document.querySelectorAll(".help-tab")) {
    const on = button.dataset.help === tab;
    button.classList.toggle("active", on);
    button.setAttribute("aria-selected", on ? "true" : "false");
  }
  for (const panel of document.querySelectorAll("[data-help-panel]")) panel.hidden = panel.dataset.helpPanel !== tab;
}

function openHelp(tab = "guide") {
  closeMenus();
  setHelpTab(tab);
  const el = byId("helpBackdrop");
  if (el) el.hidden = false;
}

function closeHelp() {
  const el = byId("helpBackdrop");
  if (el) el.hidden = true;
}

/* ============================ Sidebar, legend and layers ============================ */
function toggleSidebar(side, force) {
  const wb = byId("workbench");
  if (!wb) return;
  const cls = side === "left" ? "left-collapsed" : "right-collapsed";
  const collapse = force === undefined ? !wb.classList.contains(cls) : !!force;
  wb.classList.toggle(cls, collapse);
  const rail = byId(side === "left" ? "expandLeft" : "expandRight");
  if (rail) rail.hidden = !collapse;
  syncMenus();
  requestAnimationFrame(() => {
    if (activeView !== "network") return;
    syncCanvasSize();
    if (width > 1 && height > 1) { if (autoFit) fitNetwork(); paint(); }
  });
}

function toggleLegend(force) {
  const panel = byId("legendPanel");
  const button = byId("legendToggle");
  if (!panel) return;
  const collapsed = force === undefined ? !panel.classList.contains("collapsed") : !!force;
  panel.classList.toggle("collapsed", collapsed);
  if (button) button.setAttribute("aria-expanded", collapsed ? "false" : "true");
  syncMenus();
}

function toggleLayer(name, force) {
  const box = byId(name);
  if (!box) return;
  box.checked = force === undefined ? !box.checked : !!force;
  syncLayerUi();
  syncMenus();
  if (activeView === "network") paint();
}

function wireResizer(handle, side) {
  if (!handle) return;
  const wb = byId("workbench");
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !wb || wb.classList.contains(side + "-collapsed")) return;
    e.preventDefault();
    try { handle.setPointerCapture(e.pointerId); } catch (error) { /* ignore */ }
    handle.classList.add("dragging");
    const rect = wb.getBoundingClientRect();
    const move = (ev) => {
      if (side === "left") {
        const px = Math.round(Math.max(180, Math.min(460, ev.clientX - rect.left)));
        wb.style.setProperty("--left-w", px + "px");
      } else {
        const px = Math.round(Math.max(250, Math.min(520, rect.right - ev.clientX)));
        wb.style.setProperty("--right-w", px + "px");
      }
    };
    const up = (ev) => {
      handle.classList.remove("dragging");
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      try { handle.releasePointerCapture(ev.pointerId); } catch (error) { /* ignore */ }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
  handle.addEventListener("dblclick", () => {
    if (wb) wb.style.removeProperty(side === "left" ? "--left-w" : "--right-w");
  });
}

function syncCanvasSize() {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  width = w; height = h; density = dpr;
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
}

/* ============================ Mode and run control ============================ */
function setMode(next) {
  const target = next === "lane" ? "lane" : "mixed";
  if (mode === "running") {
    syncModeRadios();
    throw new Error("Pause or stop the run before changing the lateral movement mode.");
  }
  if (scenario.mode === target) { syncMenus(); return; }
  change((draft) => { draft.mode = target; }, target === "lane"
    ? "Lateral mode set to lane-bound movement. Run reset."
    : "Lateral mode set to continuous mixed movement. Run reset.");
}

function hasPositiveDemand() {
  return scenario.routes.some((r) => Number(r.rate) > 0);
}

/* Resets the run (and cancels any comparison output) while preserving the edited flag. */
function restartSimulation(message) {
  const wasEdited = edited;
  setScenario(scenario, message);
  edited = wasEdited;
  const project = byId("projectName");
  if (project) project.textContent = scenario.name + (edited ? " *" : "");
}

function toggleRun() {
  if (mode === "running") {
    mode = "paused";
    clockDebt = 0;
    renderInterface();
    status("Paused at " + simulation.time.toFixed(1) + " s.");
    return;
  }
  if (!hasPositiveDemand()) throw new Error("Add a route with positive demand before running.");
  if (mode === "finished" || mode === "stopped") restartSimulation("Run reset.");
  mode = "running";
  clockDebt = 0;
  previousFrame = undefined;
  renderInterface();
  status("Running " + scenario.name + (scenario.mode === "lane" ? " (lane-bound mode)." : " (continuous mixed mode)."));
}

function singleStep() {
  if (mode === "running") return;
  if (!hasPositiveDemand()) throw new Error("Add a route with positive demand before stepping the simulation.");
  if (mode === "finished" || mode === "stopped") restartSimulation("Run reset.");
  clockDebt = 0;
  previousFrame = undefined;
  simulation.step();
  if (simulation.finished) {
    mode = "finished";
    heavy = { sim: null, tick: -1, at: 0 };
    renderInterface();
    status("Run complete: " + simulation.completed + " completed trips in " + simulation.time.toFixed(1) + " s.", "ok");
  } else {
    mode = "paused";
    renderInterface();
    status("Single step: now at " + simulation.time.toFixed(1) + " s.");
  }
}

function stopRun() {
  if (mode !== "running" && mode !== "paused") return;
  mode = "stopped";
  clockDebt = 0;
  heavy = { sim: null, tick: -1, at: 0 };
  renderInterface();
  status("Stopped at " + simulation.time.toFixed(1) + " s. Results kept for export; press Run to restart from 0 s.");
}

function resetRun() {
  clockDebt = 0;
  previousFrame = undefined;
  restartSimulation("Run reset to 0.0 s.");
}

/* ============================ Delete selected object ============================ */
async function deleteSelected() {
  if (mode === "running") throw new Error("Pause or stop the run before editing.");
  if (!selection) return;
  const { type, id } = selection;
  if (type === "road") {
    const r = scenario.roads.find((x) => x.id === id);
    if (!r) return;
    const used = scenario.routes.filter((rt) => rt.roads.includes(id));
    if (used.length) throw new Error("Road " + id + " is used by route " + used.map((rt) => rt.id).join(", ") + ". Delete or edit that route first.");
    const obstacles = scenario.obstacles.filter((o) => o.road === id).length;
    const ok = await askConfirm({
      title: "Delete road",
      message: "Delete road “" + id + "”" + (obstacles ? " and " + obstacles + " obstacle(s) on it" : "") + "? Any signal that would no longer have two valid phase groups is removed. This cannot be undone after the scenario resets.",
      confirmLabel: "Delete road"
    });
    if (!ok) return;
    change((draft) => {
      draft.roads = draft.roads.filter((x) => x.id !== id);
      draft.obstacles = draft.obstacles.filter((o) => o.road !== id);
      draft.signals = draft.signals.filter((p) => {
        const inc = draft.roads.filter((x) => x.to === p.node);
        if (inc.length < 2) return false;
        const ids = new Set(inc.map((x) => x.id));
        const first = p.first.filter((rid) => ids.has(rid));
        if (!first.length || first.length >= inc.length) return false;
        p.first = first;
        return true;
      });
    }, "Road “" + id + "” deleted. Run reset.");
    select();
    return;
  }
  if (type === "node") {
    const n = node(id);
    if (!n) return;
    const attached = scenario.roads.filter((r) => r.from === id || r.to === id);
    if (attached.length) throw new Error("Junction " + id + " is connected to " + attached.length + " road(s) (" + attached.map((r) => r.id).join(", ") + "). Delete those roads first.");
    const ok = await askConfirm({
      title: "Delete junction",
      message: "Delete junction “" + id + "” at (" + n.x + ", " + n.y + ")?",
      confirmLabel: "Delete junction"
    });
    if (!ok) return;
    change((draft) => {
      draft.nodes = draft.nodes.filter((x) => x.id !== id);
      draft.signals = draft.signals.filter((p) => p.node !== id);
    }, "Junction " + id + " deleted. Run reset.");
    select();
    return;
  }
  if (type === "obstacle") {
    const o = scenario.obstacles[id];
    if (!o) return;
    const ok = await askConfirm({
      title: "Remove obstacle",
      message: "Remove obstacle " + (id + 1) + " from " + o.road + "?",
      confirmLabel: "Remove obstacle"
    });
    if (!ok) return;
    change((draft) => { draft.obstacles = draft.obstacles.filter((_, k) => k !== id); }, "Obstacle removed. Run reset.");
    select();
    return;
  }
  if (type === "route") {
    const r = id == null ? null : scenario.routes.find((x) => x.id === id);
    if (!r) return;
    const ok = await askConfirm({
      title: "Delete route",
      message: "Delete route “" + r.id + "” (" + Math.round(r.rate) + " veh/h)?",
      confirmLabel: "Delete route"
    });
    if (!ok) return;
    change((draft) => { draft.routes = draft.routes.filter((x) => x.id !== id); }, "Route " + id + " deleted. Run reset.");
    select();
    return;
  }
  if (type === "fleet") throw new Error("Vehicle classes are part of the fleet definition and cannot be removed.");
  if (type === "vehicle") throw new Error("Vehicles are created by the simulation and cannot be deleted here. Reset or stop the run instead.");
}

/* ============================ Menu bar ============================ */
let openMenuEl = null;

function closeMenus() {
  if (!openMenuEl) return;
  openMenuEl.classList.remove("open");
  const trigger = openMenuEl.querySelector(".menu-trigger");
  if (trigger) trigger.setAttribute("aria-expanded", "false");
  const popup = openMenuEl.querySelector(".menu-popup");
  if (popup) popup.hidden = true;
  openMenuEl = null;
}

function showMenu(menu) {
  if (openMenuEl === menu) return;
  closeMenus();
  openMenuEl = menu;
  menu.classList.add("open");
  const trigger = menu.querySelector(".menu-trigger");
  if (trigger) trigger.setAttribute("aria-expanded", "true");
  const popup = menu.querySelector(".menu-popup");
  if (popup) popup.hidden = false;
  syncMenus();
}

const RUN_MENU_LABELS = { running: "Pause", paused: "Resume", finished: "Run again", stopped: "Run again", idle: "Run" };

function setMenuText(item, text) {
  if (!item) return;
  for (const child of item.childNodes) {
    if (child.nodeType === 3) { child.textContent = text; return; }
  }
  item.insertBefore(document.createTextNode(text), item.firstChild);
}

function syncMenus() {
  const wb = byId("workbench");
  const running = mode === "running";
  for (const item of document.querySelectorAll(".mi[data-check]")) {
    const kind = item.dataset.check;
    const arg = item.dataset.arg;
    let on = false;
    if (kind === "mode") on = scenario.mode === arg;
    else if (kind === "speed") { const sel = byId("speed"); on = !!(sel && sel.value === arg); }
    else if (kind === "view") on = activeView === arg;
    else if (kind === "layer") { const box = arg ? byId(arg) : null; on = !!(box && box.checked); }
    else if (kind === "sidebar" && wb) {
      if (item.dataset.cmd === "toggle-left") on = !wb.classList.contains("left-collapsed");
      else if (item.dataset.cmd === "toggle-right") on = !wb.classList.contains("right-collapsed");
      else if (item.dataset.cmd === "toggle-legend") { const panel = byId("legendPanel"); on = !!(panel && !panel.classList.contains("collapsed")); }
    }
    item.setAttribute("aria-checked", on ? "true" : "false");
  }
  const setDisabled = (cmd, disabled) => {
    for (const el of document.querySelectorAll('.mi[data-cmd="' + cmd + '"]')) el.disabled = !!disabled;
  };
  setDisabled("tool-road", running);
  setDisabled("add-junction", running);
  setDisabled("signals", running);
  setDisabled("add-route", running);
  setDisabled("add-obstacle", running || !(selection && selection.type === "road"));
  setDisabled("delete-selected", running || !selection);
  setDisabled("deselect", !selection);
  setDisabled("focus-scenario", running);
  setDisabled("step", running);
  setDisabled("stop", !(running || mode === "paused"));
  setMenuText(document.querySelector('.mi[data-cmd="run"]'), RUN_MENU_LABELS[mode] || "Run");
}

function openFilePicker() {
  const input = byId("file");
  if (!input) return;
  input.value = "";
  input.click();
}

function executeCommand(cmd, arg) {
  switch (cmd) {
    case "new": closeLibrary(); newScenario(); break;
    case "demo": closeLibrary(); loadDemo(); break;
    case "library": openLibrary(); break;
    case "save": saveLocal(); break;
    case "load": closeLibrary(); loadLocal(); break;
    case "import": openFilePicker(); break;
    case "export": exportJson(); break;
    case "csv": exportCsv(); break;
    case "focus-scenario": focusScenario(); break;
    case "add-route": addRouteTemplate(); break;
    case "add-obstacle": addObstacle(); break;
    case "delete-selected": safe(deleteSelected)(); break;
    case "deselect": select(); break;
    case "tool-select": setTool("select"); break;
    case "tool-road":
      if (mode === "running") throw new Error("Pause or stop the run before editing.");
      setTool("road");
      break;
    case "tool-pan": setTool("pan"); break;
    case "add-junction": addJunction(); break;
    case "zoom-in": zoom(1.25); paint(); break;
    case "zoom-out": zoom(0.8); paint(); break;
    case "fit": showView("network"); fitAndPaint(); break;
    case "signals": configureSignals(); break;
    case "mode-mixed": setMode("mixed"); break;
    case "mode-lane": setMode("lane"); break;
    case "compare": return compare();
    case "run": toggleRun(); break;
    case "step": singleStep(); break;
    case "stop": stopRun(); break;
    case "reset": resetRun(); break;
    case "set-speed": {
      const sel = byId("speed");
      if (sel) sel.value = String(arg);
      syncMenus();
      const label = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].textContent : String(arg) + "×";
      status("Simulation speed set to " + label + ".", "info");
      break;
    }
    case "view-network": showView("network"); break;
    case "view-analytics": showView("analytics"); break;
    case "view-compare": showView("compare"); break;
    case "layer": toggleLayer(arg); break;
    case "toggle-left": toggleSidebar("left"); break;
    case "toggle-right": toggleSidebar("right"); break;
    case "toggle-legend": toggleLegend(); break;
    case "help-guide": openHelp("guide"); break;
    case "help-shortcuts": openHelp("shortcuts"); break;
    case "help-model": openHelp("model"); break;
    case "help-about": openHelp("about"); break;
    default: break;
  }
}

/* ============================ Event wiring ============================ */
function wireEvents() {
  const click = (id, handler) => { const el = byId(id); if (el) el.addEventListener("click", safe(handler)); };

  // Header scenario picker: selecting only stages a scenario; Load opens it.
  const examples = byId("examples");
  if (examples) {
    examples.addEventListener("change", safe(() => {
      const raw = examples.value;
      pendingExample = raw;
      if (raw !== "") {
        const i = Number(raw);
        if (Mixed.names[i]) status("“" + Mixed.names[i] + "” selected. Choose Load to open it.", "info");
      }
    }));
  }
  click("loadExample", () => {
    const raw = byId("examples").value;
    if (raw === "") {
      const builtin = Mixed.names.indexOf(scenario.name);
      status(builtin >= 0
        ? "Choose a built-in scenario in the list first."
        : "This is a custom scenario. Choose a built-in scenario in the list to load it, or open the Scenario library.", "info");
      return;
    }
    loadExample(Number(raw));
  });
  click("library", () => openLibrary());

  // Scenario library action buttons
  click("blank", () => { closeLibrary(); newScenario(); });
  click("demo", () => { closeLibrary(); loadDemo(); });
  click("save", () => { closeLibrary(); saveLocal(); });
  click("load", () => { closeLibrary(); loadLocal(); });
  click("import", () => openFilePicker());
  click("export", () => { closeLibrary(); exportJson(); });
  const file = byId("file");
  if (file) {
    file.addEventListener("change", safe(async () => {
      const picked = file.files && file.files[0];
      try { await importFile(picked); } finally { try { file.value = ""; } catch (error) { /* ignore */ } }
    }));
  }

  // Dialog buttons, tabs and backdrops
  for (const btn of document.querySelectorAll("[data-close]")) {
    btn.addEventListener("click", safe(() => { const el = byId(btn.dataset.close); if (el) el.hidden = true; }));
  }
  for (const id of ["libraryBackdrop", "helpBackdrop"]) {
    const el = byId(id);
    if (el) el.addEventListener("pointerdown", (e) => { if (e.target === el) el.hidden = true; });
  }
  const confirmBackdrop = byId("confirmBackdrop");
  if (confirmBackdrop) confirmBackdrop.addEventListener("pointerdown", (e) => { if (e.target === confirmBackdrop) settleConfirm(false); });
  click("confirmOk", () => settleConfirm(true));
  click("confirmCancel", () => settleConfirm(false));
  for (const btn of document.querySelectorAll(".help-tab")) btn.addEventListener("click", safe(() => setHelpTab(btn.dataset.help)));

  // Menu bar
  for (const menu of document.querySelectorAll("#menubar .menu")) {
    const trigger = menu.querySelector(".menu-trigger");
    const popup = menu.querySelector(".menu-popup");
    if (!trigger || !popup) continue;
    trigger.addEventListener("click", safe((e) => {
      e.stopPropagation();
      if (openMenuEl === menu) closeMenus(); else showMenu(menu);
    }));
    menu.addEventListener("mouseenter", () => { if (openMenuEl && openMenuEl !== menu) showMenu(menu); });
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && openMenuEl !== menu) { e.preventDefault(); showMenu(menu); }
      if (e.key === "ArrowDown") {
        const first = popup.querySelector(".mi:not(:disabled)");
        if (first) { e.preventDefault(); first.focus(); }
      }
    });
    popup.addEventListener("keydown", (e) => {
      const items = [...popup.querySelectorAll(".mi:not(:disabled)")];
      const idx = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[(idx + 1 + items.length) % Math.max(1, items.length)]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (idx <= 0) trigger.focus(); else items[idx - 1].focus(); }
      else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
      else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
      else if (e.key === "Escape") { e.preventDefault(); closeMenus(); trigger.focus(); }
      else if (e.key === "Tab") closeMenus();
    });
    for (const item of popup.querySelectorAll(".mi")) {
      item.addEventListener("click", safe(() => {
        if (item.disabled) return;
        const cmd = item.dataset.cmd, arg = item.dataset.arg;
        closeMenus();
        executeCommand(cmd, arg);
      }));
    }
  }
  document.addEventListener("pointerdown", (e) => {
    if (openMenuEl && !openMenuEl.contains(e.target)) closeMenus();
  }, true);

  // Toolbar tools
  for (const button of document.querySelectorAll("#tools .tb-btn[data-tool]")) {
    button.addEventListener("click", safe(() => {
      const next = button.dataset.tool;
      if (next === "road" && mode === "running") throw new Error("Pause or stop the run before editing.");
      setTool(next);
    }));
  }
  click("addJunction", () => addJunction());
  click("signalsBtn", () => configureSignals());
  click("route", () => addRouteTemplate());
  click("obstacle", () => addObstacle());
  click("addRouteSide", () => addRouteTemplate());
  click("zoomIn", () => { zoom(1.25); paint(); });
  click("zoomOut", () => { zoom(0.8); paint(); });
  click("fit", () => { if (activeView !== "network") showView("network"); fitAndPaint(); });
  for (const btn of document.querySelectorAll(".zoom-cluster [data-zoom]")) {
    btn.addEventListener("click", safe(() => {
      const kind = btn.dataset.zoom;
      if (kind === "in") { zoom(1.25); paint(); }
      else if (kind === "out") { zoom(0.8); paint(); }
      else fitAndPaint();
    }));
  }

  // Mode selector
  for (const radio of document.querySelectorAll('input[name="lateralMode"]')) {
    radio.addEventListener("change", safe(() => { if (radio.checked) setMode(radio.value); }));
  }
  const speed = byId("speed");
  if (speed) {
    speed.addEventListener("change", safe(() => {
      syncMenus();
      const label = speed.selectedIndex >= 0 ? speed.options[speed.selectedIndex].textContent : speed.value + "×";
      status("Simulation speed set to " + label + ".", "info");
    }));
  }

  // Scenario settings form
  const scenarioForm = byId("scenario");
  if (scenarioForm) {
    scenarioForm.addEventListener("submit", safe((e) => {
      e.preventDefault();
      const data = new FormData(scenarioForm);
      const name = String(data.get("name") || "").trim();
      const seed = Number(data.get("seed"));
      const duration = Number(data.get("duration"));
      change((draft) => {
        draft.name = name;
        draft.seed = seed;
        draft.duration = duration;
      }, "Scenario settings applied. Run reset.");
    }));
  }

  // Simulation control bar and workspaces
  click("run", () => toggleRun());
  click("step", () => singleStep());
  click("stop", () => stopRun());
  click("reset", () => resetRun());
  click("compare", () => compare());
  click("csv", () => exportCsv());
  click("openAnalytics", () => showView("analytics"));
  for (const tab of document.querySelectorAll(".doc-tab")) tab.addEventListener("click", safe(() => showView(tab.dataset.view)));
  const tablist = document.querySelector(".doc-tabs");
  if (tablist) {
    tablist.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const tabs = [...tablist.querySelectorAll(".doc-tab")];
      const idx = tabs.findIndex((t) => t.dataset.view === activeView);
      const next = tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      if (next) { e.preventDefault(); showView(next.dataset.view); next.focus(); }
    });
  }

  // Visualisation layers, legend, sidebars and resizers
  for (const id of ["heat", "area", "zones", "trails", "heading", "gaps", "speedColor"]) {
    const box = byId(id);
    if (box) box.addEventListener("change", safe(() => { syncLayerUi(); syncMenus(); if (activeView === "network") paint(); }));
  }
  click("legendToggle", () => toggleLegend());
  click("collapseLeft", () => toggleSidebar("left", true));
  click("collapseRight", () => toggleSidebar("right", true));
  click("expandLeft", () => toggleSidebar("left", false));
  click("expandRight", () => toggleSidebar("right", false));
  wireResizer(byId("resizerLeft"), "left");
  wireResizer(byId("resizerRight"), "right");

  // Object picker in the Properties Inspector
  const objects = byId("objects");
  if (objects) {
    objects.addEventListener("change", safe(() => {
      const raw = objects.value;
      if (!raw) return;
      const [type, id] = JSON.parse(raw);
      if (type === "route" && id == null) select("route");
      else select(type, (type === "fleet" || type === "obstacle" || type === "vehicle") ? Number(id) : id);
    }));
  }

  // Canvas: zoom, pan, click selection / road drawing, context click cancels.
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    paint();
  }, { passive: false });
  canvas.addEventListener("pointerdown", (e) => {
    const wantsPan = e.button === 1 || (e.button === 0 && tool === "pan");
    if (!wantsPan) return;
    e.preventDefault();
    try { canvas.focus({ preventScroll: true }); } catch (error) { /* ignore */ }
    try { canvas.setPointerCapture(e.pointerId); } catch (error) { /* ignore */ }
    pan = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    const stage = byId("stage");
    if (stage) stage.classList.add("panning");
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!pan || e.pointerId !== pan.pointerId) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!dx && !dy) return;
    pan.x = e.clientX;
    pan.y = e.clientY;
    camera.x -= dx / camera.scale;
    camera.y -= dy / camera.scale;
    autoFit = false;
    paint();
  });
  const endPan = (e) => {
    if (!pan || (e && e.pointerId !== pan.pointerId)) return;
    try { canvas.releasePointerCapture(pan.pointerId); } catch (error) { /* ignore */ }
    pan = undefined;
    const stage = byId("stage");
    if (stage) stage.classList.remove("panning");
  };
  canvas.addEventListener("pointerup", endPan);
  canvas.addEventListener("pointercancel", endPan);
  canvas.addEventListener("auxclick", (e) => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener("click", (e) => {
    if (e.button !== 0 || tool === "pan") return;
    const rect = canvas.getBoundingClientRect();
    safe(() => clickMap(e.clientX - rect.left, e.clientY - rect.top))();
    paint();
  });
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (anchor) { anchor = undefined; status("Start point cleared.", "info"); paint(); }
    else if (selection) select();
  });

  // Responsive canvas and chart sizing
  let firstResize = true;
  const canvasObserver = new ResizeObserver(() => {
    syncCanvasSize();
    if (width < 2 || height < 2) return;
    if (firstResize || autoFit) { firstResize = false; fitNetwork(); }
    if (activeView === "network") paint();
  });
  canvasObserver.observe(canvas);
  const chartEl = byId("chart");
  if (chartEl) {
    const chartObserver = new ResizeObserver(() => { if (activeView === "analytics") drawChart(); });
    chartObserver.observe(chartEl);
  }
  window.addEventListener("resize", () => {
    syncCanvasSize();
    if (width > 1 && height > 1 && activeView === "network") paint();
  });

  document.addEventListener("keydown", onKeyDown);
}

/* ============================ Keyboard shortcuts ============================ */
function onKeyDown(e) {
  const confirmEl = byId("confirmBackdrop");
  const libraryEl = byId("libraryBackdrop");
  const helpEl = byId("helpBackdrop");
  if (e.key === "Escape") {
    if (confirmEl && !confirmEl.hidden) { settleConfirm(false); e.preventDefault(); return; }
    if (libraryEl && !libraryEl.hidden) { libraryEl.hidden = true; e.preventDefault(); return; }
    if (helpEl && !helpEl.hidden) { helpEl.hidden = true; e.preventDefault(); return; }
    if (openMenuEl) { closeMenus(); e.preventDefault(); return; }
    if (selection) { select(); e.preventDefault(); }
    return;
  }
  if (confirmEl && !confirmEl.hidden) return;          // modal alert dialog: only Escape / its buttons
  if ((libraryEl && !libraryEl.hidden) || (helpEl && !helpEl.hidden)) return;
  const target = e.target;
  const tag = target && target.tagName;
  if (target && (target.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")) return;

  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "s" || e.key === "S")) {
    e.preventDefault();
    safe(saveLocal)();
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "n" || e.key === "N")) {
    e.preventDefault();
    safe(newScenario)();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.key === " " || e.code === "Space") {
    if (tag === "BUTTON" || tag === "SUMMARY" || tag === "A") return; // let the focused control activate
    e.preventDefault();
    safe(toggleRun)();
    return;
  }
  switch (e.key) {
    case ".":
      e.preventDefault();
      safe(singleStep)();
      return;
    case "+": case "=":
      e.preventDefault();
      zoom(1.25); paint();
      return;
    case "-": case "_":
      e.preventDefault();
      zoom(0.8); paint();
      return;
    case "f": case "F":
      e.preventDefault();
      if (activeView !== "network") showView("network");
      fitAndPaint();
      return;
    case "v": case "V": setTool("select"); return;
    case "r": case "R":
      if (mode === "running") { status("Pause or stop the run before editing.", "error"); return; }
      setTool("road");
      return;
    case "h": case "H": setTool("pan"); return;
    case "j": case "J": safe(addJunction)(); return;
    case "n": case "N": safe(addRouteTemplate)(); return;
    case "1": showView("network"); return;
    case "2": showView("analytics"); return;
    case "3": showView("compare"); return;
    case "Delete": case "Backspace":
      e.preventDefault();
      safe(deleteSelected)();
      return;
    default: return;
  }
}

/* ============================ Animation loop ============================ */
let frameErrorLogged = false;

function stepFrame(now) {
  const elapsed = previousFrame === undefined ? 0 : Math.max(0, Math.min(250, now - previousFrame));
  previousFrame = now;
  if (mode === "running") {
    const speed = Number(byId("speed").value) || 1;
    clockDebt += elapsed * speed / 1000;
    let steps = 0;
    while (clockDebt >= DT && steps < 40 && !simulation.finished) {
      simulation.step();
      clockDebt -= DT;
      steps++;
    }
    if (clockDebt > DT * 4) clockDebt = DT * 4;
    if (simulation.finished) {
      mode = "finished";
      clockDebt = 0;
      heavy = { sim: null, tick: -1, at: 0 };
      renderInterface();
      if (activeView === "network") paint();
      status("Run complete: " + simulation.completed + " completed trips in " + simulation.time.toFixed(1) + " s.", "ok");
    }
  }
  if (mode === "running" && activeView === "network") paint();
  updateMetrics();
  const stale = heavy.sim !== simulation || heavy.tick !== simulation.tick;
  if (stale && (heavy.sim !== simulation || now - heavy.at >= 250)) {
    heavy = { sim: simulation, tick: simulation.tick, at: now };
    analysis();
    drawChart();
  }
}

function frame(now) {
  try {
    stepFrame(now);
  } catch (error) {
    if (!frameErrorLogged) {
      frameErrorLogged = true;
      console.error(error);
      status("Simulation loop error: " + ((error && error.message) || error), "error");
    }
  }
  requestAnimationFrame(frame);
}

/* ============================ Startup ============================ */
function init() {
  const legend = byId("classLegend");
  if (legend) {
    legend.replaceChildren(...Mixed.fleet.map((t, k) => {
      const span = make("span", undefined, { title: t.name + " — length " + t.length + " m, width " + t.width + " m, desired " + t.desired + " km/h" });
      const chip = make("i");
      chip.style.background = Mixed.colors[k];
      span.append(chip, document.createTextNode(t.name));
      return span;
    }));
  }
  buildMetricRows();
  wireEvents();
  syncLayerUi();
  setScenario(Mixed.example(0), "Example 1 loaded: Mixed urban road. Press Run, edit demand, or switch lateral mode.", true);
  setTool("select");
  showView("network");
  syncCanvasSize();
  if (width > 1 && height > 1) fitNetwork();
  autoFit = true;
  paint();
  drawChart();
  requestAnimationFrame(frame);
}

init();
