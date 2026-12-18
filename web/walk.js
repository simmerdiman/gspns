// Walking directions along streets and footpaths: walk.bin (OpenStreetMap, rebuilt nightly, see build_walk.py)
// and A* search in the browser. route(a, b) -> { path: [[lat, lon], ...], m: metres } or null.
"use strict";

window.Walk = (() => {
  let G = null, loading = null;
  const cache = new Map();
  const K = Math.cos(45.25 * Math.PI / 180);
  const dm = (la1, lo1, la2, lo2) => Math.hypot((la1 - la2) * 111320, (lo1 - lo2) * 111320 * K);

  function decode(buf) {
    const u8 = new Uint8Array(buf);
    let p = 3;
    const vi = () => { let v = 0, s = 0, b; do { b = u8[p++]; v += (b & 0x7f) * 2 ** s; s += 7; } while (b & 0x80); return v; };
    const zz = () => { const v = vi(); return v % 2 ? -(v + 1) / 2 : v / 2; };
    if (String.fromCharCode(u8[0], u8[1], u8[2]) !== "GW1") throw new Error("walk.bin");
    const N = vi(), E = vi();
    const nla = new Float64Array(N), nlo = new Float64Array(N);
    let la = 0, lo = 0;
    for (let i = 0; i < N; i++) { la += zz(); lo += zz(); nla[i] = la / 1e5; nlo[i] = lo / 1e5; }
    const ea = new Int32Array(E), eb = new Int32Array(E), elen = new Float32Array(E), soff = new Int32Array(E + 1);
    const sla = [], slo = [];
    let a = 0;
    for (let e = 0; e < E; e++) {
      a += vi(); ea[e] = a; eb[e] = a + zz(); elen[e] = vi();
      const k = vi();
      soff[e] = sla.length;
      let pla = Math.round(nla[a] * 1e5), plo = Math.round(nlo[a] * 1e5);
      for (let j = 0; j < k; j++) { pla += zz(); plo += zz(); sla.push(pla / 1e5); slo.push(plo / 1e5); }
    }
    soff[E] = sla.length;
    // adjacency (both directions)
    const deg = new Int32Array(N + 1);
    for (let e = 0; e < E; e++) { deg[ea[e] + 1]++; deg[eb[e] + 1]++; }
    for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
    const adjN = new Int32Array(2 * E), adjE = new Int32Array(2 * E), fill = deg.slice(0, N);
    for (let e = 0; e < E; e++) {
      adjN[fill[ea[e]]] = eb[e]; adjE[fill[ea[e]]++] = e;
      adjN[fill[eb[e]]] = ea[e]; adjE[fill[eb[e]]++] = e;
    }
    G = { N, E, nla, nlo, ea, eb, elen, soff, sla: Float64Array.from(sla), slo: Float64Array.from(slo), deg, adjN, adjE,
      dist: new Float64Array(N).fill(Infinity), prevN: new Int32Array(N), prevE: new Int32Array(N) };
    buildGrid();
  }

  // full point list of an edge, a -> b
  function pts(e) {
    const out = [[G.nla[G.ea[e]], G.nlo[G.ea[e]]]];
    for (let i = G.soff[e]; i < G.soff[e + 1]; i++) out.push([G.sla[i], G.slo[i]]);
    out.push([G.nla[G.eb[e]], G.nlo[G.eb[e]]]);
    return out;
  }

  // grid of segments for snapping a point to the nearest street
  const CY = 500, CX = 350;      // cells ~220 m
  let grid = null;
  function buildGrid() {
    grid = new Map();
    for (let e = 0; e < G.E; e++) {
      const P = pts(e);
      for (let i = 0; i < P.length - 1; i++) {
        const y0 = Math.floor(Math.min(P[i][0], P[i + 1][0]) * CY), y1 = Math.floor(Math.max(P[i][0], P[i + 1][0]) * CY);
        const x0 = Math.floor(Math.min(P[i][1], P[i + 1][1]) * CX), x1 = Math.floor(Math.max(P[i][1], P[i + 1][1]) * CX);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const k = y * 100000 + x;
          let c = grid.get(k);
          if (!c) grid.set(k, c = []);
          c.push(e, i);
        }
      }
    }
  }

  function snap(lat, lon) {
    const y = Math.floor(lat * CY), x = Math.floor(lon * CX);
    let best = null;
    for (let r = 1; r <= 3 && !best; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const c = grid.get((y + dy) * 100000 + x + dx);
        if (!c) continue;
        for (let j = 0; j < c.length; j += 2) {
          const e = c[j], i = c[j + 1], P = pts(e);
          const ax = P[i][1] * K, ay = P[i][0], bx = P[i + 1][1] * K, by = P[i + 1][0], px = lon * K, py = lat;
          const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
          const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L2)) : 0;
          const d = Math.hypot(px - ax - t * vx, py - ay - t * vy) * 111320;
          if (!best || d < best.d) best = { e, i, t, d, P, at: [ay + t * vy, (ax + t * vx) / K] };
        }
      }
    }
    if (!best || best.d > 400) return null;
    // share of the edge length from a to the snapped point
    let geo = 0, along = 0;
    for (let k = 0; k < best.P.length - 1; k++) {
      const s = dm(best.P[k][0], best.P[k][1], best.P[k + 1][0], best.P[k + 1][1]);
      if (k < best.i) along += s; else if (k === best.i) along += s * best.t;
      geo += s;
    }
    best.f = geo ? along / geo : 0;
    return best;
  }

  // binary heap of [key, node]
  function heap() {
    const k = [], v = [];
    return {
      size: () => k.length,
      push(key, val) {
        let i = k.length; k.push(key); v.push(val);
        while (i) { const p = (i - 1) >> 1; if (k[p] <= k[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; }
      },
      pop() {
        const top = [k[0], v[0]], lk = k.pop(), lv = v.pop();
        if (k.length) {
          k[0] = lk; v[0] = lv;
          let i = 0;
          for (;;) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < k.length && k[l] < k[m]) m = l;
            if (r < k.length && k[r] < k[m]) m = r;
            if (m === i) break;
            [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m;
          }
        }
        return top;
      },
    };
  }

  function route(a, b) {
    if (!G) return null;
    const key = `${a[0].toFixed(5)},${a[1].toFixed(5)}|${b[0].toFixed(5)},${b[1].toFixed(5)}`;
    if (cache.has(key)) return cache.get(key);
    const r = search(a, b);
    if (cache.size > 300) cache.clear();
    cache.set(key, r);
    return r;
  }

  function search(a, b) {
    const S = snap(a[0], a[1]), D = snap(b[0], b[1]);
    if (!S || !D) return null;
    const L1 = G.elen[S.e], L2 = G.elen[D.e];
    const toA = S.f * L1, toB = (1 - S.f) * L1;          // start point -> edge ends
    const fromA = D.f * L2, fromB = (1 - D.f) * L2;      // edge ends -> end point
    let best = Infinity, bestEnd = -1;
    if (S.e === D.e) { best = Math.abs(S.f - D.f) * L1; bestEnd = -2; }
    const { dist, prevN, prevE } = G, touched = [];
    const h = heap();
    const H = n => dm(G.nla[n], G.nlo[n], D.at[0], D.at[1]);
    const seed = (n, d) => { if (d < dist[n]) { if (dist[n] === Infinity) touched.push(n); dist[n] = d; prevN[n] = -1; prevE[n] = S.e; h.push(d + H(n), n); } };
    seed(G.ea[S.e], toA); seed(G.eb[S.e], toB);
    let steps = 0;
    while (h.size()) {
      const [f, u] = h.pop();
      if (f >= best || ++steps > 200000) break;
      const du = dist[u];
      if (f - H(u) > du + 1e-6) continue;
      if (u === G.ea[D.e] && du + fromA < best) { best = du + fromA; bestEnd = u; }
      if (u === G.eb[D.e] && du + fromB < best) { best = du + fromB; bestEnd = u; }
      for (let j = G.deg[u]; j < G.deg[u + 1]; j++) {
        const v = G.adjN[j], e = G.adjE[j], nd = du + G.elen[e];
        if (nd < dist[v]) {
          if (dist[v] === Infinity) touched.push(v);
          dist[v] = nd; prevN[v] = u; prevE[v] = e;
          h.push(nd + H(v), v);
        }
      }
    }
    // path
    let path = null;
    if (bestEnd === -2) {
      const P = S.P, lo = Math.min(S.i, D.i), hi = Math.max(S.i, D.i);
      const mid = P.slice(lo + 1, hi + 1);
      path = [S.at, ...(S.i <= D.i ? mid : mid.reverse()), D.at];
    } else if (bestEnd >= 0) {
      const seq = [];
      for (let n = bestEnd; n !== -1; n = prevN[n]) seq.push(n);
      seq.reverse();
      const first = seq[0];
      // start: snapped point -> along the start edge to the first junction
      path = [S.at, ...(first === G.ea[S.e] ? S.P.slice(1, S.i + 1).reverse() : S.P.slice(S.i + 1, -1)), [G.nla[first], G.nlo[first]]];
      for (let k = 1; k < seq.length; k++) {
        const e = prevE[seq[k]], P = pts(e);
        const fwd = G.ea[e] === seq[k - 1];
        path.push(...(fwd ? P.slice(1) : P.reverse().slice(1)));
      }
      const last = seq[seq.length - 1];
      path.push(...(last === G.ea[D.e] ? D.P.slice(1, D.i + 1) : D.P.slice(D.i + 1, -1).reverse()), D.at);
    }
    for (const n of touched) dist[n] = Infinity;
    if (!path) return null;
    const m = best + S.d + D.d;
    return { path: [a, ...path, b], m };
  }

  function load() {
    if (!loading) loading = fetch("walk.bin", { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(decode).catch(e => { loading = null; throw e; });
    return loading;
  }

  return { load, route, ready: () => !!G };
})();
