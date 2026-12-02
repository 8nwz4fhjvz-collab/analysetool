export type Match = { day: number; h: string; a: string; hg: number; ag: number; odds: number[] };
export type Fit = { teams: string[]; att: number[]; def: number[]; base: number; hf: number; rho: number; n: number; wsum: number; idx: Record<string, number> };

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function gauss(r: () => number): number { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
export function erf(x: number): number { const s = x < 0 ? -1 : 1; x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
export function Phi(x: number): number { return 0.5 * (1 + erf(x / Math.SQRT2)); }

export function poisArr(l: number, N: number): number[] { const p: number[] = [Math.exp(-l)]; for (let k = 1; k <= N; k++) p.push(p[k - 1] * l / k); return p; }
export function maxGoals(l: number): number { return Math.min(45, Math.ceil(l + 8 * Math.sqrt(l + 1) + 6)); }
export function grid(lh: number, la: number, rho: number): number[][] {
  const N = Math.max(maxGoals(lh), maxGoals(la));
  const ph = poisArr(lh, N), pa = poisArr(la, N);
  const g: number[][] = []; let s = 0;
  for (let x = 0; x <= N; x++) { const row: number[] = []; for (let y = 0; y <= N; y++) { let t = 1; if (x === 0 && y === 0) t = 1 - lh * la * rho; else if (x === 0 && y === 1) t = 1 + lh * rho; else if (x === 1 && y === 0) t = 1 + la * rho; else if (x === 1 && y === 1) t = 1 - rho; const v = Math.max(0, ph[x] * pa[y] * t); row.push(v); s += v; } g.push(row); }
  for (const row of g) for (let y = 0; y < row.length; y++) row[y] /= s;
  return g;
}
export function outcome(g: number[][]): number[] { let h = 0, d = 0, a = 0; for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) { if (x > y) h += g[x][y]; else if (x === y) d += g[x][y]; else a += g[x][y]; } return [h, d, a]; }
export function overP(g: number[][], line: number): number { let o = 0; for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) if (x + y > line) o += g[x][y]; return o; }
export function bttsP(g: number[][]): number { let b = 0; for (let x = 1; x < g.length; x++) for (let y = 1; y < g.length; y++) b += g[x][y]; return b; }

function devig3(o: number[]): number[] { const q = o.map((v) => 1 / v); const s = q[0] + q[1] + q[2]; return q.map((v) => v / s); }

export function fitDC(ms: Match[], half: number, k: number, refDay: number, iters: number): Fit {
  const idx: Record<string, number> = {}; const teams: string[] = [];
  for (const m of ms) for (const t of [m.h, m.a]) if (!(t in idx)) { idx[t] = teams.length; teams.push(t); }
  const T = teams.length; const att = new Array(T).fill(1), def = new Array(T).fill(1);
  const w = ms.map((m) => (half > 0 ? Math.pow(0.5, Math.max(0, refDay - m.day) / half) : 1));
  let wsum = 0, goals = 0, hgoals = 0; ms.forEach((m, i) => { wsum += w[i]; goals += w[i] * (m.hg + m.ag); hgoals += w[i] * m.hg; });
  let base = goals / (2 * wsum) / 1.1, hf = 1.2;
  for (let it = 0; it < iters; it++) {
    const S = new Array(T).fill(0), E = new Array(T).fill(0), C = new Array(T).fill(0), F = new Array(T).fill(0);
    ms.forEach((m, i) => { const h = idx[m.h], a = idx[m.a];
      S[h] += w[i] * m.hg; E[h] += w[i] * base * hf * def[a]; S[a] += w[i] * m.ag; E[a] += w[i] * base * def[h];
      C[h] += w[i] * m.ag; F[h] += w[i] * base * att[a]; C[a] += w[i] * m.hg; F[a] += w[i] * base * hf * att[h]; });
    const prior = k * base;
    for (let i = 0; i < T; i++) { att[i] = (S[i] + prior) / (E[i] + prior); }
    for (let i = 0; i < T; i++) { def[i] = (C[i] + prior) / (F[i] + prior); }
    const ma = att.reduce((s, v) => s + v, 0) / T, md = def.reduce((s, v) => s + v, 0) / T;
    for (let i = 0; i < T; i++) { att[i] /= ma; def[i] /= md; }
    let num = 0, den = 0, hn = 0, hd = 0;
    ms.forEach((m, i) => { const h = idx[m.h], a = idx[m.a]; num += w[i] * (m.hg + m.ag); den += w[i] * (hf * att[h] * def[a] + att[a] * def[h]); hn += w[i] * m.hg; hd += w[i] * base * att[h] * def[a]; });
    base = num / den; hf = hn / hd;
  }
  // rho by 1-D search
  let best = 0, bl = -1e18;
  for (let r = -0.3; r <= 0.1001; r += 0.01) {
    let ll = 0;
    ms.forEach((m, i) => { if (m.hg > 1 || m.ag > 1) return; const h = idx[m.h], a = idx[m.a]; const lh = base * hf * att[h] * def[a], la = base * att[a] * def[h];
      let t = 1; if (m.hg === 0 && m.ag === 0) t = 1 - lh * la * r; else if (m.hg === 0 && m.ag === 1) t = 1 + lh * r; else if (m.hg === 1 && m.ag === 0) t = 1 + la * r; else t = 1 - r; ll += w[i] * Math.log(Math.max(1e-9, t)); });
    if (ll > bl) { bl = ll; best = r; }
  }
  return { teams, att, def, base, hf, rho: Math.round(best * 100) / 100, n: ms.length, wsum, idx };
}
export function lambdas(f: Fit, h: string, a: string): [number, number] {
  const i = f.idx[h], j = f.idx[a]; const ah = i === undefined ? 1 : f.att[i], dh = i === undefined ? 1 : f.def[i], aa = j === undefined ? 1 : f.att[j], da = j === undefined ? 1 : f.def[j];
  return [f.base * f.hf * ah * da, f.base * aa * dh];
}

