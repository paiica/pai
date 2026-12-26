import { pickResumeLesson } from "./resume-lesson";

describe("pickResumeLesson", () => {
  const ids = ["l1", "l2", "l3", "l4", "l5"];
  const row = (lesson_id: string, completed: boolean, minutes: number) =>
    ({ lesson_id, completed, updated_at: new Date(Date.UTC(2026, 11, 26, 10, minutes)) });

  it("starts at the first lesson when nothing was opened", () => {
    expect(pickResumeLesson(ids, [])).toBe("l1");
  });

  it("returns the last lesson opened when it isn't finished", () => {
    expect(pickResumeLesson(ids, [row("l1", true, 1), row("l3", false, 5), row("l2", true, 3)])).toBe("l3");
  });

  it("goes to the next unfinished lesson after the last one when that one is finished", () => {
    expect(pickResumeLesson(ids, [row("l1", true, 1), row("l2", true, 2), row("l3", true, 9), row("l4", true, 4)])).toBe("l5");
  });

  it("wraps back to the first unfinished lesson when nothing after the last one is left", () => {
    expect(pickResumeLesson(ids, [row("l2", true, 1), row("l3", true, 2), row("l4", true, 3), row("l5", true, 9)])).toBe("l1");
  });

  it("skips completed lessons when the student never opened anything else", () => {
    expect(pickResumeLesson(ids, [row("l1", true, 1), row("l2", true, 2)])).toBe("l3");
  });

  it("ignores progress on lessons that aren't in the outline (sublessons, unpublished)", () => {
    expect(pickResumeLesson(ids, [row("l2", false, 1), row("sub-1", false, 9)])).toBe("l2");
  });

  it("returns null when every lesson is complete or there are none", () => {
    expect(pickResumeLesson(ids, ids.map((id, i) => row(id, true, i)))).toBeNull();
    expect(pickResumeLesson([], [])).toBeNull();
  });
});
