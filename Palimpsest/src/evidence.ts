import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
type Strip = {
  id: string;
  words: string;
  slots: number[];
  marks: string;
  ink: number;
  fibres: number;
  level: number;
  turn: boolean;
};
type Fact = { kind: string; a: string; b: string };
type Probe = Fact & { id: string; cost: number; patches: string[] };
type Collection = {
  name: string;
  length: number;
  budget: number;
  allowance: number;
  fragments: Strip[];
  cards: (Fact & { box: string; yes: boolean })[];
  tests: Probe[];
};
export type Reading = { test: string; answer: string; revision: number };
export type Position = { budget: number; readings: Reading[] };
const load = (name: string) =>
  JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
const chosen = process.env.COLLECTION || "flood";
if (!/^[a-z0-9-]{1,40}$/.test(chosen)) throw Error("Invalid collection name");
export function validate(c: Collection): Collection {
  const need = (ok: boolean, why: string) => {
    if (!ok) throw Error("Invalid collection: " + why);
  };
  need(
    Number.isInteger(c.length) && c.length >= 4 && c.length <= 7,
    "row length 4-7",
  );
  need(c.fragments.length === 2 * c.length, "fragments must fill both rows");
  need(c.cards.length <= 12, "at most 12 cards");
  need(c.tests.length <= 10, "at most 10 inspections");
  need(
    Number.isInteger(c.budget) && c.budget >= 0 && c.budget <= 6,
    "budget 0-6",
  );
  need(Number.isInteger(c.allowance) && c.allowance >= 0, "allowance");
  const ids = new Set(c.fragments.map((f) => f.id));
  need(ids.size === c.fragments.length, "duplicate fragment");
  need(
    ids.has("A") && ids.has("B") && ids.has("Q") && ids.has("N"),
    "A, B, Q, N required",
  );
  need(
    new Set(c.tests.map((t) => t.id)).size === c.tests.length,
    "duplicate inspection",
  );
  need(
    c.tests.every((t) => Number.isInteger(t.cost) && t.cost > 0),
    "positive integer costs",
  );
  for (const r of [...c.cards, ...c.tests]) {
    need(
      ["upper", "same", "turned", "before"].includes(r.kind),
      "unknown claim",
    );
    need(
      ids.has(r.a) && (!["same", "before"].includes(r.kind) || ids.has(r.b)),
      "unknown fragment in claim",
    );
  }
  return c;
}
export const collection: Collection = validate(load(chosen));
export const model = load("model");
const revision = createHash("sha256")
  .update(JSON.stringify(collection))
  .digest("hex")
  .slice(0, 12);
export function probability(s: { ink: number; fibres: number; gap: number }) {
  const z = [1, s.ink / 100, s.fibres / 100, s.gap / 25].reduce(
    (n, x, i) => n + x * model.w[i],
    0,
  );
  return 1 / (1 + Math.exp(-z));
}
type Tile = Strip & { reverse: boolean; left: string; right: string };
type Rows = Tile[][];
export function holds(rows: Rows, rule: Fact) {
  const a = rows.findIndex((row) => row.some((t) => t.id === rule.a));
  const b = rows.findIndex((row) => row.some((t) => t.id === rule.b));
  switch (rule.kind) {
    case "upper":
      return a === 0;
    case "same":
      return a === b;
    case "turned":
      return rows[a].some((t) => t.id === rule.a && t.reverse);
    case "before":
      return (
        a === b &&
        rows.flat().findIndex((t) => t.id === rule.a) <
          rows.flat().findIndex((t) => t.id === rule.b)
      );
    default:
      return false;
  }
}
export const join = (left: string, right: string) =>
  !/[\^$]/.test(left + right) &&
  (left === "?" || right === "?" || left === right);
