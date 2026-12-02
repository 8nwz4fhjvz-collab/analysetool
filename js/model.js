// Ursprünglich von tools/extract_model.mjs aus der Canvas-Quelle (current.tsx) erzeugt. Seit 02.12.2026 zwei NFL-Korrekturen von Hand (Backtest: tools/nfl_backtest.mjs, nicht wieder mit extract_model überschreiben):
// (1) EPA-Gewicht 30 -> 7 (siehe NFF), (2) HK.nfl bekommt die Saisonschnitte beider Teams als 4. Argument (Total aus Teamdaten, Marktschrumpfung in calc.js).
const D = (x, d = 1) => isFinite(x) ? x.toFixed(d).replace(".", ",") : "\u2013";
const P = (x, d = 1) => isFinite(x) ? D(x * 100, d) + " %" : "\u2013";
const SG = (x, d = 1) => (x > 0 ? "+" : "") + D(x, d);
const num = (s, def) => {
  const v = parseFloat(String(s).replace(",", "."));
  return isFinite(v) ? v : def;
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const odd = (p) => p > 4e-4 && p < 1 ? D(1 / p, 2) : "\u2013";
const decOfAm = (a) => a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a);
const amOfDec = (d) => d >= 2 ? "+" + Math.round((d - 1) * 100) : String(Math.round(-100 / (d - 1)));
const pAm = (a) => a > 0 ? 100 / (a + 100) : -a / (-a + 100);
const isoOf = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
const deDate = (day) => {
  const s = isoOf(day);
  return s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(2, 4);
};
const lineList = (s) => {
  const t = s.indexOf(";") >= 0 ? s.replace(/,/g, ".").split(";") : s.split(/[,\s]+/);
  return t.map((x) => parseFloat(x.trim().replace(",", "."))).filter((x) => isFinite(x));
};
const thin = (n, lo, mid) => n < lo ? "sehr d\xFCnne Datenlage" : n < mid ? "d\xFCnne Datenlage" : "ausreichend";
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = s + 1831565813 >>> 0;
    let t = s;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
function erf(x) {
  const s = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
function Phi(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}
function poisArr(l, N) {
  const p = [Math.exp(-l)];
  for (let k = 1; k <= N; k++) p.push(p[k - 1] * l / k);
  return p;
}
function maxGoals(l) {
  return Math.min(45, Math.ceil(l + 8 * Math.sqrt(l + 1) + 6));
}
function grid(lh, la, rho) {
  const N = Math.max(maxGoals(lh), maxGoals(la));
  const ph = poisArr(lh, N), pa = poisArr(la, N);
  const g = [];
  let s = 0;
  for (let x = 0; x <= N; x++) {
    const row = [];
    for (let y = 0; y <= N; y++) {
      let t = 1;
      if (x === 0 && y === 0) t = 1 - lh * la * rho;
      else if (x === 0 && y === 1) t = 1 + lh * rho;
      else if (x === 1 && y === 0) t = 1 + la * rho;
      else if (x === 1 && y === 1) t = 1 - rho;
      const v = Math.max(0, ph[x] * pa[y] * t);
      row.push(v);
      s += v;
    }
    g.push(row);
  }
  for (const row of g) for (let y = 0; y < row.length; y++) row[y] /= s;
  return g;
}
function outcome(g) {
  let h = 0, d = 0, a = 0;
  for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) {
    if (x > y) h += g[x][y];
    else if (x === y) d += g[x][y];
    else a += g[x][y];
  }
  return [h, d, a];
}
/** Ergebnismatrix auf vorgegebene 1X2-Wahrscheinlichkeiten t=[Heim,Remis,Gast] umgewichten (Zellen je Ausgang proportional, Summe bleibt 1).
 *  So kommen 1X2, Über/Unter, BTTS, Handicap und Ergebnismatrix aus derselben Verteilung, auch wenn 1X2 mit dem Markt gemischt wurde. */
