import test from "node:test";
import assert from "node:assert/strict";
import { assertOperationalHttpStatus, safeDiagnostic } from "../scripts/e2e/combined-diagnostics.mjs";

test("aceita apenas o status HTTP esperado", () => {
  for (const status of [200, 201, 400, 401, 403, 409, 503]) {
    assert.doesNotThrow(() => assertOperationalHttpStatus(status, status));
  }
});

test("classifica status operacional inesperado sem aceitar a falha", () => {
  for (const status of [400, 401, 403, 409, 429, 500, 503]) {
    assert.throws(() => assertOperationalHttpStatus(status, 201), error => {
      assert.deepEqual(safeDiagnostic(error, "COMPANY_CREATE"), {
        code: "OPERATIONAL_HTTP_STATUS_" + status + "_EXPECTED_201",
        phase: "COMPANY_CREATE"
      });
      return true;
    });
  }
});

test("rejeita entradas fora da faixa e valores não numéricos sem vazamento", () => {
  for (const invalid of [null, undefined, NaN, Infinity, 99, 600, 200.5, "TOKEN-PRIVADO", "503"]) {
    for (const pair of [[invalid, 201], [201, invalid]]) {
      assert.throws(() => assertOperationalHttpStatus(...pair), error => {
        assert.deepEqual(safeDiagnostic(error, "COMPANY_CREATE"), {
          code: "OPERATIONAL_HTTP_STATUS_INVALID", phase: "COMPANY_CREATE"
        });
        return true;
      });
    }
  }
});

test("não publica mensagens arbitrárias ou códigos com sufixos", () => {
  for (const message of ["OPERATIONAL_HTTP_STATUS_503_EXPECTED_201_TOKEN", "OPERATIONAL_HTTP_STATUS_999_EXPECTED_201", "OPERATIONAL_HTTP_STATUS_503_EXPECTED_201\nSEGREDO"]) {
    assert.deepEqual(safeDiagnostic({message}, "SEGREDO"), {code: "UNCLASSIFIED_FAILURE", phase: "UNKNOWN_PHASE"});
  }
  assert.deepEqual(safeDiagnostic({code:"ERR_ASSERTION", actual:"SEGREDO", expected:201}, "COMPANY_CREATE"), {code:"ASSERTION_FAILED", phase:"COMPANY_CREATE"});
});
