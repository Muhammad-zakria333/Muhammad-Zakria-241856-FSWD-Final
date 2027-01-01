const { opening, decide } = require("../dist/folio");
const { analyse, recommend, remaining } = require("../dist/evidence");
let s = opening();
for (const c of require(
  process.env.COLLECTION === "ash"
    ? "../data/appeal.json"
    : "../data/hearing.json",
)) {
  s = decide(
    s,
    { ...c, version: s.version },
    ["record", "revise"].includes(c.action)
      ? "examiner"
      : c.action === "publish"
        ? "historian"
        : "curator",
  );
  const a = analyse(s.readings);
  console.log(
    JSON.stringify({
      version: s.version,
      phase: s.phase,
      budget: s.budget,
      total: a.total,
      denials: a.negative,
      affirmations: a.positive,
      verdict: a.verdict,
      available: remaining(s).map((t) => t.id),
      policy: s.phase === "Study" ? recommend(s) : null,
    }),
  );
}
