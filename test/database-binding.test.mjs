import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runtimeDatabaseBinding } from "../lib/database-binding.mjs";

const host = "ep-synthetic-123.c-2.sa-east-1.aws.neon.tech";
const url = "postgresql://agenciador_runtime_login:synthetic@" + host +
  "/agenciador_db?sslmode=verify-full&channel_binding=require";
const valid = { DATABASE_URL: url, AGENCY_DB_HOST: host };

test("accepts only the exact direct PostgreSQL runtime binding", () => {
  assert.deepEqual(runtimeDatabaseBinding(valid), { connection: url, host });
});

test("rejects missing values, malformed URLs and host mismatches", () => {
  for (const env of [
    {},
    { ...valid, DATABASE_URL: undefined },
    { ...valid, AGENCY_DB_HOST: undefined },
    { ...valid, AGENCY_DB_HOST: "other.c-2.sa-east-1.aws.neon.tech" },
    { ...valid, AGENCY_DB_HOST: " " },
    { ...valid, DATABASE_URL: "not-a-url" },
  ]) assert.equal(runtimeDatabaseBinding(env), null);
});

test("rejects privileged identities, poolers, alternate databases and ports", () => {
  for (const bad of [
    url.replace("agenciador_runtime_login", "agenciador_owner"),
    url.replace(host, host.replace("ep-synthetic-123", "ep-synthetic-123-pooler")),
    url.replace("/agenciador_db", "/other"),
    url.replace(host, host + ":5432"),
    url.replace("postgresql:", "https:"),
    url.replace("synthetic@", "@"),
    url + "#fragment",
  ]) assert.equal(runtimeDatabaseBinding({ ...valid, DATABASE_URL: bad }), null);
});

test("requires exactly one verify-full and channel-binding parameter", () => {
  for (const bad of [
    url.replace("sslmode=verify-full", "sslmode=require"),
    url.replace("&channel_binding=require", ""),
    url.replace("channel_binding=require", "channel_binding=prefer"),
    url + "&application_name=unexpected",
    url + "&channel_binding=require",
    url.replace("sslmode=verify-full", "sslmode=verify-full&sslmode=verify-full"),
  ]) assert.equal(runtimeDatabaseBinding({ ...valid, DATABASE_URL: bad }), null);
});

test("owner authorization reuses the exact operational schema and RLS guard", () => {
  const source = readFileSync(new URL("../lib/owner-db.ts", import.meta.url), "utf8");
  assert.match(source, /runtimeDatabaseBinding/);
  assert.match(source, /import \{ guardSql \} from "\.\/operational-guard\.mjs"/);
  assert.match(source, /sql\.query\(guardSql, \[\]\)/);
  assert.doesNotMatch(source, /agency\.create_company|agency\.migration_history_matches/);
});
