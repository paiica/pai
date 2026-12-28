import {
  assessmentKindCreateDefaults,
  normalizeAssessmentKindUpdate,
  resolveAssessmentKind,
} from "./lesson-assessment-kind";

describe("lesson assessment kind", () => {
  describe("resolveAssessmentKind", () => {
    it("keeps a kind that fits the lesson type", () => {
      expect(resolveAssessmentKind("assignment", "project")).toBe("project");
      expect(resolveAssessmentKind("quiz", "course_exam")).toBe("course_exam");
    });

    it("drops a kind on the wrong type, an unknown kind, or none", () => {
      expect(resolveAssessmentKind("quiz", "project")).toBeNull();
      expect(resolveAssessmentKind("assignment", "course_exam")).toBeNull();
      expect(resolveAssessmentKind("reading", "project")).toBeNull();
      expect(resolveAssessmentKind("quiz", "final")).toBeNull();
      expect(resolveAssessmentKind("quiz", undefined)).toBeNull();
      expect(resolveAssessmentKind("quiz", null)).toBeNull();
    });
  });

  describe("normalizeAssessmentKindUpdate", () => {
    it("leaves a payload that touches neither type nor kind alone", () => {
      const data: Record<string, any> = { title: "x" };
      normalizeAssessmentKindUpdate(data, { type: "quiz", assessment_kind: "course_exam" });
      expect(data).toEqual({ title: "x" });
    });

    it("sets a kind that fits the stored type", () => {
      const data: Record<string, any> = { assessment_kind: "project" };
      normalizeAssessmentKindUpdate(data, { type: "assignment", assessment_kind: null });
      expect(data.assessment_kind).toBe("project");
    });

    it("clears the kind when the type changes to one it no longer fits", () => {
      const data: Record<string, any> = { type: "quiz" };
      normalizeAssessmentKindUpdate(data, { type: "assignment", assessment_kind: "project" });
      expect(data.assessment_kind).toBeNull();
    });

    it("changes type and kind together (Project -> Course exam)", () => {
      const data: Record<string, any> = { type: "quiz", assessment_kind: "course_exam" };
      normalizeAssessmentKindUpdate(data, { type: "assignment", assessment_kind: "project" });
      expect(data).toEqual({ type: "quiz", assessment_kind: "course_exam" });
    });

    it("clears the kind when asked (back to a plain quiz)", () => {
      const data: Record<string, any> = { type: "quiz", assessment_kind: null };
      normalizeAssessmentKindUpdate(data, { type: "quiz", assessment_kind: "course_exam" });
      expect(data.assessment_kind).toBeNull();
    });
  });

  it("starts a course exam at one attempt with a 60-minute limit", () => {
    expect(assessmentKindCreateDefaults("course_exam")).toEqual({ max_attempts: 1, time_limit_minutes: 60 });
    expect(assessmentKindCreateDefaults("project")).toEqual({});
    expect(assessmentKindCreateDefaults(null)).toEqual({});
  });
});
