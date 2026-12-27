/** Entry point: wires the real `@actions/core` and `@bitlakelab/cavs-hub` into `run`. */

import * as core from "@actions/core";
import { CAVS } from "@bitlakelab/cavs-hub";

import { run } from "./run.js";

async function main(): Promise<void> {
  try {
    const client = new CAVS({
      api: core.getInput("api") || undefined,
      org: core.getInput("org") || undefined,
      integration: "github-actions",
      runId: process.env.GITHUB_RUN_ID,
    });
    await run(core, client);
  } catch (err) {
    // e.g. a missing CAVS_TOKEN throws while constructing the client.
    core.setFailed(err instanceof Error ? err.message : String(err));
  }
}

void main();
