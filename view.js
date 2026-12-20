"use strict";
/*
 * Mixed Traffic Workbench renderer, inspectors and comparison helpers.
 * Loaded after mixed.js and before app.js. All shared globals (byId, make, camera, ctx,
 * simulation, scenario, selection, anchor, screen, select, field, submitForm, change,
 * status, syncMenus) are declared in app.js and resolved when these functions are called.
 * Engine files (engine.js, mixed.js) are never modified; drawing only reads engine state.
 */

/* ============================ Geometry helpers ============================ */
function roadScreen(r, s, d = 0) {
  const p = r.at(s, d);
  return screen(p.x, p.y);
}

function roadShape(r) {
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 48; i++) {
      const s = r.length * (side < 0 ? i : 48 - i) / 48;
      ctx.lineTo(...roadScreen(r, s, side * r.at(s).w / 2));
    }
  }
  ctx.closePath();
}

function vJunctionOf(nodeId) {
  return simulation.junctions ? simulation.junctions.get(nodeId) : null;
}
function vHasConnectorJunction(nodeId) {
  return !!vJunctionOf(nodeId);
}
/* A drawn junction needs at least three connected road ends (a T or cross connection).
   One-in/one-out nodes are just sources, sinks or road ends. */
function vIsRealJunction(nodeId) {
  const j = vJunctionOf(nodeId);
  return !!j && j.incoming.length + j.outgoing.length >= 3;
}
function vMidblock(r) {
  const s0 = vHasConnectorJunction(r.from) ? r.trim : 0;
  const s1 = vHasConnectorJunction(r.to) ? r.length - r.trim : r.length;
  return s1 > s0 + 1 ? [s0, s1] : [0, r.length];
}

/* Static junction visuals: connector centre lines, pavement bands and sampled conflict points. */
const V_JUNCTION_CACHE = new WeakMap();
function vJunctionVisuals() {
  let cached = V_JUNCTION_CACHE.get(simulation);
  if (cached) return cached;
  const nodes = new Map();
  const pads = [];
  for (const [nodeId, j] of simulation.junctions || []) {
    if (!vIsRealJunction(nodeId)) continue;
    const connectors = [];
    for (const m of j.movements.values()) {
      if (Math.abs(m.turn) > 2.0) continue; // U-turn connectors are unreachable for routes
      const n = m.pts.length;
      const band = [];
      for (const side of [1, -1]) {
        for (let i = 0; i < n; i++) {
          const a = m.pts[Math.min(n - 1, i + (side > 0 ? 1 : -1))];
          const p = m.pts[i];
          let h = m.pts[Math.min(n - 1, i + 1)].h;
          if (i === 0) h = m.from.at(m.from.length - m.from.trim).h;
          if (i === n - 1) h = m.to.at(m.to.trim).h;
          const half = p.w / 2;
          band.push(side > 0 ? [p.x - Math.sin(h) * half, p.y + Math.cos(h) * half] : null);
        }
      }
      // Build left and right offsets explicitly per point for a clean closed band polygon.
      const left = [], right = [];
      for (let i = 0; i < n; i++) {
        const p = m.pts[i];
        const h = i === 0 ? m.from.at(m.from.length - m.from.trim).h : i === n - 1 ? m.to.at(m.to.trim).h : p.h;
        const nh = -Math.sin(h), ny = Math.cos(h);
        left.push([p.x + nh * p.w / 2, p.y + ny * p.w / 2]);
        right.push([p.x - nh * p.w / 2, p.y - ny * p.w / 2]);
      }
      connectors.push({ key: m.key, pts: m.pts, left, right, move: m });
    }
    const byKey = new Map(connectors.map((c) => [c.key, c]));
    const conflictPts = [];
    for (const c of connectors) {
      for (const [otherKey, cf] of c.move.conflicts) {
        if (c.key >= otherKey) continue;
        const other = byKey.get(otherKey);
        if (!other) continue;
        const n = c.pts.length, no = other.pts.length;
        const a = c.pts[Math.max(0, Math.min(n - 1, Math.round(cf.frac * (n - 1))))];
        const b = other.pts[Math.max(0, Math.min(no - 1, Math.round(cf.otherFrac * (no - 1))))];
        const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        if (!conflictPts.some((p) => Math.hypot(p.x - x, p.y - y) < 2.2)) conflictPts.push({ x, y });
      }
    }
    const node = simulation.nodes.get(nodeId);
    const vs = { nodeId, x: node.x, y: node.y, connectors, conflictPts };
    nodes.set(nodeId, vs);
    pads.push(vs);
  }
  cached = { nodes, pads };
  V_JUNCTION_CACHE.set(simulation, cached);
  return cached;
}

/* ============================ Colour helpers ============================ */
function vHexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function vShade(hex, f) {
  if (hex[0] !== "#") return hex;
  const [r, g, b] = vHexToRgb(hex);
  const c = (x) => Math.max(0, Math.min(255, Math.round(x * f)));
  return "rgb(" + c(r) + "," + c(g) + "," + c(b) + ")";
}
function vSpeedHue(speed) {
  return Math.max(0, Math.min(160, speed * 12));
}
function vPaintFor(v, speedMode) {
  if (speedMode) {
    const h = Math.round(vSpeedHue(v.speed));
    return { fill: "hsl(" + h + " 58% 46%)", light: "hsl(" + h + " 60% 56%)", dark: "hsl(" + h + " 52% 33%)", line: "hsl(" + h + " 46% 22%)", glass: "#1f3445" };
  }
  const base = Mixed.colors[v.kind] || "#9fb2c2";
  return { fill: base, light: vShade(base, 1.10), dark: vShade(base, 0.70), line: "#1b2a35", glass: "#213749" };
}

