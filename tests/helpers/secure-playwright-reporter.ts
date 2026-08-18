import { rmSync } from "node:fs";
import type { FullConfig, Reporter } from "@playwright/test/reporter";

export default class SecurePlaywrightReporter implements Reporter {
  private outputDirectories: string[] = [];

  onBegin(config: FullConfig): void {
    this.outputDirectories = config.projects.map(
      (project) => project.outputDir,
    );
  }

  onEnd(): void {
    this.removeOutputs();
  }

  async onExit(): Promise<void> {
    this.removeOutputs();
  }

  private removeOutputs(): void {
    for (const directory of this.outputDirectories)
      rmSync(directory, { recursive: true, force: true });
  }
}
