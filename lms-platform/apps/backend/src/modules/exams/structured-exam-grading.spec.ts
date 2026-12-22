import {
  gradeAutoAnswer,
  seededShuffle,
  hashStringToSeed,
  AUTO_GRADABLE_TYPES,
  MANUAL_REVIEW_TYPES,
  GradableQuestion,
} from "./structured-exam-grading";

function q(type: string, points: number, options: GradableQuestion["options"]): GradableQuestion {
  return { id: "q1", type, points, options };
}

describe("structured-exam-grading — type classification", () => {
  it("has no overlap between auto-gradable and manual-review types", () => {
    for (const t of AUTO_GRADABLE_TYPES) expect(MANUAL_REVIEW_TYPES.has(t)).toBe(false);
  });
});

describe("gradeAutoAnswer — mcq_single / true_false / dropdown", () => {
  const question = q("mcq_single", 10, [
    { id: "a", text: "A", is_correct: false, sort_order: 0, match_text: null },
    { id: "b", text: "B", is_correct: true, sort_order: 1, match_text: null },
  ]);

  it("awards full points for the correct option", () => {
    expect(gradeAutoAnswer(question, "b")).toEqual({ is_correct: true, points_awarded: 10 });
  });

  it("awards zero for an incorrect option", () => {
    expect(gradeAutoAnswer(question, "a")).toEqual({ is_correct: false, points_awarded: 0 });
  });

  it("awards zero for no answer", () => {
    expect(gradeAutoAnswer(question, null)).toEqual({ is_correct: false, points_awarded: 0 });
  });
});

describe("gradeAutoAnswer — mcq_multiple (exact-set-match, no partial credit)", () => {
  const question = q("mcq_multiple", 10, [
    { id: "a", text: "A", is_correct: true, sort_order: 0, match_text: null },
    { id: "b", text: "B", is_correct: true, sort_order: 1, match_text: null },
    { id: "c", text: "C", is_correct: false, sort_order: 2, match_text: null },
  ]);

  it("awards full points for an exact match", () => {
    expect(gradeAutoAnswer(question, ["a", "b"])).toEqual({ is_correct: true, points_awarded: 10 });
  });

  it("awards zero for a subset (missing a correct option)", () => {
    expect(gradeAutoAnswer(question, ["a"])).toEqual({ is_correct: false, points_awarded: 0 });
  });

  it("awards zero for a superset (extra incorrect option included)", () => {
    expect(gradeAutoAnswer(question, ["a", "b", "c"])).toEqual({ is_correct: false, points_awarded: 0 });
  });

  it("awards zero for an empty selection", () => {
    expect(gradeAutoAnswer(question, [])).toEqual({ is_correct: false, points_awarded: 0 });
  });
});

describe("gradeAutoAnswer — matching (proportional partial credit)", () => {
  const question = q("matching", 10, [
    { id: "a", text: "A", is_correct: false, sort_order: 0, match_text: "1" },
    { id: "b", text: "B", is_correct: false, sort_order: 1, match_text: "2" },
  ]);

  it("awards full points when every pair is correct", () => {
    expect(gradeAutoAnswer(question, { a: "1", b: "2" })).toEqual({ is_correct: true, points_awarded: 10 });
  });

  it("awards proportional credit for a partially correct set of pairs", () => {
    expect(gradeAutoAnswer(question, { a: "1", b: "x" })).toEqual({ is_correct: false, points_awarded: 5 });
  });

  it("awards zero when nothing matches", () => {
    expect(gradeAutoAnswer(question, { a: "x", b: "y" })).toEqual({ is_correct: false, points_awarded: 0 });
  });
});

describe("gradeAutoAnswer — ordering (proportional partial credit)", () => {
  const question = q("ordering", 9, [
    { id: "a", text: "A", is_correct: false, sort_order: 0, match_text: null },
    { id: "b", text: "B", is_correct: false, sort_order: 1, match_text: null },
    { id: "c", text: "C", is_correct: false, sort_order: 2, match_text: null },
  ]);

  it("awards full points for the exact canonical order", () => {
    expect(gradeAutoAnswer(question, ["a", "b", "c"])).toEqual({ is_correct: true, points_awarded: 9 });
  });

  it("awards proportional credit for some correct positions", () => {
    expect(gradeAutoAnswer(question, ["a", "c", "b"])).toEqual({ is_correct: false, points_awarded: 3 });
  });
});

describe("gradeAutoAnswer — fill_blank (case/whitespace-insensitive, multi-answer)", () => {
  const question = q("fill_blank", 5, [
    { id: "a", text: "Paris", is_correct: true, sort_order: 0, match_text: null },
    { id: "b", text: "paris, france", is_correct: true, sort_order: 1, match_text: null },
  ]);

  it("matches ignoring case and surrounding whitespace", () => {
    expect(gradeAutoAnswer(question, "  PARIS  ")).toEqual({ is_correct: true, points_awarded: 5 });
  });

  it("matches an alternate acceptable answer", () => {
    expect(gradeAutoAnswer(question, "Paris, France")).toEqual({ is_correct: true, points_awarded: 5 });
  });

  it("rejects a wrong answer", () => {
    expect(gradeAutoAnswer(question, "London")).toEqual({ is_correct: false, points_awarded: 0 });
  });
});

describe("gradeAutoAnswer — manual-review types never auto-score", () => {
  it.each(["open_short", "open_long", "essay", "code", "html"])("%s returns a null grade", (type) => {
    const question = q(type, 10, []);
    expect(gradeAutoAnswer(question, "anything")).toEqual({ is_correct: null, points_awarded: null });
  });
});

describe("seededShuffle / hashStringToSeed", () => {
  it("is deterministic for the same seed string", () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(arr, "attempt-123:section-1")).toEqual(seededShuffle(arr, "attempt-123:section-1"));
  });

  it("produces different orders for different seeds (not a no-op shuffle)", () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    const a = seededShuffle(arr, "attempt-123:section-1");
    const b = seededShuffle(arr, "attempt-999:section-1");
    expect(a).not.toEqual(b);
  });

  it("never drops or duplicates elements", () => {
    const arr = [1, 2, 3, 4, 5];
    const shuffled = seededShuffle(arr, "seed");
    expect([...shuffled].sort()).toEqual([...arr].sort());
  });

  it("hashStringToSeed is a pure deterministic function", () => {
    expect(hashStringToSeed("abc")).toBe(hashStringToSeed("abc"));
    expect(hashStringToSeed("abc")).not.toBe(hashStringToSeed("abd"));
  });
});
