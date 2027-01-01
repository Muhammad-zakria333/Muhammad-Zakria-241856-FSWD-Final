// Independent checker: reads only the original collection and journal, imports no app code.
// Usage: node scripts/verify.cjs data/flood.json [journal.json]
const fs = require("node:fs");
const d = JSON.parse(fs.readFileSync(process.argv[2]));
const journal = process.argv[3]
  ? JSON.parse(fs.readFileSync(process.argv[3]))
  : [];
const L = d.length;

const all = [];
(function go(n, rows, used) {
  if (n === 2 * L) return all.push(rows.map((r) => r.slice()));
  const r = Math.floor(n / L),
    c = n % L;
  for (const f of d.fragments) {
    if (
      used.has(f.id) ||
      !f.slots.includes(c) ||
      (c === 0 && f.id !== (r ? "B" : "A"))
    )
      continue;
    for (const v of f.turn ? [0, 1] : [0]) {
      const left = f.marks[v],
        right = f.marks[1 - v];
      if ((c === 0 && left !== "^") || (c === L - 1 && right !== "$")) continue;
      if (c) {
        const p = rows[r][c - 1].right;
        if (/[\^$]/.test(p + left) || (p !== left && p !== "?" && left !== "?"))
          continue;
      }
      rows[r].push({ id: f.id, v, right });
      used.add(f.id);
      go(n + 1, rows, used);
      used.delete(f.id);
      rows[r].pop();
    }
  }
})(0, [[], []], new Set());

const rowOf = (w, id) => w.findIndex((r) => r.some((x) => x.id === id));
const truth = (w, k) => {
  if (k.kind === "upper") return rowOf(w, k.a) === 0;
  if (k.kind === "turned") return !!w.flat().find((x) => x.id === k.a).v;
  const same = rowOf(w, k.a) === rowOf(w, k.b);
  const pos = (id) => w.flat().findIndex((x) => x.id === id);
  return k.kind === "same" ? same : same && pos(k.a) < pos(k.b);
};
const denial = (w) => truth(w, { kind: "same", a: "Q", b: "N" });
const legal = all.filter(
  (w) =>
    new Set(d.cards.filter((c) => truth(w, c) !== c.yes).map((c) => c.box))
      .size <= d.allowance,
);
const readings = {};
for (const e of journal) {
  const c = e.command;
  if (c.action === "record" || c.action === "revise")
    readings[c.test] = c.answer;
}
const pool = legal.filter((w) =>
  Object.entries(readings).every(
    ([id, a]) =>
      a === "blank" ||
      (truth(
        w,
        d.tests.find((t) => t.id === id),
      )
        ? "yes"
        : "no") === a,
  ),
);
const no = pool.filter(denial).length,
  yes = pool.length - no;
console.log({
  placementsChecked: all.length,
  survivors: pool.length,
  denials: no,
  affirmations: yes,
  verdict: !pool.length
    ? "Conflict"
    : !no
      ? "Affirmed"
      : !yes
        ? "Denied"
        : "Disputed",
});

// Independent policy for every first decision at the opening state
const memo = new Map();
let states = 0;
function solve(set, tests, money, blank) {
  const key = [
    set.map((w) => legal.indexOf(w)),
    tests.map((t) => t.id),
    money,
    blank,
  ].join("|");
  if (memo.has(key)) return memo.get(key);
  states++;
  const n = set.filter(denial).length,
    pairs = n * (set.length - n);
  const options = [{ id: "STOP", worst: pairs, mean: pairs, cost: 0 }];
  if (pairs)
    for (const t of tests.filter((t) => t.cost <= money)) {
      const rest = tests.filter(
        (u) => u !== t && !u.patches.some((p) => t.patches.includes(p)),
      );
      const o = { id: t.id, worst: 0, mean: 0, cost: t.cost };
      const branches = [true, false].map((a) => [
        set.filter((w) => truth(w, t) === a),
        blank,
      ]);
      if (blank) branches.push([set, false]);
      branches.forEach(([next, stillBlank], i) => {
        if (!next.length) return;
        const p =
          i === 2 ? 0.2 : ((blank ? 0.8 : 1) * next.length) / set.length;
        const best = solve(next, rest, money - t.cost, stillBlank)[0];
        o.worst = Math.max(o.worst, best.worst);
        o.mean += p * best.mean;
        o.cost += p * best.cost;
      });
      options.push(o);
    }
  const near = (a, b) => (Math.abs(a - b) > 1e-9 ? a - b : 0);
  options.sort(
    (a, b) =>
      a.worst - b.worst ||
      near(a.mean, b.mean) ||
      near(a.cost, b.cost) ||
      (a.id === "STOP" ? -1 : b.id === "STOP" ? 1 : a.id < b.id ? -1 : 1),
  );
  memo.set(key, options);
  return options;
}
const start = performance.now();
console.table(solve(legal, d.tests, d.budget, true));
console.log({ states, ms: Math.round(performance.now() - start) });
