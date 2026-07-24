import { describe, expect, it } from "vitest";

import { run, type CoreLike, type UploaderLike, type UploadResultLike } from "../src/run.js";

function fakeCore(inputs: Record<string, string>): CoreLike & {
  outputs: Record<string, string>;
  failed?: string;
  infos: string[];
} {
  const outputs: Record<string, string> = {};
  const infos: string[] = [];
  return {
    outputs,
    infos,
    getInput(name, options) {
      const v = inputs[name] ?? "";
      if (!v && options?.required) throw new Error(`Input required and not supplied: ${name}`);
      return v;
    },
    setOutput(name, value) {
      outputs[name] = value;
    },
    setFailed(message) {
      this.failed = message;
    },
    info(message) {
      infos.push(message);
    },
  };
}

const INPUTS = {
  path: "./model",
  project: "vision-models",
  name: "resnet50",
  kind: "model",
  version: "1.4.0",
};

describe("github action run()", () => {
  it("uploads and maps every finalize field to an output", async () => {
    const captured: unknown[] = [];
    const result: UploadResultLike = {
      artifactId: "art-1",
      reference: "cavs://acme/vision-models/model/resnet50:1.4.0",
      version: "1.4.0",
      sha256: "abc123",
      logicalBytes: 100,
      physicalBytes: 40,
      deduplicatedBytes: 60,
      deduplicationRatio: 0.6,
    };
    const client: UploaderLike = {
      artifacts: {
        async upload(opts) {
          captured.push(opts);
          return result;
        },
      },
    };
    const core = fakeCore(INPUTS);
    await run(core, client);

    expect(core.failed).toBeUndefined();
    expect(captured[0]).toMatchObject(INPUTS);
    expect(core.outputs).toEqual({
      "artifact-id": "art-1",
      "artifact-reference": "cavs://acme/vision-models/model/resnet50:1.4.0",
      version: "1.4.0",
      sha256: "abc123",
      "logical-bytes": "100",
      "physical-bytes": "40",
      "deduplicated-bytes": "60",
      "deduplication-ratio": "0.6",
    });
    expect(core.infos[0]).toContain("60% deduplicated");
  });

  it("falls back sensibly when the server omits optional fields", async () => {
    const client: UploaderLike = {
      artifacts: {
        async upload() {
          return { artifactId: "a2" };
        },
      },
    };
    const core = fakeCore(INPUTS);
    await run(core, client);
    expect(core.outputs["version"]).toBe("1.4.0"); // falls back to the input
    expect(core.outputs["deduplication-ratio"]).toBe("0");
  });

  it("calls setFailed when a required input is missing", async () => {
    const client: UploaderLike = {
      artifacts: {
        async upload() {
          return {};
        },
      },
    };
    const core = fakeCore({ ...INPUTS, path: "" });
    await run(core, client);
    expect(core.failed).toContain("path");
  });

  it("calls setFailed when the upload throws", async () => {
    const client: UploaderLike = {
      artifacts: {
        async upload() {
          throw new Error("quota exceeded");
        },
      },
    };
    const core = fakeCore(INPUTS);
    await run(core, client);
    expect(core.failed).toBe("quota exceeded");
  });
});