/* ============================ Static network drawing ============================ */
function vRoundRectPath(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function vDrawJunctionPads(visuals) {
  ctx.fillStyle = "#3c444c";
  for (const pad of visuals.pads) {
    for (const c of pad.connectors) {
      ctx.beginPath();
      c.left.forEach(([x, y], i) => { const [sx, sy] = screen(x, y); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
      for (let i = c.right.length - 1; i >= 0; i--) ctx.lineTo(...screen(...c.right[i]));
      ctx.closePath();
      ctx.fill();
    }
  }
}

function vDrawMedians() {
  for (const r of simulation.roads.values()) {
    if (!r.opposite) continue;
    const o = simulation.roads.get(r.opposite);
    if (!o || r.id > o.id) continue;
    if (Math.max(r.median || 0, o.median || 0) <= 0.05) continue;
    const [a0, a1] = vMidblock(r);
    const [b0, b1] = vMidblock(o);
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const p = r.at(a0 + (a1 - a0) * t, r.at(a0 + (a1 - a0) * t).w / 2);
      const [sx, sy] = screen(p.x, p.y);
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    }
    for (let i = 24; i >= 0; i--) {
      const t = i / 24;
      const s = b0 + (b1 - b0) * t;
      const p = o.at(s, o.at(s).w / 2);
      ctx.lineTo(...screen(p.x, p.y));
    }
    ctx.closePath();
    ctx.fillStyle = "#c7d2cc";
    ctx.fill();
    ctx.strokeStyle = "#9fafa8";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function vDrawRoadMarkings(r, z, selected) {
  if (!r.marks) return;
  const [s0, s1] = vMidblock(r);
  if (s1 - s0 < 2) return;
  const N = 28;
  const midOf = (a, b) => r.at((s0 + s1) / 2);
  ctx.lineCap = "butt";
  // Edge lines, inset 0.28 m inside the carriageway boundary.
  ctx.strokeStyle = "rgba(238,242,244,.78)";
  ctx.lineWidth = Math.max(1, Math.min(2, 0.14 * z));
  for (const side of [-1, 1]) {
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const s = s0 + (s1 - s0) * i / N;
      const w = r.at(s).w;
      const [sx, sy] = roadScreen(r, s, side * (w / 2 - 0.30));
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    }
    ctx.stroke();
  }
  // Interior lane dividers (centre line for even lane counts gets longer dashes).
  if (r.lanes > 1) {
    for (let i = 1; i < r.lanes; i++) {
      const centre = r.lanes % 2 === 0 && i === r.lanes / 2;
      ctx.setLineDash(centre ? [11, 8] : [5, 7]);
      ctx.strokeStyle = centre ? "rgba(244,247,249,.86)" : "rgba(238,242,244,.66)";
      ctx.lineWidth = centre ? Math.max(1.1, Math.min(2.1, 0.16 * z)) : Math.max(1, Math.min(1.7, 0.12 * z));
      ctx.beginPath();
      for (let j = 0; j <= N; j++) {
        const s = s0 + (s1 - s0) * j / N;
        const [sx, sy] = roadScreen(r, s, (i / r.lanes - 0.5) * r.at(s).w);
        if (j) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // Direction arrows at a couple of stations along the midblock.
  const spanPx = (s1 - s0) * z;
  const stations = spanPx > 220 ? [0.30, 0.68] : spanPx > 70 ? [0.5] : [];
  if (!stations.length) return;
  const laneWidthPx = (r.width / r.lanes) * z;
  const arrowsPerLane = laneWidthPx >= 10;
  ctx.strokeStyle = "rgba(244,247,249,.80)";
  ctx.lineWidth = Math.max(1.1, Math.min(1.8, 0.13 * z));
  ctx.lineCap = "round";
  for (const t of stations) {
    const s = s0 + (s1 - s0) * t;
    const lanes = arrowsPerLane ? Array.from({ length: r.lanes }, (_, i) => (i + 0.5) / r.lanes - 0.5) : [0];
    for (const f of lanes) {
      const p = r.at(s, f * r.at(s).w);
      const [x, y] = screen(p.x, p.y);
      const size = Math.max(6, Math.min(13, 0.55 * r.at(s).w * z));
      const half = size * 0.34;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.h);
      ctx.beginPath();
      ctx.moveTo(-size * 0.55, 0); ctx.lineTo(size * 0.45, 0);
      ctx.moveTo(size * 0.05, -half); ctx.lineTo(size * 0.5, 0); ctx.lineTo(size * 0.05, half);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.lineCap = "butt";
}

function vDrawStopLine(r, z) {
  if (!vIsRealJunction(r.to)) return;
  const s = r.length - r.trim;
  const p = r.at(s);
  const w = p.w;
  const [ax, ay] = roadScreen(r, s, -w / 2 + 0.18);
  const [bx, by] = roadScreen(r, s, w / 2 - 0.18);
  ctx.beginPath();
  ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
  ctx.strokeStyle = "rgba(246,248,250,.94)";
  ctx.lineWidth = Math.max(2.2, Math.min(4.2, 0.5 * z));
  ctx.lineCap = "butt";
  ctx.stroke();
}

function vDrawSignalHead(r, aspect, z) {
  if (!aspect) return;
  const s = r.length - r.trim;
  const p = r.at(s);
  const w = p.w;
  const [ex, ey] = roadScreen(r, s, w / 2 + 0.35);
  const nx = -Math.sin(p.h), ny = Math.cos(p.h);
  const side = Math.sin(p.h) < 0 ? -1 : 1; // keep housing on the lower/right side in screen space where possible
  const hx = ex + nx * 11 * side + Math.cos(p.h) * 3;
  const hy = ey + ny * 11 * side + Math.sin(p.h) * 3;
  const bw = 10, bh = 22, x = Math.round(hx - bw / 2), y = Math.round(hy - bh / 2);
  ctx.save();
  ctx.shadowColor = "rgba(10,20,30,.28)";
  ctx.shadowBlur = 3;
  vRoundRectPath(x, y, bw, bh, 2.2);
  ctx.fillStyle = "#1d2b36";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#0f1a22";
  ctx.lineWidth = 1;
  ctx.stroke();
  const lamps = [["red", "#e2574f", y + 4.2], ["amber", "#efb13f", y + 11], ["green", "#3fc07e", y + 17.8]];
  for (const [name, color, cy] of lamps) {
    ctx.beginPath();
    ctx.arc(x + bw / 2, cy, 2.8, 0, Math.PI * 2);
    if (aspect === name) {
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.65)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(255,255,255,.10)";
      ctx.fill();
    }
  }
  ctx.restore();
}

function vDrawRoadLabel(r, z, selected, showArea) {
  const [s0, s1] = vMidblock(r);
  const sm = (s0 + s1) / 2;
  const p = r.at(sm);
  const [x, y] = screen(p.x, p.y);
  const wPx = p.w * z;
  if ((s1 - s0) * z < 46 && !selected) return;
  let angle = p.h;
  if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;
  const text = r.id + (showArea ? " · " + (100 * r.items.reduce((a, v) => a + v.type.width * v.type.length, 0) / Math.max(1, r.area)).toFixed(1) + "%" : "");
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.font = (selected ? "700 " : "600 ") + "11px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const tw = ctx.measureText(text).width;
  if (tw > (s1 - s0) * z + 70 && !selected) { ctx.restore(); return; }
  const off = -(wPx / 2 + 7);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(238,242,245,.88)";
  ctx.lineJoin = "round";
  ctx.strokeText(text, 0, off);
  ctx.fillStyle = selected ? "#075450" : "#253c4e";
  ctx.fillText(text, 0, off);
  ctx.restore();
}

function vDrawJunctionOverlay(visuals, z, selectedNode) {
  for (const pad of visuals.pads) {
    const selected = selectedNode === pad.nodeId;
    // Connector paths
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = selected ? 1.4 : 1;
    ctx.strokeStyle = selected ? "rgba(230,245,244,.85)" : "rgba(214,226,234,.55)";
    for (const c of pad.connectors) {
      ctx.beginPath();
      for (let i = 0; i < c.pts.length; i++) {
        const [sx, sy] = screen(c.pts[i].x, c.pts[i].y);
        if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.restore();
    // Conflict zones: discs at sampled crossing points, radius = MOVEMENT_CLEARANCE in world units.
    const rPx = Math.max(2.6, Math.min(26, (Mixed.MOVEMENT_CLEARANCE || 3.2) * z));
    for (const cp of pad.conflictPts) {
      const [sx, sy] = screen(cp.x, cp.y);
      ctx.beginPath();
      ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
      ctx.fillStyle = selected ? "rgba(236,166,54,.26)" : "rgba(236,166,54,.17)";
      ctx.fill();
      ctx.strokeStyle = "rgba(164,112,26,.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (selected) {
      // Outline the junction area.
      const node = simulation.nodes.get(pad.nodeId);
      let radius = 0;
      for (const c of pad.connectors) for (const p of c.pts) radius = Math.max(radius, Math.hypot(p.x - node.x, p.y - node.y));
      radius = (radius + 2) * z + 5;
      const [nx, ny] = screen(node.x, node.y);
      ctx.beginPath();
      ctx.arc(nx, ny, Math.max(12, radius), 0, Math.PI * 2);
      ctx.strokeStyle = "#0d726d";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function vDrawNodeHandles(selectedNode) {
  for (const n of scenario.nodes) {
    const [x, y] = screen(n.x, n.y);
    const real = vIsRealJunction(n.id);
    const selected = selectedNode === n.id;
    ctx.save();
    if (selected) {
      ctx.beginPath();
      ctx.arc(x, y, real ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(13,114,109,.16)";
      ctx.fill();
      ctx.strokeStyle = "#0d726d";
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    if (real) {
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = selected ? "#0d726d" : "#f7fafb";
      ctx.fill();
      ctx.strokeStyle = selected ? "#074743" : "#22384a";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.rect(x - 2.8, y - 2.8, 5.6, 5.6);
      ctx.fillStyle = selected ? "#0d726d" : "#eef2f5";
      ctx.fill();
      ctx.strokeStyle = selected ? "#074743" : "#3a5063";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    if (real || selected) {
      const label = n.id;
      ctx.font = (selected ? "700 " : "600 ") + "10px 'Segoe UI', Arial, sans-serif";
      const tw = ctx.measureText(label).width;
      const lx = x + 8, ly = y + 9;
      ctx.fillStyle = selected ? "rgba(13,114,109,.92)" : "rgba(247,250,251,.86)";
      vRoundRectPath(lx - 3, ly - 9, tw + 6, 12, 2);
      ctx.fill();
      ctx.fillStyle = selected ? "#ffffff" : "#2a4154";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx, ly - 2.5);
    }
    ctx.restore();
  }
}

function vDrawObstacle(o, z, selected, speedMode) {
  const [x, y] = screen(o.x, o.y);
  const l = o.type.length * z, w = o.type.width * z;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(o.h);
  // Halo for visibility on asphalt
  ctx.fillStyle = "rgba(20,30,38,.35)";
  vRoundRectPath(-l / 2 - 1.5, -w / 2 - 1.5, l + 3, w + 3, 2);
  ctx.fill();
  vRoundRectPath(-l / 2, -w / 2, l, w, Math.min(2.5, w * 0.20));
  ctx.fillStyle = "#e5742c";
  ctx.fill();
  ctx.strokeStyle = selected ? "#0b6d68" : "#7c3a10";
  ctx.lineWidth = selected ? 2.2 : 1.3;
  ctx.stroke();
  // Hazard stripes clipped to the footprint
  ctx.save();
  vRoundRectPath(-l / 2, -w / 2, l, w, Math.min(2.5, w * 0.20));
  ctx.clip();
  ctx.strokeStyle = "rgba(255,236,205,.75)";
  ctx.lineWidth = Math.max(1.2, Math.min(3.2, w * 0.18));
  const gap = Math.max(5, Math.min(11, l * 0.16));
  for (let sx = -l / 2 - w - gap; sx < l / 2 + gap; sx += gap) {
    ctx.beginPath();
    ctx.moveTo(sx, w / 2);
    ctx.lineTo(sx + w, -w / 2);
    ctx.stroke();
  }
  ctx.restore();
  if (selected) {
    ctx.strokeStyle = "#0b6d68";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    vRoundRectPath(-l / 2 - 4, -w / 2 - 4, l + 8, w + 8, 3);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  // Label in screen space for larger obstacles
  if (Math.max(l, w) >= 26) {
    ctx.save();
    ctx.font = "600 10px 'Segoe UI', Arial, sans-serif";
    const tw = ctx.measureText("Obstacle").width;
    const lx = x - tw / 2 - 4, ly = y - w / 2 - 19;
    ctx.fillStyle = "rgba(247,250,251,.9)";
    vRoundRectPath(lx, ly, tw + 8, 14, 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(124,58,16,.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#6e3310";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Obstacle", lx + 4, ly + 7.5);
    ctx.restore();
  }
}

/* ============================ Vehicle silhouettes ============================ */
/* Draws inside local screen-space coordinates where +x is the heading and sizes derive
   from the vehicle's physical length and width scaled by the current zoom. */
function vVehicleShape(kind, l, w, p) {
  const X = l / 2, Y = w / 2;
  const o = Math.max(0.7, Math.min(1.35, w * 0.085));
  const small = Math.min(0.75, Math.max(0.25, w * 0.08));
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = o;
  ctx.strokeStyle = p.line;
  const rr = (x, y, ww, hh, r, fill, stroke = true) => {
    vRoundRectPath(x, y, ww, hh, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = p.line; ctx.lineWidth = o; ctx.stroke(); }
  };
  const glass = (x, y, ww, hh, r) => { vRoundRectPath(x, y, ww, hh, r); ctx.fillStyle = p.glass; ctx.fill(); };
  const wheel = (x, y, ww, hh) => { vRoundRectPath(x, y, ww, hh, Math.min(ww, hh) * 0.4); ctx.fillStyle = "#16212a"; ctx.fill(); };
  const mirrors = (mx) => {
    ctx.fillStyle = p.dark;
    const mw = Math.max(1.2, l * 0.036), mh = Math.max(0.9, w * 0.10);
    ctx.fillRect(mx, -Y - mh * 0.75, mw, mh);
    ctx.fillRect(mx, Y - mh * 0.25, mw, mh);
  };
  const car = (roofRear, roofFront, opts = {}) => {
    const wr = opts.wheel ? opts.wheel : l * 0.15;
    if (w >= 5.5) {
      wheel(X - l * 0.34, -Y - w * 0.03, wr, w * 0.075);
      wheel(X - l * 0.34, Y - w * 0.045, wr, w * 0.075);
      wheel(-X + l * 0.19, -Y - w * 0.03, wr, w * 0.075);
      wheel(-X + l * 0.19, Y - w * 0.045, wr, w * 0.075);
    }
    rr(-X, -Y, l, w, opts.radius ?? w * 0.30, p.fill);
    // Bonnet and boot crease (subtle)
    ctx.strokeStyle = "rgba(20,35,48,.28)";
    ctx.lineWidth = Math.max(0.6, o * 0.6);
    ctx.beginPath();
    ctx.moveTo(roofFront * l + l * 0.16, -Y * 0.62); ctx.lineTo(X - l * 0.06, -Y * 0.56);
    ctx.moveTo(roofFront * l + l * 0.16, Y * 0.62); ctx.lineTo(X - l * 0.06, Y * 0.56);
    ctx.stroke();
    // Roof
    rr(roofRear * l, -w * 0.35, (roofFront - roofRear) * l, w * 0.70, w * 0.19, opts.roof || p.light);
    // Windscreen and rear window
    glass(roofFront * l, -w * 0.32, (opts.windshield ?? 0.14) * l, w * 0.64, w * 0.12);
    glass((roofRear - (opts.rearGlass ?? 0.10)) * l, -w * 0.30, (opts.rearGlass ?? 0.10) * l, w * 0.60, w * 0.11);
    // Side glazing
    ctx.fillStyle = p.glass;
    const sw = Math.max(0.8, w * 0.065);
    const sx = (roofRear + 0.035) * l, sl = Math.max(1, (roofFront - roofRear - 0.07) * l);
    ctx.fillRect(sx, -w * 0.485, sl, sw);
    ctx.fillRect(sx, w * 0.485 - sw, sl, sw);
    // Door pillars
    ctx.fillStyle = p.light;
    ctx.fillRect((roofRear + (roofFront - roofRear) * 0.48) * l, -w * 0.49, Math.max(0.7, l * 0.018), sw);
    ctx.fillRect((roofRear + (roofFront - roofRear) * 0.48) * l, w * 0.49 - sw, Math.max(0.7, l * 0.018), sw);
    if (opts.rails) {
      ctx.strokeStyle = p.dark;
      ctx.lineWidth = Math.max(0.7, o * 0.8);
      ctx.beginPath();
      ctx.moveTo((roofRear + 0.05) * l, -w * 0.26); ctx.lineTo((roofFront - 0.04) * l, -w * 0.26);
      ctx.moveTo((roofRear + 0.05) * l, w * 0.26); ctx.lineTo((roofFront - 0.04) * l, w * 0.26);
      ctx.stroke();
    }
    mirrors((roofFront + (opts.windshield ?? 0.14) * 0.32) * l);
    // Headlights and tail lights
    ctx.fillStyle = "#fff2bd";
    const hw = Math.max(0.9, l * 0.022), hh = Math.max(0.8, w * 0.16);
    ctx.fillRect(X - hw, -Y + w * 0.10, hw, hh);
    ctx.fillRect(X - hw, Y - w * 0.10 - hh, hw, hh);
    ctx.fillStyle = "#c9413a";
    ctx.fillRect(-X + l * 0.004, -Y + w * 0.12, hw, hh * 0.85);
    ctx.fillRect(-X + l * 0.004, Y - w * 0.12 - hh * 0.85, hw, hh * 0.85);
  };

  if (kind === 0) {
    // Bicycle: two thin wheels, frame, rider shoulders and helmet, handlebar.
    const r = Math.max(1.1, w * 0.40);
    ctx.strokeStyle = "#18232c";
    ctx.lineWidth = Math.max(0.9, w * 0.12);
    ctx.beginPath(); ctx.arc(X - r * 1.05, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(-X + r * 1.05, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = p.fill;
    ctx.lineWidth = Math.max(1.2, w * 0.20);
    ctx.beginPath(); ctx.moveTo(-X + r * 1.05, 0); ctx.lineTo(X - r * 1.05, 0); ctx.stroke();
    ctx.fillStyle = p.light; ctx.strokeStyle = p.line; ctx.lineWidth = Math.max(0.6, o * 0.8);
    ctx.beginPath(); ctx.ellipse(-l * 0.05, 0, l * 0.13, w * 0.46, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#1f3345";
    ctx.beginPath(); ctx.arc(l * 0.02, 0, Math.max(0.8, w * 0.23), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#16212a"; ctx.lineWidth = Math.max(0.8, w * 0.10);
    ctx.beginPath(); ctx.moveTo(X - l * 0.15, -w * 0.42); ctx.lineTo(X - l * 0.15, w * 0.42); ctx.stroke();
  } else if (kind === 1) {
    // Motorcycle: wheels, tapered body, rider shoulders and helmet, handlebar.
    wheel(X - l * 0.17, -w * 0.20, l * 0.16, w * 0.40);
    wheel(-X + l * 0.02, -w * 0.22, l * 0.17, w * 0.44);
    rr(-X + l * 0.09, -w * 0.30, l * 0.57, w * 0.60, w * 0.30, p.fill);
    rr(X - l * 0.27, -w * 0.36, l * 0.20, w * 0.72, w * 0.28, p.light);
    glass(X - l * 0.12, -w * 0.22, l * 0.035, w * 0.44, w * 0.12);
    rr(-l * 0.17, -w * 0.47, l * 0.22, w * 0.94, w * 0.30, p.dark);
    ctx.beginPath(); ctx.arc(l * 0.055, 0, Math.max(0.9, w * 0.24), 0, Math.PI * 2); ctx.fillStyle = p.line; ctx.fill();
    ctx.strokeStyle = "#16212a"; ctx.lineWidth = Math.max(1, w * 0.09);
    ctx.beginPath(); ctx.moveTo(X - l * 0.16, -w * 0.50); ctx.lineTo(X - l * 0.16, w * 0.50); ctx.stroke();
  } else if (kind === 2) {
    // Auto-rickshaw: rounded body, dark canopy, single front wheel, two rear wheels.
    wheel(X - l * 0.05, -w * 0.10, l * 0.09, w * 0.20);
    wheel(-X + l * 0.0, -Y - w * 0.035, l * 0.17, w * 0.12);
    wheel(-X + l * 0.0, Y - w * 0.085, l * 0.17, w * 0.12);
    rr(-X, -Y, l, w, w * 0.32, p.fill);
    // Front hood crease
    ctx.strokeStyle = "rgba(30,40,50,.35)"; ctx.lineWidth = Math.max(0.7, o * 0.7);
    ctx.beginPath(); ctx.moveTo(l * 0.30, -w * 0.25); ctx.lineTo(l * 0.42, 0); ctx.lineTo(l * 0.30, w * 0.25); ctx.stroke();
    // Dark canopy
    rr(-l * 0.31, -w * 0.39, l * 0.47, w * 0.78, w * 0.20, "#2c3c49");
    // Roof highlight
    ctx.strokeStyle = "rgba(255,255,255,.14)"; ctx.lineWidth = Math.max(0.7, o * 0.8);
    vRoundRectPath(-l * 0.26, -w * 0.30, l * 0.37, w * 0.60, w * 0.14); ctx.stroke();
    // Windscreen, rear glass
    glass(l * 0.19, -w * 0.33, l * 0.11, w * 0.66, w * 0.12);
    glass(-l * 0.415, -w * 0.29, l * 0.055, w * 0.58, w * 0.08);
    // Headlamp
    ctx.beginPath(); ctx.arc(X - l * 0.055, 0, Math.max(0.9, w * 0.11), 0, Math.PI * 2); ctx.fillStyle = "#fff3c4"; ctx.fill();
    mirrors(l * 0.22);
  } else if (kind === 3) {
    car(-0.335, 0.105, { windshield: 0.155, rearGlass: 0.055, radius: w * 0.32 });
  } else if (kind === 4) {
    car(-0.225, 0.10, { windshield: 0.15, rearGlass: 0.115, radius: w * 0.34 });
  } else if (kind === 5) {
    car(-0.32, 0.145, { windshield: 0.115, rearGlass: 0.06, radius: w * 0.22, rails: true });
  } else if (kind === 6) {
    // LCV: cab at the front, separate box cargo body behind.
    const wr = l * 0.115;
    wheel(X - l * 0.25, -Y - w * 0.03, wr, w * 0.075); wheel(X - l * 0.25, Y - w * 0.045, wr, w * 0.075);
    wheel(-X + l * 0.16, -Y - w * 0.03, wr, w * 0.075); wheel(-X + l * 0.16, Y - w * 0.045, wr, w * 0.075);
    rr(-X, -Y, l, w, w * 0.18, p.fill);
    // Cargo box
    rr(-X + l * 0.02, -w * 0.455, l * 0.625, w * 0.91, w * 0.06, "#e7e2d7");
    ctx.strokeStyle = "rgba(30,45,60,.30)"; ctx.lineWidth = Math.max(0.6, o * 0.65);
    for (let k = 1; k <= 4; k++) {
      const rx = -X + l * (0.02 + 0.625 * k / 5);
      ctx.beginPath(); ctx.moveTo(rx, -w * 0.42); ctx.lineTo(rx, w * 0.42); ctx.stroke();
    }
    // Cab roof and windscreen
    rr(l * 0.105, -w * 0.37, l * 0.19, w * 0.74, w * 0.14, p.light);
    glass(l * 0.265, -w * 0.33, l * 0.085, w * 0.66, w * 0.10);
    mirrors(l * 0.31);
    ctx.fillStyle = "#fff2bd";
    ctx.fillRect(X - Math.max(1, l * 0.02), -Y + w * 0.12, Math.max(1, l * 0.02), w * 0.15);
    ctx.fillRect(X - Math.max(1, l * 0.02), Y - w * 0.12 - w * 0.15, Math.max(1, l * 0.02), w * 0.15);
  } else if (kind === 7) {
    // Bus: long body, roof panel, side glazing bands, windscreen, roof hatches and stripe.
    wheel(X - l * 0.28, -Y, l * 0.15, w * 0.10); wheel(X - l * 0.28, Y - w * 0.10, l * 0.15, w * 0.10);
    wheel(-X + l * 0.12, -Y, l * 0.15, w * 0.10); wheel(-X + l * 0.12, Y - w * 0.10, l * 0.15, w * 0.10);
    rr(-X, -Y, l, w, w * 0.16, p.fill);
    ctx.fillStyle = p.glass;
    const sw = Math.max(1, w * 0.075);
    ctx.fillRect(-l * 0.40, -w * 0.475, l * 0.77, sw);
    ctx.fillRect(-l * 0.40, w * 0.475 - sw, l * 0.77, sw);
    rr(-l * 0.435, -w * 0.38, l * 0.86, w * 0.76, w * 0.10, p.light, false);
    ctx.strokeStyle = "rgba(30,45,60,.30)"; ctx.lineWidth = Math.max(0.6, o * 0.7);
    vRoundRectPath(-l * 0.435, -w * 0.38, l * 0.86, w * 0.76, w * 0.10); ctx.stroke();
    // Windscreen and rear window
    glass(X - l * 0.075, -w * 0.39, l * 0.058, w * 0.78, w * 0.10);
    ctx.fillStyle = p.glass; ctx.fillRect(-X + l * 0.014, -w * 0.32, l * 0.024, w * 0.64);
    // Roof hatches and centre stripe
    ctx.fillStyle = p.dark;
    vRoundRectPath(-l * 0.20, -w * 0.15, l * 0.105, w * 0.30, w * 0.06); ctx.fill();
    vRoundRectPath(l * 0.06, -w * 0.15, l * 0.105, w * 0.30, w * 0.06); ctx.fill();
    ctx.fillStyle = "rgba(35,96,112,.55)";
    ctx.fillRect(-l * 0.02, -w * 0.365, Math.max(1, l * 0.012), w * 0.73);
    mirrors(l * 0.45);
    ctx.fillStyle = "#fff2bd";
    ctx.fillRect(X - Math.max(1, l * 0.014), -Y + w * 0.12, Math.max(1, l * 0.014), w * 0.14);
    ctx.fillRect(X - Math.max(1, l * 0.014), Y - w * 0.12 - w * 0.14, Math.max(1, l * 0.014), w * 0.14);
  } else {
    // Truck: cab at the front, long ribbed cargo body.
    wheel(X - l * 0.18, -Y - w * 0.01, l * 0.11, w * 0.08); wheel(X - l * 0.18, Y - w * 0.07, l * 0.11, w * 0.08);
    wheel(-X + l * 0.10, -Y - w * 0.01, l * 0.11, w * 0.08); wheel(-X + l * 0.10, Y - w * 0.07, l * 0.11, w * 0.08);
    rr(-X, -Y, l, w, w * 0.14, p.fill);
    // Cargo body
    rr(-X + l * 0.015, -w * 0.47, l * 0.72, w * 0.94, w * 0.06, "#d8d4ca");
    ctx.strokeStyle = "rgba(30,45,60,.32)"; ctx.lineWidth = Math.max(0.6, o * 0.65);
    for (let k = 1; k <= 6; k++) {
      const rx = -X + l * (0.015 + 0.72 * k / 7);
      ctx.beginPath(); ctx.moveTo(rx, -w * 0.43); ctx.lineTo(rx, w * 0.43); ctx.stroke();
    }
    // Cab roof and windscreen
    rr(l * 0.245, -w * 0.40, l * 0.16, w * 0.80, w * 0.14, p.light);
    glass(l * 0.405, -w * 0.36, l * 0.05, w * 0.72, w * 0.09);
    // Exhaust / air deflector detail
    ctx.fillStyle = p.dark;
    ctx.fillRect(l * 0.20, -w * 0.10, l * 0.03, w * 0.20);
    mirrors(l * 0.40);
    ctx.fillStyle = "#fff2bd";
    ctx.fillRect(X - Math.max(1, l * 0.018), -Y + w * 0.12, Math.max(1, l * 0.018), w * 0.15);
    ctx.fillRect(X - Math.max(1, l * 0.018), Y - w * 0.12 - w * 0.15, Math.max(1, l * 0.018), w * 0.15);
  }
}

function vDrawVehicle(v, z, speedMode, selected, enabled) {
  const [x, y] = screen(v.x, v.y);
  const l = v.type.length * z, w = v.type.width * z;
  const paint = vPaintFor(v, speedMode);
  if (enabled.trails && v.trail && v.trail.length > 1) {
    ctx.beginPath();
    for (let i = 0; i < v.trail.length; i++) {
      const [sx, sy] = screen(v.trail[i][0], v.trail[i][1]);
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    }
    ctx.strokeStyle = paint.fill;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 1;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (selected) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(7, Math.hypot(l, w) / 2 + 4), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(13,114,109,.20)";
    ctx.fill();
    ctx.strokeStyle = "#0d726d";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(v.h);
  if (w < 1.25 || l < 2.6) {
    // Too small for a silhouette: draw the physical footprint with an outline.
    ctx.fillStyle = paint.fill;
    ctx.fillRect(-l / 2, -w / 2, l, w);
    if (selected) { ctx.strokeStyle = "#0d726d"; ctx.lineWidth = 1.2; ctx.strokeRect(-l / 2 - 1.5, -w / 2 - 1.5, l + 3, w + 3); }
  } else if (w < 3.6 || l < 9) {
    // Compact footprint: body plus glass band where the size permits.
    vRoundRectPath(-l / 2, -w / 2, l, w, Math.min(w * 0.30, l * 0.12));
    ctx.fillStyle = paint.fill;
    ctx.fill();
    ctx.strokeStyle = paint.line;
    ctx.lineWidth = Math.max(0.6, Math.min(0.9, w * 0.14));
    ctx.stroke();
    if (l >= 6 && w >= 1.6) {
      const cabin = v.kind === 7 || v.kind === 8 ? 0.28 : v.kind >= 6 ? 0.16 : 0.24;
      ctx.fillStyle = paint.glass;
      if (v.kind === 7 || v.kind === 8) ctx.fillRect(l * 0.20, -w * 0.36, l * 0.16, w * 0.72);
      else ctx.fillRect(-l * cabin / 2 + l * 0.04, -w * 0.34, l * cabin, w * 0.68);
    }
  } else {
    vVehicleShape(v.kind, l, w, paint);
    if (selected) {
      vRoundRectPath(-l / 2 - 3, -w / 2 - 3, l + 6, w + 6, 3);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = "#0d726d";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  if (enabled.heading) {
    ctx.strokeStyle = "rgba(12,26,38,.72)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.min(l / 2, 3), 0);
    ctx.lineTo(Math.max(l / 2 * 0.62, l / 2 - 2) + 3, 0);
    ctx.stroke();
  }
  if (enabled.gaps) {
    ctx.strokeStyle = "rgba(255,255,255,.62)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(-l / 2, -w / 2 - v.type.side * z, l + v.type.gap * z, w + 2 * v.type.side * z);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/* ============================ Main network draw ============================ */
function drawNetwork() {
  const z = camera.scale;
  const enabled = (id) => { const el = byId(id); return !!(el && el.checked); };
  const layers = { trails: enabled("trails"), heading: enabled("heading"), gaps: enabled("gaps"), speedColor: enabled("speedColor") };
  const visuals = vJunctionVisuals();
  const selType = selection?.type, selId = selection?.id;

  // 1. Junction pavement bands (always drawn: they are part of the modelled carriageway).
  vDrawJunctionPads(visuals);
  // 2. Medians between opposing carriageways.
  vDrawMedians();

  // 3. Road surfaces and markings.
  for (const r of simulation.roads.values()) {
    const selected = selType === "road" && selId === r.id;
    roadShape(r);
    let fill = "#3c444c";
    if (enabled("heat") && r.items.length) {
      const ratio = r.items.filter((v) => v.speed < 1).length / Math.max(1, r.items.length);
      if (ratio > 0) fill = "hsl(" + Math.round(42 - 38 * ratio) + " " + Math.round(24 + 26 * ratio) + "% " + Math.round(27 + 3 * ratio) + "%)";
    }
    ctx.fillStyle = fill;
    ctx.fill();
    // Kerb / carriageway boundary
    if (selected) {
      ctx.strokeStyle = "#14a092";
      ctx.lineWidth = 2.6;
      ctx.lineJoin = "round";
      ctx.stroke();
    } else {
      ctx.strokeStyle = "#aab6be";
      ctx.lineWidth = 1.2;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    vDrawRoadMarkings(r, z, selected);
    vDrawStopLine(r, z);
  }

  // 4. Junction overlays: connectors, conflict zones, selection ring.
  if (enabled("zones") || selType === "node") vDrawJunctionOverlay(visuals, z, selType === "node" ? selId : undefined);

  // 5. Road names and optional occupancy labels.
  for (const r of simulation.roads.values()) vDrawRoadLabel(r, z, selType === "road" && selId === r.id, enabled("area"));

  // 6. Signal heads.
  for (const r of simulation.roads.values()) {
    const aspect = simulation.signal(r);
    if (aspect) vDrawSignalHead(r, aspect, z);
  }

  // 7. Node handles and labels.
  vDrawNodeHandles(selType === "node" ? selId : undefined);

  // 8. Obstacles.
  simulation.obstacles.forEach((o, i) => {
    if (selType === "vehicle") return;
    vDrawObstacle(o, z, selType === "obstacle" && selId === i, layers.speedColor);
  });

  // 9. Vehicles (trails first, selected vehicle last).
  const vehicles = [...simulation.vehicles.values()];
  if (layers.trails) {
    for (const v of vehicles) {
      if (v.trail && v.trail.length > 1) {
        ctx.beginPath();
        for (let i = 0; i < v.trail.length; i++) {
          const [sx, sy] = screen(v.trail[i][0], v.trail[i][1]);
          if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
        }
        ctx.strokeStyle = vPaintFor(v, layers.speedColor).fill;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1;
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }
  let selectedVehicle;
  for (const v of vehicles) {
    const sel = selType === "vehicle" && selId === v.id;
    if (sel) { selectedVehicle = v; continue; }
    vDrawVehicle(v, z, layers.speedColor, false, { ...layers, trails: false });
  }
  if (selectedVehicle) vDrawVehicle(selectedVehicle, z, layers.speedColor, true, { ...layers, trails: false });

  // 10. Road-drawing anchor marker.
  if (anchor) {
    const [ax, ay] = screen(anchor.x, anchor.y);
    ctx.save();
    ctx.strokeStyle = "#0d726d";
    ctx.fillStyle = "rgba(13,114,109,.18)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ax, ay, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax - 10, ay); ctx.lineTo(ax + 10, ay); ctx.moveTo(ax, ay - 10); ctx.lineTo(ax, ay + 10); ctx.stroke();
    ctx.restore();
  }

  // 11. Empty-network hint.
  if (!scenario.roads.length) {
    ctx.save();
    ctx.fillStyle = "#4f6476";
    ctx.font = "600 14px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(scenario.nodes.length ? "No roads yet — choose Draw road and click two points, or attach roads to existing junctions." : "Empty network — choose Draw road in the toolbar, or open the Scenario library.", width / 2, height / 2);
    ctx.restore();
  }
}

function nearestRoad(x, y) {
  let best, dist = Infinity;
  for (const r of simulation.roads.values()) {
    for (let i = 0; i < 80; i++) {
      const [ax, ay] = roadScreen(r, r.length * i / 80), [bx, by] = roadScreen(r, r.length * (i + 1) / 80);
      const dx = bx - ax, dy = by - ay;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const delta = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      const s = r.length * (i + t) / 80;
      if (delta < dist && delta < Math.max(9, r.at(s).w * camera.scale / 2)) {
        dist = delta;
        best = { id: r.id, s, d: ((y - ay) * dx - (x - ax) * dy) / Math.hypot(dx, dy) / camera.scale };
      }
    }
  }
  return best;
}

/* ============================ Inspector forms ============================ */
function fleetForm() {
  const index = selection.id;
  const t = scenario.fleet[index];
  const panel = byId("properties");
  const form = make("form");
  form.setAttribute("autocomplete", "off");

  // Preset picker: copies built-in values of another class into this form (saved only on Apply).
  const presetLabel = make("label", "Load built-in values from class");
  const preset = make("select", "", { name: "preset", title: "Copies the built-in values of the chosen class into this form. Choose Apply to save them to " + t.name + "." });
  Mixed.fleet.forEach((row, k) => preset.append(make("option", row.name, { value: String(k) })));
  preset.value = String(index);
  presetLabel.append(preset);

  const grid = make("div", "", { class: "form-grid" });
  const inputs = {};
  for (const [key, [label, min, max]] of Object.entries(Mixed.fields)) {
    const wrap = field(label, key, t[key], { type: "number", min, max, step: "any", required: "" });
    inputs[key] = wrap.querySelector("input");
    grid.append(wrap);
  }
  preset.addEventListener("change", () => {
    const source = Mixed.fleet[Number(preset.value)];
    if (!source) return;
    for (const key of Object.keys(Mixed.fields)) inputs[key].value = source[key];
    status("Loaded " + source.name + " built-in values into the form. Choose Apply to store them on " + t.name + ".", "info");
  });

  const actions = make("div", "", { class: "form-actions" });
  const apply = make("button", "Apply", { type: "submit", class: "btn primary" });
  actions.append(apply);
  const note = make("p", "Dimensions and behaviour parameters apply to every " + t.name + " on every route. Variation % randomises each vehicle around these values. The engine validates every range; emergency braking must be at least comfort braking.", { class: "note" });
  form.append(presetLabel, grid, actions, note);
  form.addEventListener("submit", safe((e) => {
    e.preventDefault();
    const values = {};
    for (const key of Object.keys(Mixed.fields)) values[key] = Number(inputs[key].value);
    change((draft) => {
      Object.assign(draft.fleet[index], values);
    }, t.name + " class updated. Run reset.");
  }));
  for (const element of form.elements) element.disabled = mode === "running";
  panel.append(form);
}

function obstacleForm() {
  const index = selection.id;
  const o = scenario.obstacles[index];
  const panel = byId("properties");
  panel.append(make("p", "Obstacle " + (index + 1) + " on " + o.road + ". It blocks its swept footprint; vehicles must pass beside it within the road boundary.", { class: "note" }));
  const form = submitForm([
    field("Position along road s (m)", "s", o.s, { type: "number", min: 0, max: 20000, step: "any", required: "" }),
    field("Lateral offset d (m)", "d", o.d, { type: "number", min: -20, max: 20, step: "any", required: "" }),
    field("Length (m)", "length", o.length, { type: "number", min: 0.5, max: 20, step: "any", required: "" }),
    field("Width (m)", "width", o.width, { type: "number", min: 0.2, max: 6, step: "any", required: "" })
  ], (data) => {
    const values = {};
    for (const key of ["s", "d", "length", "width"]) values[key] = Number(data.get(key));
    change((draft) => {
      Object.assign(draft.obstacles[index], values);
    }, "Obstacle updated. Run reset.");
  }, [["Remove obstacle", async () => {
    const ok = await askConfirm({
      title: "Remove obstacle",
      message: "Remove obstacle " + (index + 1) + " from " + o.road + "? This cannot be undone after the scenario resets.",
      confirmLabel: "Remove obstacle"
    });
    if (!ok) return;
    change((draft) => {
      draft.obstacles = draft.obstacles.filter((_, k) => k !== index);
    }, "Obstacle removed. Run reset.");
    select();
  }]]);
  panel.append(form);
}

/* ============================ Analytics helpers ============================ */
const V_SPEED_BINS = ["0–10", "10–20", "20–30", "30–40", "40+"];
const V_LATERAL_BINS = ["L1", "L2", "L3", "L4", "L5"];
const V_LATERAL_TITLES = ["Left edge fifth", "Left fifth", "Centre fifth", "Right fifth", "Right edge fifth"];

function vHist(host, counts, labels, titles) {
  if (!host) return;
  const peak = Math.max(1, ...counts);
  host.replaceChildren(...counts.map((n, i) => {
    const col = make("div", "", { class: "hist-col", title: titles[i] + ": " + n + " vehicle" + (n === 1 ? "" : "s") });
    const bar = make("div", "", { class: "hist-bar" });
    bar.style.height = Math.max(1, Math.round(36 * n / peak)) + "px";
    col.append(make("span", n, { class: "hist-v" }), bar, make("span", labels[i], { class: "hist-x" }));
    return col;
  }));
}

/* Refreshes the heavier analytics panels: class table, distributions and demand summary.
   Live scalar metrics and KPIs are updated by updateMetrics() in app.js. */
function analysis() {
  const m = currentMetrics();
  const body = byId("classes");
  if (body) {
    body.replaceChildren(...(m.classes || []).map((c, k) => {
      const tr = make("tr");
      const name = make("td");
      const chip = make("span", "", { class: "chip" });
      chip.style.background = Mixed.colors[k];
      name.append(chip, document.createTextNode(c.name));
      const speed = c.meanSpeed == null ? "—" : c.meanSpeed.toFixed(1);
      const delay = c.meanDelay == null ? "—" : c.meanDelay.toFixed(1);
      const lat = c.meanLateral == null ? "—" : (c.meanLateral >= 0 ? "+" : "") + c.meanLateral.toFixed(2);
      tr.append(name, make("td", c.entered), make("td", c.exits), make("td", c.active), make("td", speed), make("td", delay), make("td", lat));
      return tr;
    }));
  }
  const speedCounts = [0, 1, 2, 3, 4].map((i) => m["speedBin" + i] || 0);
  const lateralCounts = [0, 1, 2, 3, 4].map((i) => m["lateralBin" + i] || 0);
  const bins = byId("bins");
  if (bins) {
    bins.textContent = "Speed bins (km/h): " + speedCounts.map((n, i) => V_SPEED_BINS[i] + " = " + n).join(" · ")
      + "  |  Lateral position (left → right fifths): " + lateralCounts.join(" · ");
  }
  vHist(byId("histSpeed"), speedCounts, V_SPEED_BINS, V_SPEED_BINS.map((l) => "Speed " + l + " km/h"));
  vHist(byId("histLateral"), lateralCounts, V_LATERAL_BINS, V_LATERAL_TITLES);

  // Traffic demand summary in the Network Explorer.
  const scheduled = scenario.routes.reduce((a, r) => a + (Number(r.rate) || 0), 0);
  const set = (id, text) => { const el = byId(id); if (el) el.textContent = text; };
  set("demandScheduled", Math.round(scheduled).toLocaleString("en-US") + " veh/h");
  set("demandGenerated", String(m.demand));
  set("demandEntered", String(m.admitted));
  set("demandPending", String(m.pending));
}

/* ============================ Comparison workspace ============================ */
const V_COMPARE_ROWS = [
  { label: "Completed trips", key: "completed", unit: "", digits: 0 },
  { label: "Entered network", key: "admitted", unit: "", digits: 0 },
  { label: "Waiting to enter", key: "pending", unit: "", digits: 0 },
  { label: "Peak stopped vehicles", key: "maxQueue", unit: "", digits: 0 },
  { label: "Peak queue length", key: "queueM", unit: " m", digits: 1 },
  { label: "Mean free-flow delay", key: "delay", unit: " s", digits: 1 },
  { label: "Mean travel time", key: "travel", unit: " s", digits: 1 },
  { label: "Mean stopped time", key: "waiting", unit: " s", digits: 1 },
  { label: "Mean active speed", key: "speed", unit: " km/h", digits: 1 },
  { label: "Time-mean speed", key: "timeMeanSpeed", unit: " km/h", digits: 1 },
  { label: "Exit rate since start", key: "throughput", unit: " veh/h", digits: 1 },
  { label: "Entry volume", key: "volume", unit: " veh/h", digits: 1 },
  { label: "Mean spacing", key: "space", unit: " m", digits: 1 },
  { label: "Minimum TTC", key: "ttc", unit: " s", digits: 2, noPercent: true },
  { label: "Lateral spread (SD)", key: "lateralSd", unit: " m", digits: 2, noPercent: true },
  { label: "Junction crossings", key: "crossings", unit: "", digits: 0 },
  { label: "Collision-guard fallbacks", key: "guards", unit: "", digits: 0 }
];

const V_COMPARE_CHARTS = [
  { label: "Throughput", unit: " veh/h", digits: 1, key: "throughput", note: "Completed trips per hour of simulated time" },
  { label: "Travel time", unit: " s", digits: 1, key: "travel", note: "Mean travel time of completed trips" },
  { label: "Delay", unit: " s", digits: 1, key: "delay", note: "Mean free-flow delay per completed trip" },
  { label: "Queue length", unit: " m", digits: 1, key: "queueM", note: "Longest contiguous stopped queue observed" },
  { label: "Average speed", unit: " km/h", digits: 1, key: "speed", note: "Mean speed of vehicles on the network at the end of the run" },
  { label: "Road-space utilisation", unit: " %", digits: 1, key: "occupancy", note: "Share of carriageway area occupied at the end of the run" }
];

function vIsNum(value) {
  return value !== null && value !== undefined && Number.isFinite(value);
}
function vFmt(value, digits, unit = "") {
  if (!vIsNum(value)) return "—";
  return (digits ? value.toFixed(digits) : String(Math.round(value))) + unit;
}
function vDiff(a, b, digits, unit = "") {
  if (!vIsNum(a) || !vIsNum(b)) return "—";
  const d = b - a;
  const abs = digits ? Math.abs(d).toFixed(digits) : String(Math.abs(Math.round(d)));
  const zero = Number(abs) === 0;
  return (zero ? "" : d > 0 ? "+" : "-") + abs + unit;
}
function vPct(a, b, row) {
  if (row && row.noPercent) return "n/a";
  if (!vIsNum(a) || !vIsNum(b) || a === 0) return "—";
  const p = (b - a) / a * 100;
  const abs = Math.abs(p).toFixed(1);
  return (Number(abs) === 0 ? "" : p > 0 ? "+" : "-") + abs + "%";
}

function vCompareConfig(host, base, lane) {
  if (!host) return;
  let junctions = 0;
  if (lane && lane.junctions) {
    for (const j of lane.junctions.values()) {
      if ((j.incoming ? j.incoming.length : 0) + (j.outgoing ? j.outgoing.length : 0) >= 3) junctions++;
    }
  }
  const demand = base.routes.reduce((a, r) => a + (Number(r.rate) || 0), 0);
  const cells = [
    ["Scenario", base.name],
    ["Modes compared", "Lane-based vs non-lane-based"],
    ["Duration", base.duration + " s"],
    ["Random seed", String(base.seed)],
    ["Roads", String(base.roads.length)],
    ["Junctions (3+ arms)", String(junctions)],
    ["Routes / scheduled demand", base.routes.length + " · " + Math.round(demand).toLocaleString("en-US") + " veh/h"],
    ["Signals", String(base.signals.length)],
    ["Obstacles", String(base.obstacles.length)],
    ["Vehicle classes", base.fleet.length + " (identical dimensions)"],
    ["Arrival schedule", "Identical stream timing and RNG seed"],
    ["Only difference", "Lateral freedom"]
  ];
  host.replaceChildren(...cells.map(([label, value]) => {
    const cell = make("div", "", { class: "config-cell", title: label + ": " + value });
    cell.append(make("span", label), make("b", value));
    return cell;
  }));
}

function vCompareCharts(host, laneM, mixedM) {
  if (!host) return;
  host.replaceChildren(...V_COMPARE_CHARTS.map((spec) => {
    const a = laneM[spec.key], b = mixedM[spec.key];
    const card = make("div", "", { class: "cmp-chart", title: spec.note });
    const head = make("h4");
    head.append(document.createTextNode(spec.label + " "), make("small", spec.unit.trim()));
    card.append(head);
    const peak = Math.max(0, vIsNum(a) ? a : 0, vIsNum(b) ? b : 0);
    for (const [label, cls, value] of [["Lane-based", "lane", a], ["Non-lane", "mixed", b]]) {
      const row = make("div", "", { class: "cmp-row" });
      const name = make("span");
      name.append(make("i", "", { class: "cmp-swatch " + cls }), document.createTextNode(label));
      const track = make("div", "", { class: "cmp-track" });
      const fill = make("div", "", { class: "cmp-fill " + cls });
      const frac = peak > 0 && vIsNum(value) ? Math.max(0.015, value / peak) : 0;
      fill.style.width = (frac * 100).toFixed(1) + "%";
      track.append(fill);
      row.append(name, track, make("span", vFmt(value, spec.digits, spec.unit), { class: "cmp-val" }));
      card.append(row);
    }
    card.append(make("p", "Difference: " + vDiff(a, b, spec.digits, spec.unit) + (vPct(a, b, spec) === "—" ? "" : " (" + vPct(a, b, spec) + ")"), { class: "cmp-delta" }));
    return card;
  }));
}

/* Runs the current scenario twice (lane-bound and continuous mixed) on identical inputs,
   chunked so the interface stays responsive. Results never modify the active simulation. */
async function compare() {
  if (compareBusy) return;
  compareBusy = true;
  const token = ++compareToken;
  const button = byId("compare");
  const summary = byId("comparison");
  const body = byId("compareBody");
  if (button) { button.disabled = true; button.textContent = "Running both modes…"; }
  if (summary) summary.textContent = "Running lane-based and non-lane-based simulations on identical inputs, same seed and same arrival schedule…";
  if (body) body.hidden = true;
  try {
    const base = structuredClone(scenario);
    const lane = new Mixed.Model({ ...structuredClone(base), mode: "lane" });
    const mixed = new Mixed.Model({ ...structuredClone(base), mode: "mixed" });
    while ((!lane.finished || !mixed.finished) && token === compareToken) {
      for (let i = 0; i < 100 && (!lane.finished || !mixed.finished); i++) {
        if (!lane.finished) lane.step();
        if (!mixed.finished) mixed.step();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (token !== compareToken) return; // scenario changed while comparing; output was reset
    const a = lane.metrics();
    const b = mixed.metrics();
    const rowsHost = byId("comparisonRows");
    if (rowsHost) {
      rowsHost.replaceChildren(...V_COMPARE_ROWS.map((row) => {
        const av = a[row.key], bv = b[row.key];
        const tr = make("tr");
        tr.append(
          make("td", row.label),
          make("td", vFmt(av, row.digits, row.unit)),
          make("td", vFmt(bv, row.digits, row.unit)),
          make("td", vDiff(av, bv, row.digits, row.unit)),
          make("td", vPct(av, bv, row))
        );
        return tr;
      }));
    }
    if (summary) {
      summary.textContent =
        "Identical roads, demand, composition, fleet, dimensions, signals, seed and arrival schedule; only lateral freedom differs (synthetic simulation, not calibrated field data).\n" +
        "Lane-bound: " + a.completed + " exits, " + a.pending + " waiting, peak " + a.maxQueue + " stopped, mean delay " + vFmt(a.delay, 1, " s") + ".\n" +
        "Mixed: " + b.completed + " exits, " + b.pending + " waiting, peak " + b.maxQueue + " stopped, mean delay " + vFmt(b.delay, 1, " s") + ".";
    }
    vCompareConfig(byId("compareConfig"), base, lane);
    vCompareCharts(byId("compareCharts"), a, b);
    if (body) body.hidden = false;
    status("Comparison complete: lane-based " + a.completed + " exits vs non-lane-based " + b.completed + " exits.", "ok");
    if (typeof showView === "function") showView("compare");
  } finally {
    compareBusy = false;
    if (button) { button.disabled = false; button.textContent = "Compare both modes"; }
  }
}
