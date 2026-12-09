#!/usr/bin/env python3
"""Componente de transporte interno E2E, sem workflow live instalado.
O controlador futuro precisa validar autorização, toolchain e readbacks.
"""
import importlib.util
import json
import pathlib
import re

LIMIT = 16384
REPOSITORY = "alexoaraujo/sistema-agenciador"
WORKFLOW = REPOSITORY + "/.github/workflows/peos-permanent-preview-e2e.yml@refs/heads/main"

def need(ok):
    if not ok:
        raise ValueError("AUDIT_BRIDGE_REJECTED")

def unique(pairs):
    result = {}
    for k, v in pairs:
        need(k not in result)
        result[k] = v
    return result

def context(env):
    need(env.get("GITHUB_REPOSITORY") == REPOSITORY
         and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
         and env.get("GITHUB_REF") == "refs/heads/main"
         and env.get("GITHUB_WORKFLOW_REF") == WORKFLOW
         and re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA", ""))
         and env.get("GITHUB_WORKFLOW_SHA") == env.get("GITHUB_SHA"))
    ids = [env.get(k, "") for k in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT")]
    need(all(re.fullmatch(r"[1-9][0-9]{0,15}", v) and int(v) <= 9007199254740991 for v in ids))
    run, attempt = map(int, ids)
    root = pathlib.Path(env.get("PEOS_E2E_PRIVATE_DIR", ""))
    need(root.is_absolute() and root.name == f"peos-permanent-e2e-private-{run}-{attempt}")
    return run, attempt, root

def request(data):
    need(isinstance(data, bytes) and 0 < len(data) <= LIMIT)
    v = json.loads(data.decode("utf-8", errors="strict"), object_pairs_hook=unique)
    need(isinstance(v, dict) and set(v) == {"purpose", "image", "url", "ids"}
         and v["purpose"] == "fixture-audit"
         and isinstance(v["image"], str) and re.fullmatch(r"sha256:[a-f0-9]{64}", v["image"])
         and isinstance(v["url"], str) and 0 < len(v["url"]) <= 8192
         and isinstance(v["ids"], dict))
    return v

def execute(data, env):
    try:
        run, attempt, root = context(env)
        v = request(data)
        path = pathlib.Path(__file__).with_name("peos-permanent-e2e-audit.py")
        spec = importlib.util.spec_from_file_location("permanent_audit", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.config(v["url"])
        module.query(v["ids"])
        # Nenhum token de provedor é necessário ao leitor SQL.
        rows = module.read_audit(v["image"], v["url"], v["ids"], root, run, attempt)
        return {"result": "PASS_AUDIT_TRANSPORT_COMPONENT_ONLY",
                "operationalAdmission": "NOT_ATTESTED", "rows": rows}
    except Exception:
        raise ValueError("HOLD_PERMANENT_E2E_AUDIT_BRIDGE") from None

if __name__ == "__main__":
    # CLI permanece fechada até a instalação revisada do controlador.
    raise SystemExit("HOLD_PERMANENT_E2E_AUDIT_NO_EXECUTOR")
