import test from "node:test";
import assert from "node:assert/strict";
import { guardSql } from "../lib/operational-guard.mjs";

test("runtime guard attests the exact five-table policy set", () => {
  assert.match(guardSql, /count\(\*\)=5 AND count\(DISTINCT tablename\)=5/);
  assert.match(guardSql, /policyname='runtime_read'/);
  assert.match(guardSql, /permissive='PERMISSIVE'/);
  assert.match(guardSql, /roles=ARRAY\['agenciador_runtime'\]::name\[\]/);
  assert.match(guardSql, /with_check IS NULL/);
});

test("runtime guard rejects policies granted to login or PUBLIC", () => {
  assert.match(guardSql, /roles @> ARRAY\['agenciador_runtime_login'\]::name\[\]/);
  assert.match(guardSql, /roles @> ARRAY\['public'\]::name\[\]/);
});