function rescaleGrid(g, t) {
  const o = outcome(g); const f = o.map((p, i) => (p > 1e-12 ? t[i] / p : 1));
  const out = g.map((row, x) => row.map((v, y) => v * (x > y ? f[0] : x === y ? f[1] : f[2])));
  const s = out.reduce((a, r) => a + r.reduce((b, v) => b + v, 0), 0); return out.map((r) => r.map((v) => v / s));
}
function overP(g, line) {
  let o = 0;
  for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) if (x + y > line) o += g[x][y];
  return o;
}
function bttsP(g) {
  let b = 0;
  for (let x = 1; x < g.length; x++) for (let y = 1; y < g.length; y++) b += g[x][y];
  return b;
}
function totDist(g) {
  const t = new Array(2 * g.length - 1).fill(0);
  for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) t[x + y] += g[x][y];
  return t;
}
function ahProb(g, h) {
  const legs = Math.round(h * 4) % 2 !== 0 ? [h - 0.25, h + 0.25] : [h];
  let w = 0, p = 0, l = 0;
  for (const lg of legs) for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) {
    const v = x - y + lg;
    const pr = g[x][y] / legs.length;
    if (Math.abs(v) < 1e-9) p += pr;
    else if (v > 0) w += pr;
    else l += pr;
  }
  return { w, p, l };
}
function devigProp(o) {
  const q = o.map((x) => 1 / x);
  const s = q.reduce((a, b) => a + b, 0);
  return q.map((x) => x / s);
}
function devigPower(o) {
  const q = o.map((x) => 1 / x);
  let lo = 0.3, hi = 4;
  for (let i = 0; i < 60; i++) {
    const c2 = (lo + hi) / 2;
    const s = q.reduce((a, x) => a + Math.pow(x, c2), 0);
    if (s > 1) lo = c2;
    else hi = c2;
  }
  const c = (lo + hi) / 2;
  return q.map((x) => Math.pow(x, c));
}
function devigShin(o) {
  const q = o.map((x) => 1 / x);
  const B = q.reduce((a, b) => a + b, 0);
  const f = (z2) => q.reduce((a, x) => a + (Math.sqrt(z2 * z2 + 4 * (1 - z2) * x * x / B) - z2) / (2 * (1 - z2)), 0) - 1;
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (f(m) > 0) lo = m;
    else hi = m;
  }
  const z = (lo + hi) / 2;
  const p = q.map((x) => (Math.sqrt(z * z + 4 * (1 - z) * x * x / B) - z) / (2 * (1 - z)));
  const s = p.reduce((a, b) => a + b, 0);
  return p.map((x) => x / s);
}
function implied(pt, line, po, rho, T0) {
  const obj = (lh, la) => {
    const g = grid(lh, la, rho);
    const o = outcome(g);
    let e = 0;
    for (let k = 0; k < 3; k++) e += Math.pow(o[k] - pt[k], 2);
    if (po !== null) e += 1.5 * Math.pow(overP(g, line) - po, 2);
    return e;
  };
  let bT = T0, bs = 0.55, be = 1e9;
  const Ts = [];
  if (po === null) Ts.push(T0);
  else for (let T = 0.6; T <= 14; T += 0.25) Ts.push(T);
  for (const T of Ts) for (let s = 0.2; s <= 0.8001; s += 0.02) {
    const e = obj(T * s, T * (1 - s));
    if (e < be) {
      be = e;
      bT = T;
      bs = s;
    }
  }
  const T1 = bT, s1 = bs;
  const Tr = [];
  if (po === null) Tr.push(T0);
  else for (let T = T1 - 0.25; T <= T1 + 0.2501; T += 0.05) Tr.push(Math.max(0.3, T));
  for (const T of Tr) for (let s = s1 - 0.02; s <= s1 + 0.02001; s += 4e-3) {
    const e = obj(T * s, T * (1 - s));
    if (e < be) {
      be = e;
      bT = T;
      bs = s;
    }
  }
  return [bT * bs, bT * (1 - bs)];
}
function mcFoot(lh, la, rho, sig, ft, ht, share, N) {
  const r = rng(7);
  const S = [];
  for (let i = 0; i < N; i++) {
    const a = lh * Math.exp(sig * gauss(r) - sig * sig / 2), b = la * Math.exp(sig * gauss(r) - sig * sig / 2);
    const g = grid(a, b, rho);
    const o = outcome(g);
    const v = [o[0], o[1], o[2], bttsP(g)];
    for (const l of ft) v.push(overP(g, l));
    if (ht.length) {
      const gh = grid(a * share, b * share, rho);
      for (const l of ht) v.push(overP(gh, l));
    }
    S.push(v);
  }
  const K = S[0].length;
  const mean = [], lo = [], hi = [];
  for (let k = 0; k < K; k++) {
    const c = S.map((v) => v[k]).sort((x, y) => x - y);
    mean.push(c.reduce((x, y) => x + y, 0) / N);
    lo.push(c[Math.floor(N * 0.1)]);
    hi.push(c[Math.floor(N * 0.9)]);
  }
  return { mean, lo, hi };
}
function boot(v, N, seed) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (let j = 0; j < v.length; j++) s += v[Math.floor(r() * v.length)];
    out.push(s / v.length);
  }
  out.sort((a, b) => a - b);
  return [out[Math.floor(N * 0.05)], out[Math.floor(N * 0.95)]];
}
function wilson(k, n) {
  if (n === 0) return [0, 1];
  const z = 1.645, p = k / n;
  const d = 1 + z * z / n;
  const c = p + z * z / (2 * n);
  const r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - r) / d, (c + r) / d];
}
const KEY = { 1: 0.85, 2: 0.9, 3: 2.7, 4: 0.9, 5: 0.8, 6: 1.3, 7: 1.7, 8: 0.95, 9: 0.6, 10: 1.1, 11: 0.75, 13: 0.75, 14: 1.45, 16: 0.85, 17: 1.4 };
function marginPmf(m, sd, key) {
  const out = [];
  let s = 0;
  for (let k = -70; k <= 70; k++) {
    let p = Phi((k + 0.5 - m) / sd) - Phi((k - 0.5 - m) / sd);
    if (key) p *= KEY[Math.abs(k)] !== void 0 ? KEY[Math.abs(k)] : 1;
    out.push({ k, p });
    s += p;
  }
  return out.map((o) => ({ k: o.k, p: o.p / s }));
}
function totPmf(t, sd) {
  const out = [];
  let s = 0;
  for (let k = 0; k <= 140; k++) {
    const p = Phi((k + 0.5 - t) / sd) - Phi((k - 0.5 - t) / sd);
    out.push({ k, p });
    s += p;
  }
  return out.map((o) => ({ k: o.k, p: o.p / s }));
}
function cover(pm, s) {
  let w = 0, pu = 0, l = 0;
  for (const o of pm) {
    const v = o.k + s;
    if (Math.abs(v) < 1e-9) pu += o.p;
    else if (v > 0) w += o.p;
    else l += o.p;
  }
  return [w, pu, l];
}
function overT(pm, L) {
  let o = 0, pu = 0, u = 0;
  for (const x of pm) {
    if (Math.abs(x.k - L) < 1e-9) pu += x.p;
    else if (x.k > L) o += x.p;
    else u += x.p;
  }
  return [o, pu, u];
}
function toDay(tok) {
  const m = tok.match(/^(\d{1,4})[-./](\d{1,2})[-./](\d{1,4})$/);
  if (!m) return null;
  const a = +m[1], b = +m[2], c = +m[3];
  let y, mo, d;
  if (m[1].length >= 3) {
    y = a;
    mo = b;
    d = c;
  } else {
    d = a;
    mo = b;
    y = c < 100 ? 2e3 + c : c;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d) / 864e5;
}
const NUMRE = /^[-+]?\d+(\.\d+)?$/;
const SCRE = /^(\d{1,3})\s*[:\-–]\s*(\d{1,3})$/;
function parseResults(text, ent) {
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length > 0 && s[0] !== "#");
  const rows = [];
  let bad = 0;
  let hdr = null;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (li === 0 && /HomeTeam/i.test(line) && /FTHG/i.test(line)) {
      hdr = line.split(",").map((s) => s.trim());
      continue;
    }
    if (hdr) {
      const t = line.split(",");
      const g = (n) => {
        const i = hdr.indexOf(n);
        return i >= 0 ? t[i] : void 0;
      };
      const hg2 = parseFloat(g("FTHG") || ""), ag2 = parseFloat(g("FTAG") || "");
      const h = g("HomeTeam"), a = g("AwayTeam");
      if (!h || !a || !isFinite(hg2) || !isFinite(ag2)) {
        bad++;
        continue;
      }
      let odds2 = [];
      for (const set of [["AvgH", "AvgD", "AvgA"], ["B365H", "B365D", "B365A"], ["PSH", "PSD", "PSA"]]) {
        const v = set.map((n) => parseFloat(g(n) || ""));
        if (v.every((x) => isFinite(x) && x > 1)) {
          odds2 = v;
          break;
        }
      }
      rows.push({ day: toDay((g("Date") || "").trim()), h, a, hg: hg2, ag: ag2, odds: odds2 });
      continue;
    }
    const delim = line.indexOf(";") >= 0 ? ";" : line.indexOf("	") >= 0 ? "	" : line.indexOf("|") >= 0 ? "|" : ",";
    const toks = line.split(delim).map((s) => {
      const x = s.trim();
      return delim !== "," && /^[-+]?\d+,\d+$/.test(x) ? x.replace(",", ".") : x;
    }).filter((s) => s.length > 0);
    if (ent) {
      let f = toks;
      let day2 = null;
      let hour;
      if (f.length >= 5) {
        for (const p of f[0].split(/\s+/)) {
          const d = toDay(p);
          if (d !== null) day2 = d;
          const m = p.match(/^(\d{1,2}):(\d{2})$/);
          if (m) hour = +m[1];
        }
        f = f.slice(1);
      }
      if (f.length < 3) {
        bad++;
        continue;
      }
      const s1 = f[2].match(SCRE);
      const s2 = f.length > 3 ? f[3].match(SCRE) : null;
      if (!s1) {
        bad++;
        continue;
      }
      rows.push({ day: day2, h: f[0], a: f[1], hg: +s1[1], ag: +s1[2], odds: [], hth: s2 ? +s2[1] : void 0, hta: s2 ? +s2[2] : void 0, hour });
      continue;
    }
    let day = null;
    const names = [];
    const nums = [];
    let sc = null;
    for (const tk of toks) {
      const d = toDay(tk);
      if (d !== null && day === null) {
        day = d;
        continue;
      }
      const m = tk.match(SCRE);
      if (m && !sc && d === null) {
        sc = m;
        continue;
      }
      if (NUMRE.test(tk)) {
        nums.push(+tk);
        continue;
      }
      names.push(tk);
    }
    if (names.length < 2) {
      bad++;
      continue;
    }
    let hg, ag, odds;
    if (sc) {
      hg = +sc[1];
      ag = +sc[2];
      odds = nums;
    } else if (nums.length >= 2) {
      hg = nums[0];
      ag = nums[1];
      odds = nums.slice(2);
    } else {
      bad++;
      continue;
    }
    rows.push({ day, h: names[0], a: names[1], hg, ag, odds });
  }
  if (ent) for (const r of rows) {
    const e = (s) => {
      const m = s.match(/\(([^)]+)\)/);
      return m ? m[1].trim() : s;
    };
    r.h = e(r.h);
    r.a = e(r.a);
  }
  const dated = rows.length > 0 && rows.every((r) => r.day !== null);
  const T = /* @__PURE__ */ new Set();
  rows.forEach((r) => {
    T.add(r.h);
    T.add(r.a);
  });
  const per = Math.max(1, T.size / 2);
  const idxd = rows.map((r, i) => ({ r, i }));
  idxd.sort((x, y) => {
    const dx = dated ? x.r.day : x.i, dy = dated ? y.r.day : y.i;
    return dx - dy || x.i - y.i;
  });
  const ms = idxd.map((o, j) => ({ day: dated ? o.r.day : j / per * 7, h: o.r.h, a: o.r.a, hg: o.r.hg, ag: o.r.ag, odds: o.r.odds, hth: o.r.hth, hta: o.r.hta, hour: o.r.hour }));
  return { ms, bad, dated };
}
function fitDC(ms, half, k, refDay, iters, hfFix) {
  const idx = {};
  const teams = [];
  for (const m of ms) for (const t of [m.h, m.a]) if (!(t in idx)) {
    idx[t] = teams.length;
    teams.push(t);
  }
  const T = teams.length;
  const att = new Array(T).fill(1), def = new Array(T).fill(1);
  const w = ms.map((m) => half > 0 ? Math.pow(0.5, Math.max(0, refDay - m.day) / half) : 1);
  let wsum = 0, goals = 0;
  ms.forEach((m, i) => {
    wsum += w[i];
    goals += w[i] * (m.hg + m.ag);
  });
  let base = goals / (2 * wsum) / 1.1, hf = hfFix > 0 ? hfFix : 1.2;
  for (let it = 0; it < iters; it++) {
    const S = new Array(T).fill(0), E = new Array(T).fill(0), C = new Array(T).fill(0), F = new Array(T).fill(0);
    ms.forEach((m, i) => {
      const h = idx[m.h], a = idx[m.a];
      S[h] += w[i] * m.hg;
      E[h] += w[i] * base * hf * def[a];
      S[a] += w[i] * m.ag;
      E[a] += w[i] * base * def[h];
      C[h] += w[i] * m.ag;
      F[h] += w[i] * base * att[a];
      C[a] += w[i] * m.hg;
      F[a] += w[i] * base * hf * att[h];
    });
    const prior = k * base;
    for (let i = 0; i < T; i++) att[i] = (S[i] + prior) / (E[i] + prior);
    for (let i = 0; i < T; i++) def[i] = (C[i] + prior) / (F[i] + prior);
    const ma = att.reduce((s, v) => s + v, 0) / T, md = def.reduce((s, v) => s + v, 0) / T;
    for (let i = 0; i < T; i++) {
      att[i] /= ma;
      def[i] /= md;
    }
    let nu = 0, de = 0, hn = 0, hd = 0;
    ms.forEach((m, i) => {
      const h = idx[m.h], a = idx[m.a];
      nu += w[i] * (m.hg + m.ag);
      de += w[i] * (hf * att[h] * def[a] + att[a] * def[h]);
      hn += w[i] * m.hg;
      hd += w[i] * base * att[h] * def[a];
    });
    base = nu / de;
    hf = hfFix > 0 ? hfFix : hn / hd;
  }
  let best = 0, bl = -1e18;
  for (let r = -0.3; r <= 0.1001; r += 0.01) {
    let ll = 0;
    ms.forEach((m, i) => {
      if (m.hg > 1 || m.ag > 1) return;
      const h = idx[m.h], a = idx[m.a];
      const lh = base * hf * att[h] * def[a], la = base * att[a] * def[h];
      let t = 1;
      if (m.hg === 0 && m.ag === 0) t = 1 - lh * la * r;
      else if (m.hg === 0 && m.ag === 1) t = 1 + lh * r;
      else if (m.hg === 1 && m.ag === 0) t = 1 + la * r;
      else t = 1 - r;
      ll += w[i] * Math.log(Math.max(1e-9, t));
    });
    if (ll > bl) {
      bl = ll;
      best = r;
    }
  }
  return { teams, att, def, base, hf, rho: Math.round(best * 100) / 100, n: ms.length, idx };
}
function lambdasOf(f, h, a) {
  const i = f.idx[h], j = f.idx[a];
  const ah = i === void 0 ? 1 : f.att[i], dh = i === void 0 ? 1 : f.def[i], aa = j === void 0 ? 1 : f.att[j], da = j === void 0 ? 1 : f.def[j];
  return [f.base * f.hf * ah * da, f.base * aa * dh];
}
function footEloRun(ms, k, hfa, gpe) {
  const R = {};
  const pre = [];
  let tot = 0, n = 0;
  for (const m of ms) {
    if (!(m.h in R)) R[m.h] = 1500;
    if (!(m.a in R)) R[m.a] = 1500;
    const avgT = n < 20 ? 2.7 : tot / n;
    const d = R[m.h] - R[m.a] + hfa;
    const gd = d / 100 * gpe;
    pre.push(outcome(grid(Math.max(0.15, (avgT + gd) / 2), Math.max(0.15, (avgT - gd) / 2), 0)));
    const E = 1 / (1 + Math.pow(10, -d / 400));
    const S = m.hg > m.ag ? 1 : m.hg === m.ag ? 0.5 : 0;
    const diff = Math.abs(m.hg - m.ag);
    const mult = diff <= 1 ? 1 : 1 + Math.log(diff);
    const sh = k * mult * (S - E);
    R[m.h] += sh;
    R[m.a] -= sh;
    tot += m.hg + m.ag;
    n++;
  }
  return { pre, R };
}
function eloProbs(R, h, a, avgT, hfa, gpe) {
  const d = (R[h] !== void 0 ? R[h] : 1500) - (R[a] !== void 0 ? R[a] : 1500) + hfa;
  const gd = d / 100 * gpe;
  return outcome(grid(Math.max(0.15, (avgT + gd) / 2), Math.max(0.15, (avgT - gd) / 2), 0));
}
function backtest(ms, half, k, warm, block, hfFn) {
  const rows = [];
  const pel = footEloRun(ms, 20, 70, 0.6).pre;
  for (let b = warm; b < ms.length; b += block) {
    const f = fitDC(ms.slice(0, b), half, k, ms[b].day, 40, hfFn ? hfFn(b, ms[b].day) : 0);
    for (let i = b; i < Math.min(ms.length, b + block); i++) {
      const m = ms[i];
      if (!(m.h in f.idx) || !(m.a in f.idx)) continue;
      const [lh, la] = lambdasOf(f, m.h, m.a);
      const g = grid(lh, la, f.rho);
      const hasO = m.odds.length >= 3 && m.odds.slice(0, 3).every((x) => x > 1);
      rows.push({ p: outcome(g), pe: pel[i], mk: hasO ? devigProp(m.odds.slice(0, 3)) : null, odds: hasO ? m.odds.slice(0, 3) : null, o: m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2, over: m.hg + m.ag > 2.5 ? 1 : 0, pOver: overP(g, 2.5), day: m.day, h: m.h, a: m.a, lh, la, rho: f.rho, btts: m.hg > 0 && m.ag > 0 ? 1 : 0, hg: m.hg, ag: m.ag });
    }
  }
  return rows;
}
function scoreOf(rows) {
  let br = 0, ll = 0, rps = 0;
  for (const r of rows) {
    for (let k = 0; k < 3; k++) br += Math.pow(r.p[k] - (r.o === k ? 1 : 0), 2);
    ll -= Math.log(Math.max(1e-9, r.p[r.o]));
    const c1 = r.p[0] - (r.o === 0 ? 1 : 0), c2 = r.p[0] + r.p[1] - (r.o <= 1 ? 1 : 0);
    rps += 0.5 * (c1 * c1 + c2 * c2);
  }
  const n = Math.max(1, rows.length);
  return { brier: br / n, logloss: ll / n, rps: rps / n, n: rows.length };
}
function ensWeights(L, avail, T) {
  let mn = 1e18;
  L.forEach((l, i) => {
    if (avail[i] && l < mn) mn = l;
  });
  const w = L.map((l, i) => avail[i] ? Math.exp(-T * (l - mn)) : 0);
  const s = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / s);
}
function evalBT(rows) {
  const L = [0, 0, 0];
  const ensP = [];
  const cnt = [0, 0, 0];
  const baseRows = [];
  let w = [0.5, 0.5, 0];
  rows.forEach((r, i) => {
    const avail = [true, true, r.mk !== null];
    w = i < 20 ? r.mk ? [1 / 3, 1 / 3, 1 / 3] : [0.5, 0.5, 0] : ensWeights(L, avail, 0.25);
    const mk = r.mk || [0, 0, 0];
    ensP.push([0, 1, 2].map((k) => w[0] * r.p[k] + w[1] * r.pe[k] + w[2] * mk[k]));
    baseRows.push({ p: [0, 1, 2].map((k) => (cnt[k] + 3 * [0.45, 0.27, 0.28][k]) / (i + 3)), o: r.o });
    L[0] -= Math.log(Math.max(1e-9, r.p[r.o]));
    L[1] -= Math.log(Math.max(1e-9, r.pe[r.o]));
    if (r.mk) L[2] -= Math.log(Math.max(1e-9, r.mk[r.o]));
    cnt[r.o]++;
  });
  const mkRows = rows.filter((r) => r.mk).map((r) => ({ p: r.mk, o: r.o }));
  return { dc: scoreOf(rows), elo: scoreOf(rows.map((r) => ({ p: r.pe, o: r.o }))), mk: mkRows.length > 20 ? scoreOf(mkRows) : null, ens: scoreOf(rows.map((r, i) => ({ p: ensP[i], o: r.o }))), base: scoreOf(baseRows), w, ensP };
}
function runElo(ms, o, start) {
  const R = {};
  const rows = [];
  let last = -1e9;
  if (start) for (const t of Object.keys(start)) R[t] = 1500 + (start[t] - 1500) * (1 - o.regress);
  ms.forEach((m) => {
    if (m.day - last > 120 && last > -1e8) for (const t of Object.keys(R)) R[t] = 1500 + (R[t] - 1500) * (1 - o.regress);
    last = m.day;
    if (!(m.h in R)) R[m.h] = 1500;
    if (!(m.a in R)) R[m.a] = 1500;
    const d = R[m.h] - R[m.a] + o.hfa * o.epp;
    const spread = d / o.epp;
    const pw = Phi(spread / o.sd);
    const mov = m.hg - m.ag;
    const E = 1 / (1 + Math.pow(10, -d / 400));
    const res = mov > 0 ? 1 : mov < 0 ? 0 : 0.5;
    const wd = mov >= 0 ? d : -d;
    const mult = o.mov ? Math.log(Math.abs(mov) + 1) * 2.2 / (1e-3 * wd + 2.2) : 1;
    const sh = o.k * mult * (res - E);
    R[m.h] += sh;
    R[m.a] -= sh;
    let mkS = null, mkP = null;
    if (m.odds.length >= 4 && m.odds[2] !== 0 && m.odds[3] !== 0) {
      const a = pAm(m.odds[2]), b = pAm(m.odds[3]);
      mkP = a / (a + b);
    }
    if (m.odds.length >= 1 && isFinite(m.odds[0])) {
      mkS = m.odds[0];
      if (mkP === null) mkP = Phi(-m.odds[0] / 12.7);
    }
    rows.push({ day: m.day, h: m.h, a: m.a, m: mov, pw, spread, mkSpread: mkS, mkP, hw: mov > 0 ? 1 : mov < 0 ? 0 : 0.5 });
  });
  return { rating: R, rows };
}
const FF = [
  { id: "form", label: "Form (\u22122 schwach \u2026 +2 stark; z. B. gewichtete letzte 5 Spiele)", kind: "att", w: 3.5, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" },
  { id: "rest", label: "Ruhetage seit letztem Spiel (5 = neutral)", kind: "att", w: 0.8, dh: "5", da: "5", tr: (v) => clamp(v - 5, -3, 3), ev: "Prior" },
  { id: "trav", label: "Reisedistanz in km (Ausw\xE4rtsteam)", kind: "att", w: -0.6, dh: "0", da: "0", tr: (v) => clamp(v / 1e3, 0, 5), ev: "Prior" },
  { id: "absA", label: "Ausf\xE4lle Angriff, Schl\xFCsselspieler (0\u20133)", kind: "att", w: -4, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "absD", label: "Ausf\xE4lle Abwehr, Schl\xFCsselspieler (0\u20133)", kind: "def", w: 4, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "gk", label: "Stammtorwart f\xE4llt aus (0/1)", kind: "def", w: 7, dh: "0", da: "0", tr: (v) => clamp(v, 0, 1), ev: "Prior" },
  { id: "susp", label: "Gesperrte Stammspieler (0\u20133)", kind: "def", w: 2.5, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "line", label: "Aufstellung/Rotation (\u22122 B-Elf \u2026 0 beste Elf)", kind: "att", w: 3, dh: "0", da: "0", tr: (v) => clamp(v, -2, 1), ev: "Prior" },
  { id: "mot", label: "Motivation/Tabellensituation (\u22122 \u2026 +2)", kind: "att", w: 2.5, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" },
  { id: "h2h", label: "Direktvergleich/Rivalit\xE4t: Dominanz (\u22122 \u2026 +2)", kind: "att", w: 1.5, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" },
  { id: "rain", label: "Regen/N\xE4sse (0\u20133)", kind: "both", w: -2, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "wind", label: "Wind (0\u20133)", kind: "both", w: -2, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "temp", label: "Extreme Hitze/K\xE4lte (0\u20132)", kind: "both", w: -1.5, dh: "0", da: "0", tr: (v) => clamp(v, 0, 2), ev: "Prior" },
  { id: "tempo", label: "Spielstil/Tempo (\u22122 defensiv \u2026 +2 offen)", kind: "both", w: 4, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" },
  { id: "ref", label: "Schiedsrichter: Elfmeter-/Tor-Tendenz (\u22122 \u2026 +2)", kind: "both", w: 1.5, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" },
  { id: "derby", label: "Derby (0/1)", kind: "both", w: -2, dh: "0", da: "0", tr: (v) => clamp(v, 0, 1), ev: "Prior" }
];
const NFF = [
  { id: "qb", label: "QB1 f\xE4llt aus (0/1)", wm: -4.5, wt: -2, dh: "0", da: "0", tr: (v) => clamp(v, 0, 1), ev: "Prior (Elite-QB eher 6\u20139 Pkt.)" },
  { id: "inj", label: "Weitere Schl\xFCsselausf\xE4lle (0\u20133; OL, Pass Rush, CB)", wm: -0.8, wt: -0.4, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "rest", label: "Ruhetage (7 = neutral)", wm: 0.05, wt: 0, dh: "7", da: "7", tr: (v) => clamp(v - 7, -7, 7), ev: "Daten: \u22480,05 Pkt./Tag, nicht signifikant" },
  { id: "trav", label: "Reise/Zeitzonen (0\u20133)", wm: -0.4, wt: 0, dh: "0", da: "0", tr: (v) => clamp(v, 0, 3), ev: "Prior" },
  { id: "form", label: "Form/Momentum (\u22122 \u2026 +2)", wm: 0.3, wt: 0, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior (Momentum kaum messbar)" },
  { id: "mot", label: "Motivation/Playoff-Situation (\u22122 \u2026 +2)", wm: 0.5, wt: 0, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" },
  { id: "epa", label: "Netto-EPA/Play (Off \u2212 Def) des Teams, z. B. 0,08", wm: 7, wt: 0, dh: "0", da: "0", tr: (v) => clamp(v, -0.3, 0.3), ev: "Backtest nflverse 2019\u201326 (1411 Spiele): 6,9 \xB1 2,3 Pkt. je EPA/Play zusätzlich zum Elo; 30 war 4\xD7 zu hoch (doppelte Zählung)" },
  { id: "sr", label: "Success-Rate-Differenz in %-Punkten (Off \u2212 Def)", wm: 0.1, wt: 0, dh: "0", da: "0", tr: (v) => clamp(v, -15, 15), ev: "Prior" },
  { id: "to", label: "Turnover-Gl\xFCck: TO-Differenz/Spiel \xFCber Erwartung (Regression)", wm: -1.5, wt: 0, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior (Turnover regressieren stark)" },
  { id: "pace", label: "Pace: Plays/Spiel minus Liga (ca. 63)", wm: 0, wt: 0.12, dh: "0", da: "0", tr: (v) => clamp(v, -10, 10), ev: "Prior" },
  { id: "dome", label: "Dome/Dach geschlossen (0/1)", wm: 0, wt: 2.8, one: true, dh: "0", da: "0", tr: (v) => clamp(v, 0, 1), ev: "Daten nflverse 2018\u201326: +2,8 \xB1 0,7" },
  { id: "wind", label: "Wind in mph (Freiluft; wirkt ab 8 mph)", wm: 0, wt: -0.32, one: true, dh: "0", da: "0", tr: (v) => Math.max(0, v - 8), ev: "Daten: \u22120,32 \xB1 0,11 Pkt./mph" },
  { id: "cold", label: "Temperatur in \xB0F (Freiluft; wirkt unter 50 \xB0F)", wm: 0, wt: -0.08, one: true, dh: "60", da: "0", tr: (v) => Math.max(0, 50 - v), ev: "Daten: \u22120,08 \xB1 0,05 Pkt./\xB0F" },
  { id: "rain", label: "Regen/Schnee (0\u20132)", wm: 0, wt: -1.5, one: true, dh: "0", da: "0", tr: (v) => clamp(v, 0, 2), ev: "Prior" },
  { id: "div", label: "Divisionsspiel (0/1)", wm: 0, wt: -1, one: true, dh: "0", da: "0", tr: (v) => clamp(v, 0, 1), ev: "Daten: \u22121,0 \xB1 0,6" },
  { id: "tempo", label: "Tempo-Erwartung (\u22122 \u2026 +2)", wm: 0, wt: 1.2, one: true, dh: "0", da: "0", tr: (v) => clamp(v, -2, 2), ev: "Prior" }
];
export { rescaleGrid, D, P, SG, num, clamp, odd, decOfAm, amOfDec, pAm, isoOf, deDate, lineList, rng, gauss, erf, Phi, poisArr, grid, outcome, overP, bttsP, totDist, ahProb, devigProp, devigPower, devigShin, implied, KEY, marginPmf, totPmf, cover, overT, wilson, toDay, parseResults, fitDC, lambdasOf, runElo, ensWeights, evalBT, backtest, scoreOf, footEloRun, eloProbs, boot, mcFoot, FF, NFF };
export function createModel(data, nowIso, hooks) {
  const HK = hooks || {};
  const { FB_CMP, FB_LGS, FB_T, FB_FIX, NFL_FIX, NFL_NAMES, NFL_WX, NFL_INJ, NFL_PRE, COMP_NAME, CUP_COMPS } = data;
  const FB_LGM = {};
  FB_LGS.forEach((l) => {
    FB_LGM[l.k] = l;
  });
  const FB_TM = {};
  FB_T.forEach((t) => {
    const lg = FB_LGM[t[0]];
    FB_TM[t[0] + "|" + t[1]] = { lg: t[0], n: t[1], a: t[2], d: t[3], g: t[4], un: lg ? !!lg.g : true };
  });
  function fbTeam(key) {
    const t = FB_TM[key];
    if (t) return t;
    const i = key.indexOf("|");
    return { lg: key.slice(0, i), n: key.slice(i + 1), a: 1, d: 1, g: 0, un: true };
  }
  const fbNm = (key) => fbTeam(key).n;
  const compName = (c) => COMP_NAME[c] || (FB_LGM[c] ? FB_LGM[c].n : c);
  function fbLam(hk, ak, cmp) {
    const h = fbTeam(hk), a = fbTeam(ak);
    const L1 = FB_LGM[h.lg], L2 = FB_LGM[a.lg];
    const warn = [];
    const same = h.lg === a.lg && !!L1 && !L1.g;
    let lh, la, rho, kind, info;
    if (same && L1) {
      lh = L1.b * L1.h * h.a * a.d;
      la = L1.b * a.a * h.d;
      rho = L1.r;
      kind = "Liga";
      info = L1.n + ": Ligabasis " + D(L1.b, 2) + " Tore, Heimvorteil \xD7" + D(L1.h, 2) + ", \u03C1 " + D(L1.r, 2) + " (Fit aus " + L1.N + " Spielen bis " + L1.last.slice(8, 10) + "." + L1.last.slice(5, 7) + "." + L1.last.slice(0, 4) + "). \u03BB = Basis \xB7 Heimvorteil \xB7 Angriff(Heim) \xB7 Abwehr(Gast).";
    } else {
      const ger = (k) => k === "BL1" || k === "BL2" || k === "BL3" || k === "AM";
      const c = cmp === "DFB" ? "d" : cmp === "EUR" ? "u" : cmp === "NAT" ? "k" : ger(h.lg) && ger(a.lg) ? "d" : "u";
      const Pm = FB_CMP[c];
      const dh = L1 ? L1.off : 0, da = L2 ? L2.off : 0;
      const ex = Math.exp(dh - da);
      lh = Pm.b * Pm.h * h.a * a.d * ex;
      la = Pm.b * a.a * h.d / ex;
      rho = L1 && !L1.g ? L1.r : L2 && !L2.g ? L2.r : -0.05;
      kind = "Ligen\xFCbergreifend";
      const cn = c === "d" ? "DFB-Pokal (" + Pm.n + " Spiele)" : c === "u" ? "Europapokal (" + Pm.n + " Spiele)" : "nationale Pokale (" + Pm.n + " Spiele)";
      info = "Ligen\xFCbergreifend, Basis " + cn + ": Basis " + D(Pm.b, 2) + " Tore, Heimvorteil \xD7" + D(Pm.h, 2) + ". Ligenst\xE4rke (log-Tore): " + (L1 ? L1.n : h.lg) + " " + SG(dh, 2) + ", " + (L2 ? L2.n : a.lg) + " " + SG(da, 2) + "; Faktor Heim-\u03BB \xD7" + D(ex, 2) + ".";
      warn.push("Die Ligenst\xE4rken sind aus Pokal- und Europapokalspielen gesch\xE4tzt (Unsicherheit je Liga ca. \xB1" + D(Math.max(L1 ? L1.se : 0, L2 ? L2.se : 0) * 100, 0) + " % bei den Toren); ligen\xFCbergreifende Prognosen sind unsicherer als reine Ligaprognosen.");
    }
    [[h, L1], [a, L2]].forEach((q) => {
      const t = q[0], L = q[1];
      if (t.un) warn.push(t.n + ": kein Team-Rating vorhanden, gerechnet wird mit einem Durchschnittsverein der Gruppe \u201E" + (L ? L.n : t.lg) + "\u201C. Bitte St\xE4rke \xFCber Einflussfaktoren oder Quoten nachziehen.");
      else if (t.g < 12) warn.push(t.n + ": nur " + t.g + " Spiele in den Daten, St\xE4rke unsicher (d\xFCnne Datenlage).");
    });
    return { lh, la, rho, ht: 0, kind, info, warn };
  }
  function dayOf(ts) {
    return Date.UTC(+ts.slice(0, 4), +ts.slice(5, 7) - 1, +ts.slice(8, 10)) / 864e5;
  }
  const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function fmtTs(ts) {
    return WD[new Date(dayOf(ts) * 864e5).getUTCDay()] + " " + ts.slice(8, 10) + "." + ts.slice(5, 7) + ". " + ts.slice(11, 16);
  }
  const GAMES = (() => {
    const g = [];
    let id = 0;
    FB_FIX.forEach((f) => {
      g.push({ id: id++, sp: "fb", ts: f[0], day: dayOf(f[0]), comp: f[1], h: f[2], a: f[3], odds: f[4] ? f[4].split("/").map(Number) : null, extra: f[5], mk: null, tot: null, rh: 0, ra: 0, roof: "", div: false });
    });
    NFL_FIX.forEach((f) => {
      g.push({ id: id++, sp: "nfl", ts: f[0], day: dayOf(f[0]), comp: "NFL", h: f[2], a: f[1], odds: null, extra: "", mk: f[3], tot: f[4], rh: +f[6], ra: +f[5], roof: f[7], div: f[8] === "1", gt: (f[9] || "REG").replace("*", ""), neutral: /\*/.test(f[9] || "") });
    });
    return g.sort((x, y) => x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : x.id - y.id);
  })();
  const NFL_PRESETS = NFL_PRE.split(" ").map((s) => {
    const p = s.split(":");
    return { t: p[0], elo: +p[1], n: +p[2], pf: +p[3], pa: +p[4] };
  });
  const COMP_PRI = ["DFB", "BL1", "BL2", "BL3", "CL", "EL", "ECL", "NFL"];
  const compPri = (c) => {
    const i = COMP_PRI.indexOf(c);
    return i < 0 ? 99 : i;
  };
  const wxT = (g) => {
    const w = NFL_WX[g.ts + "|" + g.h];
    return w ? -0.32 * Math.max(0, w[0] - 8) : 0; // nur Wind belegt (Backtest 2006–26: −0,36 ± 0,11 je mph); Kälte/Niederschlag ohne Beleg → nur Hinweis
  };
  function topRows(L, hfa, epp, sdM, sdT, avgT, key, fOn) {
    const rows = [];
    const names = ["Heimsieg", "Remis", "Ausw\xE4rtssieg"];
    for (const g of GAMES) {
      if (g.sp === "fb") {
        const lam = fbLam(g.h, g.a, "auto");
        if (HK.fb) {
          const f = HK.fb(g);
          if (f) {
            lam.lh *= f[0];
            lam.la *= f[1];
          }
        }
        const gr = grid(lam.lh, lam.la, lam.rho);
        const o = outcome(gr);
        let bi = 0;
        for (let i = 1; i < 3; i++) if (o[i] > o[bi]) bi = i;
        let edge = null;
        let eLab = "";
        let eP = 0;
        if (g.odds && g.odds.length === 3) {
          let be = -9;
          for (let i = 0; i < 3; i++) {
            const e = o[i] * g.odds[i] - 1;
            if (e > be) {
              be = e;
              eLab = names[i] + " @ " + D(g.odds[i], 2);
              eP = o[i];
            }
          }
          edge = be;
        }
        const w = [];
        [g.h, g.a].forEach((k) => {
          const t = fbTeam(k);
          if (t.un) w.push("kein Rating: " + t.n);
          else if (t.g < 12) w.push("d\xFCnn: " + t.n + " (" + t.g + " Spiele)");
        });
        if (fbTeam(g.h).lg !== fbTeam(g.a).lg) w.push("ligen\xFCbergreifend");
        rows.push({ g, pTop: o[bi], tip: bi === 0 ? "Sieg " + fbNm(g.h) : bi === 1 ? "Remis" : "Sieg " + fbNm(g.a), edge, eLab, eP, pOver: overP(gr, L), line: L, exp: lam.lh + lam.la, warn: w, o, p25: overP(gr, 2.5), bt: bttsP(gr), lh: lam.lh, la: lam.la, rho: lam.rho, mg: 0 });
      } else {
        const ph = NFL_PRESETS.find((q) => q.t === g.h), pa = NFL_PRESETS.find((q) => q.t === g.a);
        if (!ph || !pa) continue;
        let m = (ph.elo - pa.elo) / epp + hfa + (fOn ? 0.05 * (clamp(g.rh - 7, -7, 7) - clamp(g.ra - 7, -7, 7)) : 0);
        let t = avgT + (fOn ? (g.roof === "dome" || g.roof === "closed" ? 2.8 : 0) - (g.div ? 1 : 0) + (HK.nfl ? 0 : wxT(g)) : 0);
        if (HK.nfl) {
          const f = HK.nfl(g, m, t, { ph, pa });
          if (f) {
            m += f[0];
            t += f[1];
          }
        }
        const pm = marginPmf(m, sdM, key);
        let pw = 0, pl = 0;
        for (const x of pm) {
          if (x.k > 0) pw += x.p;
          else if (x.k < 0) pl += x.p;
        }
        const pwin = pw / Math.max(1e-9, pw + pl);
        let edge = null;
        let eLab = "";
        let eP = 0;
        if (g.mk !== null) {
          const cv = cover(pm, g.mk);
          const dd = 1.909;
          const eh = cv[0] * (dd - 1) - cv[2], ea = cv[2] * (dd - 1) - cv[0];
          if (eh >= ea) {
            edge = eh;
            eLab = (NFL_NAMES[g.h] || g.h) + " " + SG(g.mk, 1) + " @ 1,91";
            eP = cv[0];
          } else {
            edge = ea;
            eLab = (NFL_NAMES[g.a] || g.a) + " " + SG(-g.mk, 1) + " @ 1,91";
            eP = cv[2];
          }
        }
        const ln = g.tot !== null ? g.tot : avgT;
        const ov = overT(totPmf(t, sdT), ln);
        rows.push({ g, pTop: Math.max(pwin, 1 - pwin), tip: (pwin >= 0.5 ? NFL_NAMES[g.h] || g.h : NFL_NAMES[g.a] || g.a) + " gewinnt", edge, eLab, eP, pOver: ov[0] / Math.max(1e-9, ov[0] + ov[2]), line: ln, exp: t, warn: ["QB/Verletzungen nicht im Modell (ESPN-Info nur in der Karte)"], o: [pwin, 1 - pwin], p25: -1, bt: null, lh: 0, la: 0, mg: m });
      }
    }
    return HK.post ? HK.post(rows, { fbNm, NFL_NAMES }) : rows;
  }
  return { FB_LGM, FB_TM, fbTeam, fbNm, compName, fbLam, dayOf, fmtTs, GAMES, NFL_PRESETS, wxT, compPri, topRows, CUP_COMPS, NFL_NAMES };
}
