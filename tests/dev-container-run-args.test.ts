// Options in the runArgs of a dev container that a run does not accept.
import { DEFINITION, refusesDefinition } from "./target.ts";

const image = DEFINITION.image;
const folder = "type=bind,source=/etc,target=/mnt";
for (const runArgs of [
  ["--privileged"],
  ["--privileged=true"],
  ["-v", "/etc:/mnt"],
  ["-itv/etc:/mnt"],
  ["--volume=/etc:/mnt"],
  ["--mount", folder],
  ["--volumes-from", "other"],
  ["--device=/dev/null"],
  ["--pid=host"],
  ["--ipc", "host"],
  ["--device-cgroup-rule=b *:* rwm"],
  ["--rootfs"],
  ["--pod=other"],
  ["--network=container:other"],
  ["--net", "container:other"],
  ["--cap-add=SYS_PTRACE,cap_dac_read_search"],
  ["--cap-add", "ALL"],
  ["--env-file", "/etc/environment"],
]) {
  const reason = new RegExp(`runArgs.*${runArgs[0]?.slice(0, 3)}`);
  refusesDefinition(`when runArgs hold ${runArgs.join(" ")}`, { image, runArgs }, reason);
}
