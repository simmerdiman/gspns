// Trip search over the GSP Novi Sad network (RAPTOR, round-based public transit routing).
// Data: network.json from build_data.py (official gspns.co.rs timetable + stops).
"use strict";

const Planner = (() => {
  const WALK = 1.25;          // m/s
  const DETOUR = 1.3;         // straight line -> street distance
  const MAX_ACCESS = 1300;    // m to the first / from the last stop
  const MAX_EGRESS = 1600;    // m from the last stop to the destination
  const MAX_TRANSFER = 450;   // m between stops for a transfer on foot
  const SLACK_RIDE = 60;      // s to change bus at the same stop
  const SLACK_WALK = 30;      // s spare after a walk
  const ROUNDS = 4;           // up to 3 transfers
  const DAY = 86400;

  function dist(la1, lo1, la2, lo2) {
    const k = Math.cos((la1 + la2) * Math.PI / 360);
    const dx = (lo2 - lo1) * 111320 * k, dy = (la2 - la1) * 110540;
    return Math.hypot(dx, dy);
  }
  const walkSec = m => m * DETOUR / WALK;

  function isoDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Orthodox Easter (Julian computus, +13 days to Gregorian)
  function orthodoxEaster(y) {
    const a = y % 4, b = y % 7, c = y % 19;
    const d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
    const dt = new Date(y, month - 1, day);
    dt.setDate(dt.getDate() + 13);
    return dt;
  }
  function holidays(y) {
    const set = new Set();
    const add = (m, d) => set.add(isoDate(new Date(y, m - 1, d)));
    // state holidays of Serbia; one falling on Sunday moves to Monday
    for (const [m, d1, n] of [[1, 1, 2], [2, 15, 2], [5, 1, 2], [11, 11, 1]]) {
      for (let i = 0; i < n; i++) add(m, d1 + i);
      const last = new Date(y, m - 1, d1 + n - 1);
      if (new Date(y, m - 1, d1).getDay() === 0 || last.getDay() === 0) add(m, d1 + n);
    }
    add(1, 7);                                   // Orthodox Christmas
    const e = orthodoxEaster(y);
    for (const off of [-2, -1, 0, 1]) {
      const d = new Date(e); d.setDate(d.getDate() + off); set.add(isoDate(d));
    }
    return set;
  }
  function dayType(date) {
    if (holidays(date.getFullYear()).has(isoDate(date))) return "P";
    const w = date.getDay();
    return w === 0 ? "N" : w === 6 ? "S" : "R";
  }
  const DAY_NAMES = { R: "рабочий день", S: "суббота", N: "воскресенье", P: "праздник" };

  class Network {
    constructor(data) {
      this.data = data;
      const S = data.stops;
      this.n = S.length;
      this.lat = Float64Array.from(S, s => s[1]);
      this.lon = Float64Array.from(S, s => s[2]);
      this.name = S.map(s => s[0]);
      this.pats = data.patterns;
      this.stopPats = Array.from({ length: this.n }, () => []);
      this.pats.forEach((p, pi) => p.stops.forEach((s, i) => this.stopPats[s].push([pi, i])));
      // grid for neighbour search (~550 m cells)
      this.cell = 0.005;
      this.grid = new Map();
      for (let s = 0; s < this.n; s++) {
        const key = this.key(this.lat[s], this.lon[s]);
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push(s);
      }
      this.foot = Array.from({ length: this.n }, (_, s) =>
        this.near(this.lat[s], this.lon[s], MAX_TRANSFER).filter(([t]) => t !== s)
          .map(([t, m]) => [t, Math.round(walkSec(m))]));
      this.depCache = new Map();
    }
    key(la, lo) { return `${Math.floor(la / this.cell)}:${Math.floor(lo / (this.cell * 1.4))}`; }
    near(la, lo, radius) {
      const out = [];
      const r = Math.ceil(radius / 500) + 1;
      const gi = Math.floor(la / this.cell), gj = Math.floor(lo / (this.cell * 1.4));
      for (let i = gi - r; i <= gi + r; i++) for (let j = gj - r; j <= gj + r; j++) {
        for (const s of this.grid.get(`${i}:${j}`) || []) {
          const m = dist(la, lo, this.lat[s], this.lon[s]);
          if (m <= radius) out.push([s, m]);
        }
      }
      return out;
    }
    calendarFor(date) {
      const iso = isoDate(date);
      const cals = [...this.data.calendars].sort((a, b) => a.from.localeCompare(b.from));
      let cal = cals[0];
      for (const c of cals) if (c.from <= iso) cal = c;
      return cal;
    }
    tripsOf(date) {
      const cal = this.calendarFor(date);
      let t = dayType(date);
      if (!(cal.days[t] || []).length) t = t === "P" ? "N" : "R";
      return { list: cal.days[t] || [], type: t, from: cal.from };
    }
    // departures (s from midnight of `date`) per pattern, incl. yesterday's after-midnight trips
    departures(date) {
      const k = isoDate(date);
      if (this.depCache.has(k)) return this.depCache.get(k);
      const deps = this.pats.map(() => []);
      const today = this.tripsOf(date);
      for (const [p, t] of today.list) deps[p].push(t);
      const y = new Date(date); y.setDate(y.getDate() - 1);
      for (const [p, t] of this.tripsOf(y).list) if (t + this.pats[p].offs.at(-1) > DAY) deps[p].push(t - DAY);
      const tm = new Date(date); tm.setDate(tm.getDate() + 1);       // late evening: tomorrow's first buses
      for (const [p, t] of this.tripsOf(tm).list) if (t < 9 * 3600) deps[p].push(t + DAY);
      const res = { deps: deps.map(a => Float64Array.from(a).sort()), type: today.type, from: today.from };
      this.depCache.set(k, res);
      return res;
    }

    // one RAPTOR run; returns Pareto journeys (arrival vs. number of rides)
    raptor(orig, dest, date, t0) {
      const n = this.n, { deps } = this.departures(date);
      const tau = [new Float64Array(n).fill(Infinity)];
      const par = [new Array(n).fill(null)];
      const best = new Float64Array(n).fill(Infinity);
      let marked = new Set();
      for (const [s, m] of this.near(orig.lat, orig.lon, MAX_ACCESS)) {
        const w = Math.round(walkSec(m));
        tau[0][s] = best[s] = t0 + w;
        par[0][s] = { type: "access", walk: w, dist: m };
        marked.add(s);
      }
      const egress = new Map(this.near(dest.lat, dest.lon, MAX_ACCESS).map(([s, m]) => [s, [Math.round(walkSec(m)), m]]));
      let bestDest = Infinity;
      const found = [];
      for (let k = 1; k <= ROUNDS && marked.size; k++) {
        tau[k] = tau[k - 1].slice();
        par[k] = par[k - 1].slice();
        const Q = new Map();
        for (const s of marked) for (const [p, i] of this.stopPats[s]) {
          if (!Q.has(p) || Q.get(p) > i) Q.set(p, i);
        }
        const rideMarked = new Set();
        for (const [p, i0] of Q) {
          const P = this.pats[p], D = deps[p];
          if (!D.length) continue;
          let trip = -1, board = -1;
          for (let i = i0; i < P.stops.length; i++) {
            const s = P.stops[i];
            if (trip >= 0) {
              const arr = D[trip] + P.offs[i];
              if (arr < Math.min(best[s], bestDest)) {
                tau[k][s] = best[s] = arr;
                par[k][s] = { type: "ride", round: k, p, trip, dep: D[trip], from: board, to: i };
                rideMarked.add(s);
              }
            }
            const prev = tau[k - 1][s];
            if (prev === Infinity) continue;
            const lab = par[k - 1][s];
            const ready = prev + (lab.type === "ride" ? SLACK_RIDE : SLACK_WALK);
            if (trip >= 0 && D[trip] + P.offs[i] < ready) continue;
            // earliest trip leaving stop i at or after `ready`
            let lo = 0, hi = D.length;
            const need = ready - P.offs[i];
            while (lo < hi) { const m = (lo + hi) >> 1; if (D[m] < need) lo = m + 1; else hi = m; }
            if (lo < D.length && (trip < 0 || lo < trip)) { trip = lo; board = i; }
          }
        }
        marked = new Set(rideMarked);
        const rides = [...rideMarked].map(s => [s, tau[k][s], par[k][s]]);   // snapshot before walks
        for (const [s, ts, ride] of rides) for (const [t, w] of this.foot[s]) {
          const a = ts + w;
          if (a < Math.min(best[t], bestDest)) {
            tau[k][t] = best[t] = a;
            par[k][t] = { type: "walk", round: k, from: s, walk: w, ride };
            marked.add(t);
          }
        }
        // leave the bus and walk straight to the destination (no stop-to-stop walk before it)
        let bestS = -1, bestA = bestDest, bestE = null;
        for (const [s, ts, ride] of rides) {
          const m = egress.has(s) ? egress.get(s)[1] : dist(this.lat[s], this.lon[s], dest.lat, dest.lon);
          if (m > MAX_EGRESS) continue;
          const w = Math.round(walkSec(m));
          if (ts + w < bestA) { bestA = ts + w; bestS = s; bestE = [w, m, ride]; }
        }
        if (bestS >= 0) {
          bestDest = bestA;
          found.push(this.rebuild(par, bestE[2], bestS, bestE));
        }
      }
      return found;
    }

    rebuild(par, lab, s, [eWalk, eDist]) {
      const legs = [{ type: "walk", from: s, to: "dest", sec: eWalk, m: eDist }];
      while (lab) {
        if (lab.type === "access") {
          legs.unshift({ type: "walk", from: "orig", to: s, sec: lab.walk, m: lab.dist });
          break;
        }
        if (lab.type === "walk") {
          legs.unshift({ type: "walk", from: lab.from, to: s, sec: lab.walk,
            m: dist(this.lat[lab.from], this.lon[lab.from], this.lat[s], this.lon[s]) });
          s = lab.from;
          lab = lab.ride;
          continue;
        }
        const P = this.pats[lab.p];
        legs.unshift({ type: "ride", p: lab.p, trip: lab.trip, from: lab.from, to: lab.to,
          start: lab.dep, dep: lab.dep + P.offs[lab.from], arr: lab.dep + P.offs[lab.to] });
        s = P.stops[lab.from];
        lab = par[lab.round - 1][s];
      }
      // timing: leave home just in time for the first bus, walks follow the bus times
      const rides = legs.filter(l => l.type === "ride");
      let t = rides[0].dep;
      for (let i = legs.indexOf(rides[0]) - 1; i >= 0; i--) { legs[i].end = t; t -= legs[i].sec; legs[i].start = t; }
      const depart = t;
      t = rides[0].dep;
      for (const l of legs.slice(legs.indexOf(rides[0]))) {
        if (l.type === "ride") { t = l.arr; continue; }
        l.start = t; t += l.sec; l.end = t;
      }
      return { legs: legs.filter(l => l.type === "ride" || l.m > 15), depart, arrive: t, rides: rides.length };
    }

    plan(orig, dest, when) {
      const date = new Date(when.getFullYear(), when.getMonth(), when.getDate());
      const t0 = (when - date) / 1000;
      const info = this.departures(date);
      const all = [], seen = new Set();
      let t = t0;
      for (let run = 0; run < 12 && all.length < 14; run++) {
        const js = this.raptor(orig, dest, date, t);
        if (!js.length) break;
        for (const j of js) {
          const sig = j.legs.filter(l => l.type === "ride").map(l => `${l.p}:${l.trip}:${l.from}:${l.to}`).join("|");
          if (!seen.has(sig)) { seen.add(sig); all.push(j); }
        }
        const firstBus = Math.min(...js.map(j => j.legs.find(l => l.type === "ride").dep));
        const firstWalk = js.find(j => j.legs.find(l => l.type === "ride").dep === firstBus);
        t = Math.max(t + 60, firstWalk.depart + 60);
      }
      // drop journeys that leave earlier, arrive later and change more than another one
      const keep = all.filter(a => !all.some(b => b !== a && b.depart >= a.depart && b.arrive <= a.arrive &&
        b.rides <= a.rides && (b.depart > a.depart || b.arrive < a.arrive || b.rides < a.rides)));
      keep.sort((a, b) => a.arrive - b.arrive || a.rides - b.rides);
      const directM = dist(orig.lat, orig.lon, dest.lat, dest.lon);
      const walk = { sec: Math.round(walkSec(directM)), m: directM * DETOUR };
      return { journeys: keep.slice(0, 12), walk, dayType: info.type, dayName: DAY_NAMES[info.type],
        validFrom: info.from, t0, date };
    }
  }

  return { Network, dist, isoDate, dayType, DAY_NAMES };
})();
