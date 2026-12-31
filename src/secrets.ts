/** Names of variables that hold what an agent must not get. */
const SECRET =
  /TOKEN|SECRET|PASSW(?:OR)?D|PASSPHRASE|CREDENTIAL|APIKEY|(?:^|_)(?:KEY|PAT|AUTH)(?:_|$)|(?:PASS|PWD)$/i;

/** The shell sets these two to a directory, which only ends like a password variable. */
const DIRECTORY = /^(?:OLD)?PWD$/i;

/** The variables that hold a key or a token, as far as their names show it. */
export function secrets(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) =>
      value && SECRET.test(name) && !DIRECTORY.test(name) ? [[name, value]] : [],
    ),
  );
}

export function withoutSecrets(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const secret = secrets(env);
  return Object.fromEntries(Object.entries(env).filter(([name]) => !(name in secret)));
}
