import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const source = await readFile(
  new URL("../scripts/validation/peos-postmerge-cleanup.mjs", import.meta.url),
  "utf8",
);

test("live cleanup verification uses the same process environment as readback", () => {
  assert.match(source, /const runtimeEnv\s*=\s*process\.env/);
  assert.match(source, /readback\(evidence,\s*disabled,\s*runtimeEnv\)/);
  assert.match(
    source,
    /verify\(snapshot,\s*latest,\s*disabled,\s*Date\.now\(\),\s*runtimeEnv\.APP_BASE_URL\)/,
  );
  assert.doesNotMatch(source, /verify\(snapshot,latest,disabled,Date\.now\(\),env\.APP_BASE_URL\)/);
});
