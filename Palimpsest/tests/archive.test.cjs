const { test } = require("node:test");
const assert = require("node:assert/strict");
const { opening, decide } = require("../dist/folio");
const {
  collection,
  join,
  probability,
  analyse,
  remaining,
  inspect,
} = require("../dist/evidence");
test("edge", () => assert.ok(join("x", "x")));
test("different colours", () => assert.equal(join("z", "x"), false));
test("unknown", () => assert.ok(join("?", "a")));
test("range", () => {
  const p = probability({ ink: 45, fibres: 70, gap: 8 });
  assert.ok(p > 0 && p < 1);
});
test("opening account", () =>
  assert.equal(opening().budget, collection.budget));
test("start", () =>
  assert.equal(
    decide(opening(), { version: 0, action: "open" }, "curator").phase,
    "Study",
  ));
test("inspection catalogue", () => assert.ok(remaining(opening()).length > 0));
test("inspect", () => {
  const f = analyse([]);
  assert.ok(inspect(f.candidates[0].key, []));
});
const { recommend } = require("../dist/evidence");
const step = (s, action, extra = {}, actor = "curator") =>
  decide(s, { action, version: s.version, ...extra }, actor);
const study = () => step(opening(), "open");
const pending = () => step(study(), "authorise", { test: "T4" });
const recorded = (answer = "yes") =>
  step(pending(), "record", { test: "T4", answer }, "examiner");
const final = () =>
  step(
    step(recorded(), "authorise", { test: "T5" }),
    "record",
    { test: "T5", answer: "no" },
    "examiner",
  );
for (const [name, a, b, expected] of [
  ["left margin", "^", "?", false],
  ["right margin", "?", "$", false],
  ["same margin", "$", "$", false],
  ["double unknown", "?", "?", true],
])
  test(name, () => assert.equal(join(a, b), expected));
test("sealed version", () => assert.equal(opening().version, 0));
test("wrong role", () =>
  assert.throws(() => step(opening(), "open", {}, "examiner")));
test("stale version", () =>
  assert.throws(() =>
    decide(study(), { action: "submit", version: 0 }, "curator"),
  ));
test("extraneous payload", () =>
  assert.throws(() => step(opening(), "open", { test: "T4" })));
test("pending cost", () => assert.equal(pending().budget, 3));
test("pending patch", () =>
  assert.ok(!remaining(pending()).some((t) => t.id === "T2")));
test("wrong pending id", () =>
  assert.throws(() =>
    step(pending(), "record", { test: "T5", answer: "yes" }, "examiner"),
  ));
test("blank spends", () => assert.equal(recorded("blank").budget, 3));
test("blank does not filter", () =>
  assert.equal(analyse(recorded("blank").readings).total, 32));
test("second blank rejected", () =>
  assert.throws(() =>
    step(
      step(recorded("blank"), "authorise", { test: "T5" }),
      "record",
      { test: "T5", answer: "blank" },
      "examiner",
    ),
  ));
test("blank revision rejected", () =>
  assert.throws(() =>
    step(
      recorded("blank"),
      "revise",
      { test: "T4", answer: "yes", reason: "check" },
      "examiner",
    ),
  ));
test("same answer rejected", () =>
  assert.throws(() =>
    step(
      recorded(),
      "revise",
      { test: "T4", answer: "yes", reason: "check" },
      "examiner",
    ),
  ));
test("revision budget unchanged", () =>
  assert.equal(
    step(
      recorded(),
      "revise",
      { test: "T4", answer: "no", reason: "check" },
      "examiner",
    ).budget,
    3,
  ));
test("revision increment", () =>
  assert.equal(
    step(
      recorded(),
      "revise",
      { test: "T4", answer: "no", reason: "check" },
      "examiner",
    ).readings[0].revision,
    2,
  ));
test("flood opening counts", () =>
  assert.deepEqual([analyse([]).negative, analyse([]).positive], [16, 16]));
test("first reading counts", () =>
  assert.equal(analyse(recorded().readings).total, 8));
test("second reading counts", () =>
  assert.equal(analyse(final().readings).total, 4));
test("second reading verdict", () =>
  assert.equal(analyse(final().readings).verdict, "Affirmed"));
test("minimum evidence", () =>
  assert.deepEqual(analyse(final().readings).explanation.minimum, [
    "T4",
    "T5",
  ]));
test("opening policy", () =>
  assert.equal(recommend(study()).choices[0].id, "T6"));
test("settled policy", () =>
  assert.equal(recommend(final()).choices[0].id, "STOP"));
test("published immutable", () =>
  assert.throws(() =>
    step(step(step(final(), "submit"), "publish", {}, "historian"), "open"),
  ));
