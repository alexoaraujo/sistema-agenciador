#!/usr/bin/env python3
"""P2 custody binding contract, offline only until protected executor review."""
import datetime as dt
import re
from dataclasses import dataclass

PROJECT = "shiny-waterfall-35503890"
PRODUCTION = "br-muddy-sound-b6kuslay"
LEGACY_BRANCHES = frozenset(("br-sparkling-mud-b6v9obbj", "br-solitary-thunder-b6so48xo",
                            "br-damp-bar-b60ylf1z", "br-morning-paper-b6xw7sgs"))
LEGACY_ENDPOINTS = frozenset(("ep-mute-lab-b6pm6iwg", "ep-weathered-bread-b63z2akl",
                            "ep-spring-sun-b6kyphkb", "ep-falling-hall-b624xkdu",
                            "ep-fragrant-poetry-b69sk7pk"))
SUFFIX = ".c-2.sa-east-1.aws.neon.tech"

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def instant(value):
    require(isinstance(value, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", value), "LEASE_FORMAT")
    return dt.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)

@dataclass(frozen=True)
class Binding:
    branch: str
    endpoint: str
    host: str
    expires: str

def validate_binding(binding, purpose, branch_data, endpoint_data, now):
    require(purpose in ("source", "restore"), "PURPOSE_REJECTED")
    require(isinstance(now, dt.datetime) and now.tzinfo is not None, "CLOCK_REJECTED")
    require(re.fullmatch(r"br-[a-z0-9-]{8,60}", binding.branch) and
            binding.branch != PRODUCTION and binding.branch not in LEGACY_BRANCHES, "BRANCH_REJECTED")
    require(re.fullmatch(r"ep-[a-z0-9-]{8,60}", binding.endpoint) and
            binding.endpoint not in LEGACY_ENDPOINTS, "ENDPOINT_REJECTED")
    require(binding.host == binding.endpoint + SUFFIX, "HOST_REJECTED")
    # Require enough remaining lease for separate backup/readback/restore jobs.
    require(dt.timedelta(minutes=90) <= instant(binding.expires) - now <= dt.timedelta(hours=24), "LEASE_REJECTED")
    require(branch_data.get("id") == binding.branch and branch_data.get("project_id") == PROJECT
            and branch_data.get("parent_id") == PRODUCTION and branch_data.get("default") is False
            and branch_data.get("protected") is False and branch_data.get("current_state") == "ready"
            and isinstance(branch_data.get("name"), str)
            and branch_data["name"].startswith("peos-p2-custody-" + purpose + "-")
            and branch_data.get("expires_at") == binding.expires, "BRANCH_METADATA_REJECTED")
    require(endpoint_data.get("id") == binding.endpoint and endpoint_data.get("project_id") == PROJECT
            and endpoint_data.get("branch_id") == binding.branch and endpoint_data.get("host") == binding.host
            and endpoint_data.get("type") == "read_write" and endpoint_data.get("disabled") is False
            and endpoint_data.get("pooler_enabled") is False, "ENDPOINT_METADATA_REJECTED")

def validate_pair(source, restore, runtime_branch, runtime_endpoint, executor_sha, approved_sha,
                  migration_sha, source_metadata, restore_metadata, now):
    require(isinstance(executor_sha,str) and re.fullmatch(r"[a-f0-9]{40}",executor_sha)
            and approved_sha == executor_sha, "EXECUTOR_SHA_REJECTED")
    require(isinstance(migration_sha,str) and re.fullmatch(r"[a-f0-9]{40}",migration_sha), "MIGRATION_SHA_REJECTED")
    require(re.fullmatch(r"br-[a-z0-9-]{8,60}",runtime_branch)
            and runtime_branch != PRODUCTION and runtime_branch not in LEGACY_BRANCHES
            and re.fullmatch(r"ep-[a-z0-9-]{8,60}",runtime_endpoint)
            and runtime_endpoint not in LEGACY_ENDPOINTS, "RUNTIME_ID_REJECTED")
    require(len({source.branch,restore.branch,runtime_branch}) == 3 and
            len({source.endpoint,restore.endpoint,runtime_endpoint}) == 3, "CUSTODY_ISOLATION_REJECTED")
    validate_binding(source,"source",*source_metadata,now)
    validate_binding(restore,"restore",*restore_metadata,now)
    return {"executor_sha":executor_sha,"migration_sha":migration_sha,
            "source_branch":source.branch,"source_endpoint":source.endpoint,
            "source_expires":source.expires,"restore_branch":restore.branch,
            "restore_endpoint":restore.endpoint,"restore_expires":restore.expires}
