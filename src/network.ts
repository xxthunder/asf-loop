import { existsSync, realpathSync } from "node:fs";

const PROXY_ADDRESSES = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"];
const EXCEPTIONS = ["NO_PROXY", "no_proxy"];
export const CERTIFICATE_PATHS = [
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE",
  "PIP_CERT",
  "GIT_SSL_CAINFO",
];

/** Whether a proxy listens on this machine alone, so that only something in its network reaches it. */
export function hasLocalProxy(env: Readonly<Record<string, string>>): boolean {
  return PROXY_ADDRESSES.some((name) => /^(?:\w+:\/\/)?(?:localhost|127\.|\[::1\])/i.test(env[name] ?? ""));
}

/**
 * What the sandbox needs to reach the network from this machine: the variables that are set, and the
 * certificate files and folders they name, which have to be readable inside. Throws on an address
 * with a password, which every agent could read, and on a certificate path that is not there.
 *
 * A certificate path goes in resolved: Bubblewrap cannot mount onto a link, and a relative path would
 * count from another folder inside.
 */
export function networkSettings(): { env: Record<string, string>; files: string[] } {
  const env: Record<string, string> = {};
  const files = new Set<string>();
  for (const name of [...PROXY_ADDRESSES, ...EXCEPTIONS, ...CERTIFICATE_PATHS]) {
    const value = process.env[name];
    if (!value) continue;
    // Any `@`, because a password can hold a `/` as it is. The message leaves the value out.
    if (PROXY_ADDRESSES.includes(name) && value.includes("@")) {
      throw new Error(`${name} holds a user name or a password, which must not get into the sandbox`);
    }
    if (CERTIFICATE_PATHS.includes(name)) {
      if (!existsSync(value)) throw new Error(`${name} names ${value}, which does not exist`);
      const path = realpathSync(value);
      files.add(path);
      env[name] = path;
    } else {
      env[name] = value;
    }
  }
  return { env, files: [...files] };
}
