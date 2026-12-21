import { BadRequestException } from "@nestjs/common";
import AdmZip = require("adm-zip");
import { ContentImportService } from "./content-import.service";

// Builds SCORM packages in memory with the same zip library the service reads
// them with, so an upgrade of that library that changes how entries are read
// fails here rather than on a professor's upload.
function scormZip(files: Record<string, string>): Buffer {
  const zip = new AdmZip();
  for (const [name, body] of Object.entries(files)) zip.addFile(name, Buffer.from(body));
  return zip.toBuffer();
}

const manifest = `<?xml version="1.0"?>
<manifest identifier="m1">
  <organizations default="org1">
    <organization identifier="org1">
      <title>Prompting Basics</title>
      <item identifier="i1" identifierref="r1"><title>Lesson 1</title></item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="r1" type="webcontent" href="index.html" />
  </resources>
</manifest>`;

describe("ContentImportService — SCORM packages", () => {
  function buildService() {
    const uploads = {
      uploadBufferAtExactKey: jest.fn().mockImplementation((_buf: Buffer, key: string) => Promise.resolve(`https://cdn.test/${key}`)),
    } as any;
    return { service: new ContentImportService(uploads), uploads };
  }

  it("reads the title and launch file from imsmanifest.xml", () => {
    const { service } = buildService();
    const zip = scormZip({ "imsmanifest.xml": manifest, "index.html": "<html><head></head><body>Hi</body></html>" });

    expect(service.parseScormManifest(zip)).toEqual({ title: "Prompting Basics", launchHref: "index.html", contentRoot: "" });
  });

  it("finds a package nested one folder down", () => {
    const { service } = buildService();
    const zip = scormZip({ "course/imsmanifest.xml": manifest, "course/index.html": "<html><head></head></html>" });

    expect(service.parseScormManifest(zip).contentRoot).toBe("course/");
  });

  it("uploads every file and adds the SCORM bridge to the launch page only", async () => {
    const { service, uploads } = buildService();
    const zip = scormZip({
      "imsmanifest.xml": manifest,
      "index.html": "<html><head></head><body>Hi</body></html>",
      "assets/app.js": "console.log(1)",
    });

    const result = await service.hostScormPackageAsStaticSite(zip, "", "index.html");

    expect(result.fileCount).toBe(3);
    expect(result.launchUrl).toMatch(/^https:\/\/cdn\.test\/scorm-sites\/[0-9a-f-]+\/index\.html$/);
    const uploaded = new Map(uploads.uploadBufferAtExactKey.mock.calls.map((c: any[]) => [c[1].split("/").slice(2).join("/"), c[0].toString()]));
    expect(uploaded.get("assets/app.js")).toBe("console.log(1)");
    expect(uploaded.get("index.html")).not.toBe("<html><head></head><body>Hi</body></html>");
    expect(uploaded.get("index.html")).toContain("<body>Hi</body>");
  });

  it("refuses a file that isn't a zip", () => {
    const { service } = buildService();

    expect(() => service.parseScormManifest(Buffer.from("not a zip"))).toThrow(BadRequestException);
  });

  it("refuses a zip with no imsmanifest.xml", () => {
    const { service } = buildService();

    expect(() => service.parseScormManifest(scormZip({ "index.html": "<html></html>" }))).toThrow(BadRequestException);
  });
});
