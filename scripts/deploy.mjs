import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SPACE_REPOSITORY = "git@hf.co:spaces/nico-martin/response-parser";
const SPACE_URL = "https://huggingface.co/spaces/nico-martin/response-parser";
const GITHUB_URL = "https://github.com/nico-martin/response-parser";
const TITLE = "Response Template with Transformers.js v4.4";
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDirectory = join(projectDirectory, "dist");
const args = process.argv.slice(2);
const dryRun = args.length === 1 && args[0] === "--dry-run";

if (args.length && !dryRun) throw new Error("Usage: pnpm run deploy [--dry-run]");

function run(command, args, cwd = projectDirectory, expectedStatuses = [0]) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (!expectedStatuses.includes(result.status)) {
    throw new Error(`${command} ${args.join(" ")} failed (${result.signal ?? result.status}).`);
  }
  return result.status;
}

function configureSpace(readmePath) {
  const readme = existsSync(readmePath) ? readFileSync(readmePath, "utf8") : "";
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(readme);
  let metadata = frontmatter?.[1].replaceAll("\r\n", "\n") ?? "pinned: false";
  // The script publishes prebuilt files, so the Space does not need a build command.
  metadata = metadata.replace(/^app_build_command:[^\n]*(?:\n[ \t]+[^\n]*)*\n?/m, "");
  for (const [key, value] of Object.entries({ title: TITLE, sdk: "static", app_file: "index.html" })) {
    const field = new RegExp(`^${key}:[^\\n]*(?:\\n[ \\t]+[^\\n]*)*`, "m");
    metadata = field.test(metadata) ? metadata.replace(field, `${key}: ${value}`) : `${metadata.trimEnd()}\n${key}: ${value}`;
  }
  let body = frontmatter ? readme.slice(frontmatter[0].length) : readme;
  body = body.replace(/^Check out the configuration reference at https:\/\/huggingface\.co\/docs\/hub\/spaces-config-reference[^\r\n]*\r?\n?/gm, "");
  const source = `<!-- response-parser:source:start -->\n[View the source on GitHub](${GITHUB_URL}).\n<!-- response-parser:source:end -->`;
  const existingSource = /<!-- response-parser:source:start -->[\s\S]*?<!-- response-parser:source:end -->/;
  body = existingSource.test(body) ? body.replace(existingSource, source) : [body.trimEnd(), source].filter(Boolean).join("\n\n");
  writeFileSync(readmePath, `---\n${metadata.trim()}\n---\n\n${body.trim()}\n`);
}

run("pnpm", ["run", "build"]);
if (!existsSync(join(distDirectory, "index.html"))) {
  throw new Error("The production build did not produce dist/index.html.");
}

const temporaryDirectory = mkdtempSync(join(tmpdir(), "response-parser-deploy-"));
const spaceDirectory = join(temporaryDirectory, "space");

try {
  run("git", ["clone", "--depth", "1", "--branch", "main", SPACE_REPOSITORY, spaceDirectory]);
  run("git", ["xet", "install", "--local"], spaceDirectory);
  run("git", ["lfs", "track", "*.wasm"], spaceDirectory);

  // Only replace assets inside the fresh deployment clone.
  for (const entry of readdirSync(spaceDirectory)) {
    if ([".git", ".gitattributes", "README.md"].includes(entry)) continue;
    rmSync(join(spaceDirectory, entry), { recursive: true, force: true });
  }
  for (const entry of readdirSync(distDirectory)) {
    cpSync(join(distDirectory, entry), join(spaceDirectory, entry), { recursive: true });
  }
  configureSpace(join(spaceDirectory, "README.md"));
  run("git", ["add", "--all"], spaceDirectory);

  const changed = run("git", ["diff", "--cached", "--quiet"], spaceDirectory, [0, 1]) === 1;
  if (!changed) {
    console.log("The Space is already up to date.");
  } else if (dryRun) {
    run("git", ["diff", "--cached", "--stat"], spaceDirectory);
    console.log(`Dry run: no commit or push to ${SPACE_URL}.`);
  } else {
    run("git", ["commit", "-m", "Deploy Response Template production build"], spaceDirectory);
    run("git", ["push", "origin", "HEAD:main"], spaceDirectory);
    console.log(`Deployed to ${SPACE_URL}`);
  }
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
