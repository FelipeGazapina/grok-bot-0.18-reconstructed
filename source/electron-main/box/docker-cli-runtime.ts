import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";

export interface DockerExecutableResolutionOptions {
  readonly environment?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly canExecute?: (candidate: string) => Promise<boolean>;
}

async function canExecuteFile(candidate: string): Promise<boolean> {
  try {
    await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveDockerExecutable(options: DockerExecutableResolutionOptions = {}): Promise<string> {
  const environment = options.environment ?? process.env;
  const platform = options.platform ?? process.platform;
  const canExecute = options.canExecute ?? canExecuteFile;
  const executableName = platform === "win32" ? "docker.exe" : "docker";
  const candidates = [
    ...(environment.PATH ?? "").split(delimiter).filter(Boolean).map(directory => join(directory, executableName)),
    ...(platform === "darwin" ? [
      "/opt/homebrew/bin/docker",
      "/usr/local/bin/docker",
      "/Applications/Docker.app/Contents/Resources/bin/docker",
    ] : []),
  ];
  for (const candidate of new Set(candidates)) {
    if (await canExecute(candidate)) return candidate;
  }
  throw new Error("Docker CLI was not found in PATH or the standard macOS Docker locations.");
}
