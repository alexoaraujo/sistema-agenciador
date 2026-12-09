#!/usr/bin/env python3
"""Bridge interno de entrada limitada. Sem credenciais em argv/env/logs."""
import importlib.util
import json
import os
import pathlib
import re
import sys

LIMIT = 16384
WORKFLOW = "alexoaraujo/sistema-agenciador/.github/workflows/peos-permanent-preview-probe.yml@refs/heads/main"

def need(ok):
    if not ok:
        raise ValueError("BRIDGE_REJECTED")

def unique(pairs):
    result = {}
    for k, v in pairs:
        need(k not in result)
        result[k] = v
    return result

def context(env):
    need(env.get("GITHUB_REPOSITORY") == "alexoaraujo/sistema-agenciador"
         and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
         and env.get("GITHUB_REF") == "refs/heads/main"
         and env.get("GITHUB_WORKFLOW_REF") == WORKFLOW
         and re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA", ""))
         and env.get("GITHUB_WORKFLOW_SHA") == env.get("GITHUB_SHA")
         and all(re.fullmatch(r"[1-9][0-9]{0,15}", env.get(k, "")) for k in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT")))

def request(data):
    need(0 < len(data) <= LIMIT)
    value = json.loads(data.decode("utf-8", errors="strict"), object_pairs_hook=unique)
    need(isinstance(value, dict) and set(value) == {"purpose", "image", "url"}
         and value["purpose"] in ("runtime", "concurrency")
         and isinstance(value["image"], str) and re.fullmatch(r"sha256:[a-f0-9]{64}", value["image"])
         and isinstance(value["url"], str) and 0 < len(value["url"]) <= 8192)
    return value

def execute(data, env):
    context(env)
    v = request(data)
    path = pathlib.Path(__file__).with_name("peos-permanent-preview-pg19.py")
    spec = importlib.util.spec_from_file_location("permanent_pg19", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    # O controlador já valida o manifesto e readback; este bridge não é
    # uma fronteira de autorização independente nem deve ser chamado isoladamente.
    need("PEOS_PROBE_PRIVATE_DIR" in env and module.private_root() is not None)
    module.connection_config(v["purpose"], v["url"])
    method = module.runtime_catalog if v["purpose"] == "runtime" else module.concurrency_check
    result = method(v["image"], v["url"])
    expected = "PERMANENT_RUNTIME_CATALOG_CHECK_ONLY" if v["purpose"] == "runtime" else "PERMANENT_ADVISORY_LOCK_CHECK_ONLY"
    need(result == {"result": expected, "operationalAdmission": "NOT_ATTESTED"})
    return result

if __name__ == "__main__":
    try:
        need(len(sys.argv) == 1)
        print(json.dumps(execute(sys.stdin.buffer.read(LIMIT + 1), os.environ), separators=(",", ":")))
    except Exception:
        print("HOLD_PERMANENT_BRIDGE", file=sys.stderr)
        sys.exit(1)
