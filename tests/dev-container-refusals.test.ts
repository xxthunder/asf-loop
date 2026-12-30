// Definitions of a dev container that a run does not accept.
import { DEFINITION, gate, refuses, refusesDefinition, WITHOUT_CONTAINERS } from "./target.ts";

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
