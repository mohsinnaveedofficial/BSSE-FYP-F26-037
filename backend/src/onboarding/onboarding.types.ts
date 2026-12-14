import { ProjectStack } from '../projects/enums/project-stack.enum';

export type StackSettings = {
  framework: string;
  runtimeVersion: string;
  runtimeVersionSource:
  | 'engines.node'
  | 'requires-python'
  | 'go.mod'
  | 'pom.xml'
  | 'gradle'
  | 'Cargo.toml'
  | 'Gemfile'
  | 'composer.json'
  | 'global.json'
  | 'Dockerfile'
  | 'default';
  packageManager:
  | 'npm'
  | 'pnpm'
  | 'yarn'
  | 'pip'
  | 'go'
  | 'maven'
  | 'gradle'
  | 'cargo'
  | 'bundler'
  | 'composer'
  | 'dotnet'
  | 'docker';
  lockfile: string | null;
  installCommand: string;
  buildCommand: string | null;
  testCommand: string | null;
  startCommand: string | null;
  port: number;
  portSource: 'source' | 'default';
  /** Entry file when detected (e.g. src/main.ts, app/main.py, manage.py). */
  entryFile: string | null;
  appVersion: string;
};

export type StackDetection = {
  stack: ProjectStack;
  /** Why the stack is UNKNOWN, or a note when detection was partial. */
  reason: string | null;
  settings: StackSettings | null;
};

export type StackDetectionRecord = StackDetection & { detectedAt: string };

/** Files read from the default branch. `null` means the file does not exist. */
export type RepoSnapshot = {
  files: Record<string, string | null>;
  /**
   * Names of the files at the repository root. Lets detection find manifests
   * whose names vary, such as `App.csproj`. Absent when the listing was not read.
   */
  rootFiles?: string[];
};
