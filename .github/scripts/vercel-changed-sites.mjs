// Picks which Vercel sites to deploy for a push to main (or a manual run).
//
// Vercel's own Git deploys are turned off in each site's vercel.json
// (git.deploymentEnabled: false), because Vercel opens a deployment for every
// project on every push, and even the ones it skips as "not affected" count
// toward the free plan's 100 deployments a day. This workflow deploys only
// the sites whose files changed.
//
// When a site starts using another shared package, add its folder below.
import { execSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const SITES = {
  "pai-marketing": { id: "prj_IL8C0K8NbS2Xxb94gZMCPneI970q", paths: ["marketing-site/", "packages/ui/"] },
  "admin-panel": { id: "prj_zxbg89ZACM3pHN2y5AvkoZcVTIUI", paths: ["admin/", "packages/ui/", "packages/course-builder/"] },
  "professors": { id: "prj_Ljk7gK5Xy7HZXIwmfJ7oZipFfD6M", paths: ["professors/", "packages/ui/", "packages/course-builder/"] },
  "org": { id: "prj_keWbzcRkMtFLSHZ76XWlx1yYjVDZ", paths: ["org-portal/", "packages/ui/"] },
  "academia": { id: "prj_AuzsFpyUmbUMKhUf2o75NphRk6mi", paths: ["academia/", "packages/ui/"] },
  "affiliate": { id: "prj_suGuT4utzX6hCpc2Ofnpk1hdVKl8", paths: ["affiliate/", "packages/ui/"] },
  "student": { id: "prj_esSfgT53XyCdPyhATfiGdmxks8E5", paths: ["lms-platform/apps/frontend/"] },
  "paiiexams": { id: "prj_TuY5Kohr9TTawhoxnPI5uSy8beRQ", paths: ["lms-platform/apps/paiiexams/"] },
  "exam-admin": { id: "prj_omlfGdag21MIeZiPcCCf1GIrBf6h", paths: ["lms-platform/apps/exam-admin/"] },
};
// A change to these rebuilds every site, because every site installs from them.
const SHARED = ["package.json", "package-lock.json"];

function pickManual(input) {
  const wanted = input.split(",").map((s) => s.trim()).filter(Boolean);
  if (wanted.includes("all")) return Object.keys(SITES);
  const unknown = wanted.filter((s) => !SITES[s]);
  if (unknown.length) {
    console.error(`Unknown site(s): ${unknown.join(", ")}. Known: ${Object.keys(SITES).join(", ")}, all`);
    process.exit(1);
  }
  return wanted;
}

function changedFiles(before) {
  if (!before || /^0+$/.test(before)) return null;
  try {
    execSync(`git cat-file -e ${before}^{commit}`, { stdio: "ignore" });
  } catch {
    return null;
  }
  return execSync(`git diff --name-only ${before} HEAD`, { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

function pickChanged(before) {
  const files = changedFiles(before);
  if (files === null) {
    console.log("No earlier commit to compare with, so every site deploys.");
    return Object.keys(SITES);
  }
  // A change to a site's vercel.json alone doesn't deploy it, so that editing
  // these files doesn't rebuild every site. Use a manual run after such a change.
  const relevant = files.filter((f) => !/(^|\/)vercel\.json$/.test(f));
  if (relevant.some((f) => SHARED.includes(f))) return Object.keys(SITES);
  return Object.keys(SITES).filter((name) =>
    relevant.some((f) => SITES[name].paths.some((p) => f.startsWith(p))),
  );
}

const input = (process.env.INPUT || "").trim();
const picked = input ? pickManual(input) : pickChanged(process.env.BEFORE);
console.log(picked.length ? `Deploying: ${picked.join(", ")}` : "No site changed, nothing to deploy.");
const matrix = picked.map((name) => ({ name, id: SITES[name].id }));
appendFileSync(process.env.GITHUB_OUTPUT, `sites=${JSON.stringify(matrix)}\n`);
