import {
  buildDocumentChecklist, formatSpan, applicationPdfFilename, attachmentDisposition,
} from "./application-pdf-helpers";

describe("application PDF helpers", () => {
  describe("buildDocumentChecklist", () => {
    it("lists the resume as not attached when there is none", () => {
      const rows = buildDocumentChecklist({ documents: [] });
      expect(rows).toEqual([
        expect.objectContaining({ label: "Resume / CV", attached: false, fileName: null }),
      ]);
    });

    it("marks the resume and each supporting document as attached", () => {
      const rows = buildDocumentChecklist({
        documents: [
          { kind: "resume", file_name: "cv.pdf", file_size: 204800, uploaded_at: "2026-12-01T10:00:00Z" },
          { kind: null, file_name: "transcript.pdf", file_size: 1024, uploaded_at: "2026-12-02T10:00:00Z" },
          { kind: null, file_name: "reference.docx", file_size: null, uploaded_at: null },
        ],
      });
      expect(rows.map((r) => [r.label, r.attached, r.fileName])).toEqual([
        ["Resume / CV", true, "cv.pdf"],
        ["Supporting document 1", true, "transcript.pdf"],
        ["Supporting document 2", true, "reference.docx"],
      ]);
      expect(rows[0].detail).toContain("200 KB");
    });

    it("shows an open document request with nothing uploaded as not attached", () => {
      const rows = buildDocumentChecklist({ documents: [], documents_requested: true, documents_requested_at: "2026-12-03T00:00:00Z" });
      expect(rows).toHaveLength(2);
      expect(rows[1]).toEqual(expect.objectContaining({ label: "Requested supporting documents", attached: false }));
    });

    it("keeps only the latest resume if more than one is stored", () => {
      const rows = buildDocumentChecklist({
        documents: [
          { kind: "resume", file_name: "old.pdf" },
          { kind: "resume", file_name: "new.pdf" },
        ],
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].fileName).toBe("new.pdf");
    });
  });

  it("formats education and job date ranges", () => {
    expect(formatSpan("2019", "2023", false)).toBe("2019 to 2023");
    expect(formatSpan("2021-03", "", true)).toBe("2021-03 to Present");
    expect(formatSpan("", "", false)).toBe("Dates not provided");
    expect(formatSpan("2020", "", false)).toBe("From 2020");
  });

  it("names the PDF after the certification and applicant", () => {
    const name = applicationPdfFilename(
      { full_name: "Zoë O'Neil", certification: { acronym: "CAIP" } },
      new Date("2026-12-26T12:00:00Z"),
    );
    expect(name).toBe("application-caip-zoe-o-neil-2026-12-26.pdf");
  });

  it("builds a safe download header that keeps the original file name", () => {
    expect(attachmentDisposition("CV Zoë.pdf")).toBe(
      "attachment; filename=\"CV Zo_.pdf\"; filename*=UTF-8''CV%20Zo%C3%AB.pdf",
    );
    expect(attachmentDisposition("a\"b\r\nc.pdf")).toBe("attachment; filename=\"abc.pdf\"; filename*=UTF-8''abc.pdf");
    expect(attachmentDisposition("")).toContain("filename=\"download\"");
  });
});