function edge(a: Tile, b: Tile) {
  const x = {
    ink: 100 - Math.abs(a.ink - b.ink),
    fibres: 100 - Math.abs(a.fibres - b.fibres),
    gap: Math.abs(a.level - b.level),
  };
  return { from: a.id, to: b.id, ...x, p: probability(x) };
}
function describe(rows: Rows) {
  const disagreedCards = collection.cards.filter(
    (c) => holds(rows, c) !== c.yes,
  );
  const rejected = [...new Set(disagreedCards.map((c) => c.box))];
  const seams = rows.flatMap((row) =>
    row.slice(1).map((b, i) => edge(row[i], b)),
  );
  const names = rows.map((row) =>
    row.map((t) => t.id + (t.reverse ? "-" : "+")),
  );
  const key = names.map((row) => row.join(".")).join("/");
  const score = seams.reduce(
    (n, e) => n + Math.log(Math.min(1 - 1e-9, Math.max(e.p, 1e-9))),
    0,
  );
  const denied = holds(rows, { kind: "same", a: "Q", b: "N" });
  return {
    key,
    names,
    denied,
    rejected,
    disagreedCards,
    score,
    seams,
    lines: rows.map((r) => r.map((t) => t.words).join(" ")),
    answers: Object.fromEntries(
      collection.tests.map((t) => [t.id, holds(rows, t) ? "yes" : "no"]),
    ),
  };
}
type World = ReturnType<typeof describe>;
function enumerate() {
  const out: World[] = [];
  const size = collection.length;
  const used = new Set<string>(),
    rows: Rows = [[], []];
  function visit(n: number) {
    if (n === 2 * size) {
      const w = describe(rows);
      if (w.rejected.length <= collection.allowance) out.push(w);
      return;
    }
    const col = n % size,
      r = Math.floor(n / size),
      line = rows[r];
    for (const s of collection.fragments) {
      if (
        used.has(s.id) ||
        !s.slots.includes(col) ||
        (col === 0 && s.id !== (r === 0 ? "A" : "B"))
      )
        continue;
      for (const reverse of s.turn ? [false, true] : [false]) {
        const left = s.marks[reverse ? 1 : 0],
          right = s.marks[reverse ? 0 : 1];
        if (col && !join(line[col - 1].right, left)) continue;
        if ((!col && left !== "^") || (col === size - 1 && right !== "$"))
          continue;
        line.push({ ...s, reverse, left, right });
        used.add(s.id);
        visit(n + 1);
        used.delete(s.id);
        line.pop();
      }
    }
  }
  visit(0);
  return out.sort(
    (a, b) => b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}
const worlds = enumerate();
function survivors(readings: Reading[]) {
  return worlds.filter((w) =>
    readings.every(
      (r) => r.answer === "blank" || w.answers[r.test] === r.answer,
    ),
  );
}
export function inspect(key: string, readings: Reading[]) {
  return survivors(readings).find((w) => w.key === key) ?? null;
}
// Says why a hand-built arrangement is rejected
export function reasons(key: string, readings: Reading[]): string[] {
  const parts = key.split("/").map((r) => r.split("."));
  const size = collection.length;
  if (parts.length !== 2 || parts.some((r) => r.length !== size))
    return ["Use two rows of " + size + " fragments separated by /"];
  const out: string[] = [];
  const seen = new Set<string>();
  const rows: Rows = [[], []];
  parts.forEach((row, r) =>
    row.forEach((token, col) => {
      const m = /^(.+)([+-])$/.exec(token);
      const s = collection.fragments.find((f) => f.id === m?.[1]);
      if (!m || !s) return void out.push("Unknown fragment " + token);
      const reverse = m[2] === "-";
      const left = s.marks[reverse ? 1 : 0],
        right = s.marks[reverse ? 0 : 1];
      const where = s.id + " in " + (r ? "Dusk" : "Dawn") + " column " + col;
      if (seen.has(s.id)) out.push(s.id + " is used twice");
      seen.add(s.id);
      if (!s.slots.includes(col))
        out.push(where + " is not a permitted position");
      if (reverse && !s.turn) out.push(s.id + " cannot be turned");
      if (col === 0 && s.id !== (r ? "B" : "A"))
        out.push(where + ": wrong opening fragment");
      if (col === 0 && left !== "^") out.push(where + ": left margin needs ^");
      if (col === size - 1 && right !== "$")
        out.push(where + ": right margin needs $");
      const prev = rows[r][col - 1];
      if (prev && !join(prev.right, left))
        out.push(
          "Edges " +
            prev.id +
            " and " +
            s.id +
            " do not match (" +
            prev.right +
            " / " +
            left +
            ")",
        );
      rows[r].push({ ...s, reverse, left, right });
    }),
  );
  if (out.length) return out;
  const boxes = describe(rows).rejected;
  if (boxes.length > collection.allowance)
    out.push("Too many disputed boxes: " + boxes.join(", "));
  for (const x of readings) {
    const t = collection.tests.find((q) => q.id === x.test);
    if (
      t &&
      x.answer !== "blank" &&
      (holds(rows, t) ? "yes" : "no") !== x.answer
    )
      out.push("Contradicts inspection " + t.id + " = " + x.answer);
  }
  return out;
}
function counts(pool: World[]) {
  const negative = pool.filter((w) => w.denied).length;
  return {
    negative,
    positive: pool.length - negative,
    pairs: negative * (pool.length - negative),
  };
}
export function analyse(readings: Reading[]) {
  const pool = survivors(readings);
  const { negative, positive, pairs } = counts(pool);
  const verdict = !pool.length
    ? "Conflict"
    : !negative
      ? "Affirmed"
      : !positive
        ? "Denied"
        : "Disputed";
  const sample = pool.slice(0, 12);
  const weights = pool.map((w) => Math.exp(w.score - (pool[0]?.score || 0)));
  const mass = weights.reduce((a, b) => a + b, 0);
  return {
    verdict,
    collectionRevision: revision,
    modelRevision: model.version as string,
    negative,
    positive,
    pairs,
    total: pool.length,
    transcriptions: new Set(pool.map((w) => JSON.stringify(w.lines))).size,
    explanation: explanation(readings, verdict),
    confidence: mass
      ? weights.filter((_, i) => pool[i].denied).reduce((a, b) => a + b, 0) /
        mass
      : null,
    candidates: sample.map(({ key, score, denied, lines }) => ({
      key,
      score,
      denied,
      lines,
    })),
    strongestDenial: pool.find((w) => w.denied),
    strongestAffirmation: pool.find((w) => !w.denied),
    contrast: pool.find((w) => w.denied !== pool[0].denied)?.key,
  };
}
export function remaining(s: Position & { pending?: string }) {
  const used = collection.tests.filter(
    (t) => s.readings.some((r) => r.test === t.id) || s.pending === t.id,
  );
  const patches = used.flatMap((t) => t.patches);
  return collection.tests.filter(
    (t) =>
      t.cost <= s.budget &&
      !s.readings.some((r) => r.test === t.id) &&
      s.pending !== t.id &&
      !t.patches.some((p) => patches.includes(p)),
  );
}
function explanation(readings: Reading[], verdict: string) {
  const rs = readings
    .filter((r) => r.answer !== "blank")
    .sort((a, b) => (a.test < b.test ? -1 : 1));
  const subsets: Reading[][] = [];
  function pick(start: number, left: number, chosen: Reading[]) {
    if (!left) {
      subsets.push(chosen);
      return;
    }
    for (let i = start; i <= rs.length - left; i++)
      pick(i + 1, left - 1, [...chosen, rs[i]]);
  }
  for (let n = 0; n <= rs.length; n++) pick(0, n, []);
  const classify = (r: Reading[]) => {
    const p = survivors(r),
      c = counts(p);
    return !p.length
      ? "Conflict"
      : !c.negative
        ? "Affirmed"
        : !c.positive
          ? "Denied"
          : "Disputed";
  };
  const minimum =
    verdict === "Disputed"
      ? undefined
      : subsets.find((r) => classify(r) === verdict)?.map((r) => r.test);
  const withdrawal =
    verdict === "Conflict"
      ? (subsets
          .find((r) => survivors(rs.filter((x) => !r.includes(x))).length > 0)
          ?.map((r) => r.test) ?? null)
      : undefined;
  return { minimum, withdrawal, subsetsEnumerated: subsets.length };
}
export function recommend(s: Position) {
  type Choice = {
    id: string;
    worst: number;
    mean: number;
    cost: number;
    branches: {
      answer: string;
      size: number;
      pairs: number;
      probability: number;
      next: string;
    }[];
  };
  const cache = new Map<string, Choice[]>();
  const cmp = (a: Choice, b: Choice) =>
    a.worst - b.worst ||
    (Math.abs(a.mean - b.mean) > 1e-9 ? a.mean - b.mean : 0) ||
    (Math.abs(a.cost - b.cost) > 1e-9 ? a.cost - b.cost : 0) ||
    (a.id === b.id
      ? 0
      : a.id === "STOP"
        ? -1
        : b.id === "STOP"
          ? 1
          : a.id < b.id
            ? -1
            : 1);
  function choose(
    pool: World[],
    tests: Probe[],
    credits: number,
    blank: boolean,
  ): Choice[] {
    const key = JSON.stringify([
      pool.map((w) => w.key),
      tests.map((t) => t.id),
      credits,
      blank,
    ]);
    const old = cache.get(key);
    if (old) return old;
    const pairs = counts(pool).pairs;
    const result: Choice[] = [
      { id: "STOP", worst: pairs, mean: pairs, cost: 0, branches: [] },
    ];
    if (pairs)
      for (const t of tests) {
        if (t.cost > credits) continue;
        const rest = tests.filter(
          (u) => u !== t && !u.patches.some((p) => t.patches.includes(p)),
        );
        const c: Choice = {
          id: t.id,
          worst: 0,
          mean: 0,
          cost: t.cost,
          branches: [],
        };
        for (const answer of blank ? ["yes", "no", "blank"] : ["yes", "no"]) {
          const next =
            answer === "blank"
              ? pool
              : pool.filter((w) => w.answers[t.id] === answer);
          if (!next.length) continue;
          const probability =
            answer === "blank"
              ? 0.2
              : ((blank ? 0.8 : 1) * next.length) / pool.length;
          const best = choose(
            next,
            rest,
            credits - t.cost,
            blank && answer !== "blank",
          )[0];
          c.worst = Math.max(c.worst, best.worst);
          c.mean += probability * best.mean;
          c.cost += probability * best.cost;
          c.branches.push({
            answer,
            size: next.length,
            pairs: best.worst,
            probability,
            next: best.id,
          });
        }
        result.push(c);
      }
    result.sort(cmp);
    cache.set(key, result);
    return result;
  }
  const choices = choose(
    survivors(s.readings),
    remaining(s),
    s.budget,
    !s.readings.some((r) => r.answer === "blank"),
  );
  return { choices, states: cache.size };
}
