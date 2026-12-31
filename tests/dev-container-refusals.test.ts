// Definitions of a dev container that a run does not accept.
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { DEFINITION, gate, refuses, refusesDefinition, Target, WITHOUT_CONTAINERS } from "./target.ts";

const FEATURE = ".devcontainer/note/devcontainer-feature.json";
const INSTALL = ".devcontainer/note/install.sh";

const image = DEFINITION.image;
const folder = "type=bind,source=/etc,target=/mnt";
refusesDefinition("when the definition mounts a folder", { image, mounts: [folder] }, /mount/);
refusesDefinition("when the definition mounts a volume", { image, mounts: [{ type: "volume", source: "x", target: "/x" }] }, /mount/);
refusesDefinition("when the definition is privileged", { image, privileged: true }, /privileged/);
refusesDefinition("when the definition asks for every right", { image, capAdd: ["ALL"] }, /capability ALL/);
refusesDefinition("when the definition uses Docker Compose", { dockerComposeFile: "c.yml", service: "app" }, /Compose/);
refusesDefinition(
  "when the options for the build show it a folder",
  { build: { dockerfile: "Dockerfile", options: ["--volume=/etc:/mnt"] } },
  /build\.options.*--volume/,
  { ".devcontainer/Dockerfile": `FROM ${image}\n` },
);
refusesDefinition(
  "when the image is built from more than the repository",
  { build: { dockerfile: "Dockerfile", context: "../.." } },
  /build\.context/,
  { ".devcontainer/Dockerfile": `FROM ${image}\n` },
);
refusesDefinition(
  "when workspaceMount shows more than the worktree",
  { image, workspaceMount: "type=bind,source=${localWorkspaceFolder}/..,target=/work", workspaceFolder: "/work" },
  /workspaceMount/,
);
for (const [what, asks] of [
  ["mounts", { mounts: [{ source: "x", target: "/x", type: "volume" }] }],
  ["privileged", { privileged: true }],
  ["capability SYS_ADMIN", { capAdd: ["SYS_ADMIN"] }],
] as const) {
  refusesDefinition(`when a feature asks for ${what}`, { image, features: { "./note": {} } }, new RegExp(what.replace("mounts", "mount")), {
    [FEATURE]: JSON.stringify({ id: "note", version: "1.0.0", name: "note", ...asks }),
    [INSTALL]: "#!/bin/sh\n",
  });
}
if (!WITHOUT_CONTAINERS) {
  refuses(
    "when there are several definitions with a name and none without",
    {
      files: {
        "scripts/gate": gate(),
        ".devcontainer/a/devcontainer.json": JSON.stringify(DEFINITION),
        ".devcontainer/b/devcontainer.json": JSON.stringify(DEFINITION),
      },
      arrange: () => ({ ASF_LOOP_SANDBOX: "" }),
    },
    "ABC-001",
    /not started: .*several.*\.devcontainer\/a\/devcontainer\.json/,
  );
}

/** Commits and pushes what the target holds besides its files: links, which `Target.write` cannot make. */
function commitLinks(target: Target, links: Readonly<Record<string, string>>): void {
  for (const [path, to] of Object.entries(links)) {
    const link = join(target.repo, path);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(to, link);
  }
  target.git("add", ".");
  target.git("commit", "-q", "-m", "links");
  target.git("push", "-q", "origin", "develop");
}

/** The sandbox is on, as the run of a dev container needs it; no container is created before the refusal. */
const SANDBOX_ON = { ASF_LOOP_SANDBOX: "" };
const DEFINITION_IN_TOOLS = { "tools/container/devcontainer.json": JSON.stringify(DEFINITION) };

refuses(
  "when .devcontainer is a symbolic link",
  {
    files: { "scripts/gate": gate(), ...DEFINITION_IN_TOOLS },
    arrange: (target) => {
      commitLinks(target, { ".devcontainer": "tools/container" });
      return SANDBOX_ON;
    },
  },
  "ABC-001",
  /^not started: .*\.devcontainer .*symbolic link/m,
);
refuses(
  "when .devcontainer is a symbolic link next to a .devcontainer.json",
  {
    files: { "scripts/gate": gate(), ...DEFINITION_IN_TOOLS, ".devcontainer.json": JSON.stringify(DEFINITION) },
    arrange: (target) => {
      commitLinks(target, { ".devcontainer": "tools/container" });
      return SANDBOX_ON;
    },
  },
  "ABC-001",
  /^not started: .*\.devcontainer .*symbolic link/m,
);
refuses(
  "when the only definition is in a folder that is a symbolic link",
  {
    files: { "scripts/gate": gate(), ...DEFINITION_IN_TOOLS, ".devcontainer/README.md": "Nothing to see.\n" },
    arrange: (target) => {
      commitLinks(target, { ".devcontainer/linux": "../tools/container" });
      return SANDBOX_ON;
    },
  },
  "ABC-001",
  /^not started: .*\.devcontainer\/linux .*symbolic link/m,
);
// Reading a definition that is a link goes through the program for containers, so it needs one.
test("a definition whose files are symbolic links is used", { skip: WITHOUT_CONTAINERS }, (t) => {
  // Arrange
  const target = new Target(t, {
    files: { "scripts/gate": gate(), "tools/devcontainer.json": JSON.stringify({ ...DEFINITION, privileged: true }) },
  });
  commitLinks(target, { ".devcontainer/devcontainer.json": "../tools/devcontainer.json" });

  // Act
  const { exitCode, output } = target.run(["ABC-001", target.repo], SANDBOX_ON);

  // Assert
  assert.equal(exitCode, 2, output);
  assert.match(output, /^not started: .*privileged/m);
});
