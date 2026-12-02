import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
export const here = path.dirname(fileURLToPath(import.meta.url)); export const root = path.resolve(here, "../..");
export const FX = path.join(root, "tests/fixtures");
export const snapshot = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/data/snapshot.json"), "utf8"));
const res = (body, ok = true, status = 200) => ({ ok, status, json: async () => JSON.parse(body), text: async () => body });
/** Lokales fetch: bildet die Live-URLs auf gespeicherte Rohdaten (Stand 02.12.2026 16:12) ab. */
export function localFetch(log = []) {
  return async (url) => {
    log.push(url); let m, f;
    if ((m = url.match(/openligadb\.de\/getmatchdata\/(\w+)\/2026$/))) f = `${m[1]}_2026.json`;
    else if ((m = url.match(/soccer\/([\w.]+)\/scoreboard\?dates=(\d{6})&limit=500/))) f = `esp/${m[1]}_${m[2]}.json`;
    else if ((m = url.match(/football\/nfl\/scoreboard\?dates=\d+&seasontype=2&week=(\d+)/))) f = `espn_nfl_scoreboard_w${m[1]}.json`;
    else if (/football\/nfl\/injuries/.test(url)) f = "espn_nfl_injuries.json";
    else if (/nfldata\/master\/data\/games\.csv/.test(url)) f = "games.csv";
    if (!f || !fs.existsSync(path.join(FX, f))) return res("", false, 404);
    return res(fs.readFileSync(path.join(FX, f), "utf8"));
  };
}
export const NOW = new Date("2026-12-02T16:15:00+01:00");
