#!/usr/bin/env python3
"""Offline synthetic tests; no credentials, network, or database access."""
import datetime as dt
import unittest
from dataclasses import replace
from agency_p2_custody_binding import Binding, PROJECT, PRODUCTION, SUFFIX, validate_pair

class Contract(unittest.TestCase):
    def setUp(self):
        self.now=dt.datetime(2026,12,1,12,tzinfo=dt.timezone.utc)
        self.source=Binding("br-synthetic-source","ep-synthetic-source","ep-synthetic-source"+SUFFIX,"2026-12-01T15:00:00Z")
        self.restore=Binding("br-synthetic-restore","ep-synthetic-restore","ep-synthetic-restore"+SUFFIX,"2026-12-01T15:00:00Z")
        self.sm=self.metadata(self.source,"source")
        self.rm=self.metadata(self.restore,"restore")
    def metadata(self,b,purpose):
        return (dict(id=b.branch,project_id=PROJECT,parent_id=PRODUCTION,default=False,protected=False,current_state="ready",
                     name="peos-p2-custody-"+purpose+"-synthetic",expires_at=b.expires),
                dict(id=b.endpoint,project_id=PROJECT,branch_id=b.branch,host=b.host,type="read_write",disabled=False,pooler_enabled=False))
    def run_pair(self,**kw):
        args=dict(source=self.source,restore=self.restore,runtime_branch="br-synthetic-runtime",runtime_endpoint="ep-synthetic-runtime",
                  executor_sha="a"*40,approved_sha="a"*40,migration_sha="b"*40,source_metadata=self.sm,restore_metadata=self.rm,now=self.now)
        args.update(kw)
        return validate_pair(**args)
    def reject(self,code,**kw):
        with self.assertRaisesRegex(ValueError,"^"+code+"$"):
            self.run_pair(**kw)
    def test_valid(self):
        self.assertEqual(self.run_pair()["source_branch"],self.source.branch)
    def test_sha(self):
        self.reject("EXECUTOR_SHA_REJECTED",approved_sha="c"*40)
        self.reject("MIGRATION_SHA_REJECTED",migration_sha="latest")
    def test_isolation(self):
        self.reject("CUSTODY_ISOLATION_REJECTED",restore=self.source)
        self.reject("CUSTODY_ISOLATION_REJECTED",runtime_branch=self.source.branch)
        self.reject("CUSTODY_ISOLATION_REJECTED",runtime_endpoint=self.restore.endpoint)
    def test_production_legacy_pooler(self):
        for branch in (PRODUCTION,"br-sparkling-mud-b6v9obbj"):
            self.reject("BRANCH_REJECTED",source=replace(self.source,branch=branch))
        self.reject("ENDPOINT_REJECTED",source=replace(self.source,endpoint="ep-mute-lab-b6pm6iwg"))
        self.reject("HOST_REJECTED",source=replace(self.source,host=self.source.endpoint+"-pooler"+SUFFIX))
    def test_lease(self):
        for expires in ("2026-12-01T13:29:59Z","2026-12-02T12:00:01Z"):
            self.reject("LEASE_REJECTED",source=replace(self.source,expires=expires))
    def test_branch_metadata(self):
        for change in (dict(parent_id="br-synthetic-other"),dict(default=True),dict(protected=True),dict(name="peos-p2-runtime-synthetic"),
                       dict(expires_at="2026-12-01T14:00:00Z"),dict(project_id="wrong"),dict(current_state="creating")):
            self.reject("BRANCH_METADATA_REJECTED",source_metadata=({**self.sm[0],**change},self.sm[1]))
    def test_endpoint_metadata(self):
        for change in (dict(id="ep-synthetic-wrong"),dict(branch_id="br-synthetic-wrong"),dict(host="ep-synthetic-wrong"+SUFFIX),dict(type="read_only"),dict(disabled=True),dict(pooler_enabled=True),dict(project_id="wrong")):
            self.reject("ENDPOINT_METADATA_REJECTED",restore_metadata=(self.rm[0],{**self.rm[1],**change}))
if __name__=="__main__":
    unittest.main()
    # unittest exits nonzero on failure.