export type BT = { rows: { p: number[]; o: number; over: number; pOver: number; mk: number[] | null; odds: number[] | null; day: number; h: string; a: string }[]; };
export function backtest(ms: Match[], half: number, k: number, warm: number, block: number): BT {
  const rows: BT['rows'] = [];
  for (let b = warm; b < ms.length; b += block) {
    const tr = ms.slice(0, b); const f = fitDC(tr, half, k, ms[b].day, 40);
    for (let i = b; i < Math.min(ms.length, b + block); i++) { const m = ms[i]; if (!(m.h in f.idx) || !(m.a in f.idx)) continue;
      const [lh, la] = lambdas(f, m.h, m.a); const g = grid(lh, la, f.rho); const p = outcome(g);
      rows.push({ p, o: m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2, over: m.hg + m.ag > 2.5 ? 1 : 0, pOver: overP(g, 2.5), mk: m.odds.length >= 3 ? devig3(m.odds) : null, odds: m.odds.length >= 3 ? m.odds : null, day: m.day, h: m.h, a: m.a }); }
  }
  return { rows };
}
export function scores(rows: { p: number[]; o: number }[]) {
  let br = 0, ll = 0, rps = 0; for (const r of rows) { for (let k = 0; k < 3; k++) br += Math.pow(r.p[k] - (r.o === k ? 1 : 0), 2); ll -= Math.log(Math.max(1e-9, r.p[r.o])); const c1 = r.p[0] - (r.o === 0 ? 1 : 0), c2 = r.p[0] + r.p[1] - (r.o <= 1 ? 1 : 0); rps += 0.5 * (c1 * c1 + c2 * c2); }
  const n = Math.max(1, rows.length); return { brier: br / n, logloss: ll / n, rps: rps / n, n: rows.length };
}

export type EloOpt = { k: number; hfa: number; epp: number; sd: number; regress: number; mov: boolean };
export type EloRow = { day: number; h: string; a: string; m: number; pw: number; spread: number; mkSpread: number | null; mkP: number | null; hw: number; tot: number };
export function runElo(ms: Match[], o: EloOpt, start?: Record<string, number>): { rating: Record<string, number>; rows: EloRow[] } {
  const R: Record<string, number> = {}; const rows: EloRow[] = []; let last = -1e9;
  if (start) for (const t of Object.keys(start)) R[t] = 1500 + (start[t] - 1500) * (1 - o.regress);
  ms.forEach((m) => {
    if (m.day - last > 120 && last > -1e8) for (const t of Object.keys(R)) R[t] = 1500 + (R[t] - 1500) * (1 - o.regress);
    last = m.day;
    if (!(m.h in R)) R[m.h] = 1500; if (!(m.a in R)) R[m.a] = 1500;
    const d = R[m.h] - R[m.a] + o.hfa * o.epp; const spread = d / o.epp; const pw = Phi(spread / o.sd);
    const mov = m.hg - m.ag; const E = 1 / (1 + Math.pow(10, -d / 400));
    const res = mov > 0 ? 1 : mov < 0 ? 0 : 0.5; const wd = mov >= 0 ? d : -d;
    const mult = o.mov ? Math.log(Math.abs(mov) + 1) * 2.2 / (0.001 * wd + 2.2) : 1;
    const sh = o.k * mult * (res - E); R[m.h] += sh; R[m.a] -= sh;
    let mkS: number | null = null, mkP: number | null = null;
    if (m.odds.length >= 4 && m.odds[2] !== 0 && m.odds[3] !== 0) { const toP = (ml: number) => (ml > 0 ? 100 / (ml + 100) : -ml / (-ml + 100)); const a = toP(m.odds[2]), b = toP(m.odds[3]); mkP = a / (a + b); }
    if (m.odds.length >= 1 && isFinite(m.odds[0])) { mkS = m.odds[0]; if (mkP === null) mkP = Phi(-m.odds[0] / 12.7); }
    rows.push({ day: m.day, h: m.h, a: m.a, m: mov, pw, spread, mkSpread: mkS, mkP, hw: mov > 0 ? 1 : mov < 0 ? 0 : 0.5, tot: m.hg + m.ag });
  });
  return { rating: R, rows };
}

export function footElo(ms: Match[], k: number, hfa: number, gpe: number): number[][] {
  const R: Record<string, number> = {}; const out: number[][] = []; let tot = 0, n = 0;
  for (const m of ms) {
    if (!(m.h in R)) R[m.h] = 1500; if (!(m.a in R)) R[m.a] = 1500;
    const avgT = n < 20 ? 2.7 : tot / n; const d = R[m.h] - R[m.a] + hfa; const gd = d / 100 * gpe;
    const lh = Math.max(0.15, (avgT + gd) / 2), la = Math.max(0.15, (avgT - gd) / 2);
    out.push(outcome(grid(lh, la, 0)));
    const E = 1 / (1 + Math.pow(10, -d / 400)); const S = m.hg > m.ag ? 1 : m.hg === m.ag ? 0.5 : 0; const diff = Math.abs(m.hg - m.ag);
    const mult = diff === 0 ? 1 : 1 + Math.log(diff + 0.0) + 0.5 * 0; const sh = k * Math.max(1, mult) * (S - E);
    R[m.h] += sh; R[m.a] -= sh; tot += m.hg + m.ag; n++;
  }
  return out;
}
