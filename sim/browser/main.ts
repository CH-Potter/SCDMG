// Cross-browser determinism check (docs/pvp-feasibility.md §1.4). Replays every game of the golden
// sim (sim/golden.json, recorded under Node's V8) in whatever browser opens this page, with the very
// same sim code (sim/play.ts), and compares each game's fingerprints: the winner, VP, command count,
// a hash of every command the AIs chose, and a hash of the final state. Online play is lockstep, so
// both players' browsers must agree on every one of them, to the last bit.
//
// Built into one self-contained HTML file by sim/browser.mjs (`npm run sim:browser`).

import golden from "../golden.json";
import { playGame, type Job } from "../play";

type Fingerprint = { winner: unknown; vp: number[]; cmds: number; hash?: string; stateHash?: string; error?: string };

interface GameCheck {
  key: string;
  ok: boolean;
  /** The fields that differ: "hash: c4088c40 → 1234abcd". */
  diffs: string[];
}

export interface CheckReport {
  userAgent: string;
  total: number;
  identical: number;
  ms: number;
  games: GameCheck[];
}

const FIELDS = ["winner", "vp", "cmds", "hash", "stateHash", "error"] as const;

function jobOf(key: string, id: number): Job {
  const [mode, pair, missionId, mapId, seed] = key.split("|") as [Job["mode"], string, string, string, string];
  const [a, b] = pair.split("-") as Job["factions"];
  return { id, mode, factions: [a, b], missionId, mapId, seed: Number(seed) };
}

function compare(key: string, want: Fingerprint, got: Fingerprint): GameCheck {
  const diffs: string[] = [];
  for (const f of FIELDS) {
    const w = JSON.stringify(want[f] ?? null);
    const g = JSON.stringify(got[f] ?? null);
    if (w !== g) diffs.push(`${f}: ${w} → ${g}`);
  }
  return { key, ok: diffs.length === 0, diffs };
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sleep = () => new Promise<void>((r) => setTimeout(r, 0));

async function run(): Promise<void> {
  const entries = Object.entries(golden as Record<string, Fingerprint>);
  const games: GameCheck[] = [];
  const t0 = performance.now();
  $("#ua").textContent = navigator.userAgent;
  for (const [i, [key, want]] of entries.entries()) {
    $("#progress").textContent = `Playing game ${i + 1} of ${entries.length}…`;
    $<HTMLProgressElement>("#bar").value = i / entries.length;
    await sleep(); // let the page paint
    let got: Fingerprint;
    try {
      const r = playGame(jobOf(key, i));
      got = { winner: r.winner, vp: r.vp, cmds: r.cmds, hash: r.hash, stateHash: r.stateHash };
    } catch (e) {
      got = { winner: null, vp: [0, 0], cmds: 0, error: String(e instanceof Error ? e.message : e) };
    }
    const c = compare(key, want, got);
    games.push(c);
    if (!c.ok) {
      const li = document.createElement("li");
      li.innerHTML = `<code>${esc(key)}</code><br>${c.diffs.map(esc).join("<br>")}`;
      $("#diffs").append(li);
    }
  }
  const identical = games.filter((g) => g.ok).length;
  const report: CheckReport = { userAgent: navigator.userAgent, total: games.length, identical, ms: Math.round(performance.now() - t0), games };
  $<HTMLProgressElement>("#bar").value = 1;
  $("#progress").textContent = `Done in ${(report.ms / 1000).toFixed(1)} s.`;
  const verdict = $("#verdict");
  verdict.textContent = identical === games.length ? `✔ ${identical}/${games.length} games identical` : `✘ ${games.length - identical} of ${games.length} games differ`;
  verdict.className = identical === games.length ? "good" : "bad";
  (window as unknown as { __determinism: CheckReport }).__determinism = report;

  // Served by sim/browser.mjs: hand the result back to the terminal that started the check.
  const label = new URLSearchParams(location.search).get("report");
  if (label && location.protocol.startsWith("http")) {
    await fetch(`./result?label=${encodeURIComponent(label)}`, { method: "POST", body: JSON.stringify(report) }).catch(() => {});
  }
}

$("#start").addEventListener("click", () => {
  $<HTMLButtonElement>("#start").disabled = true;
  void run();
});
if (new URLSearchParams(location.search).has("report") || new URLSearchParams(location.search).has("auto")) $("#start").click();
