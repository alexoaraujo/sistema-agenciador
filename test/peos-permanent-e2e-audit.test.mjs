import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const path=fileURLToPath(new URL("../scripts/validation/peos-permanent-e2e-audit.py",import.meta.url));
test("PG19 auditoria: configuração, SQL fixo e saída limitada offline",()=>{
 const code=String.raw`
import importlib.util,sys,json
s=importlib.util.spec_from_file_location("audit",sys.argv[1]);a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
url="postgresql://agenciador_audit_login:synthetic@"+a.HOST+"/agenciador?sslmode=verify-full&channel_binding=require"
assert a.config(url)["PGUSER"]=="agenciador_audit_login"
for bad in [url.replace("audit_login","runtime_login"),url.replace("verify-full","require"),url.replace("/agenciador?","/agenciador_db?"),url+"&sslmode=verify-full",url.replace("synthetic","%0A")]:
 try:a.config(bad)
 except ValueError:pass
 else:raise AssertionError("URL accepted")
ids={r:"00000000-0000-4000-8000-"+str(i).zfill(12) for i,r in enumerate(sorted(a.RESOURCES),1)}
q=a.query(ids)
assert "BEGIN READ ONLY" in q and "SET LOCAL ROLE agenciador_audit_reader" in q and "\\if :audit_ok" in q and "LIMIT 18" in q
assert "FROM agency.audit_events WHERE entity_id IN" in q
for v in ids.values():assert v in q
try:a.query({**ids,"companies":"'; DROP TABLE x;--"})
except ValueError:pass
else:raise AssertionError("invalid id")
rows=[{"id":str(i+1),"entity_id":list(ids.values())[i%5],"event_type":"synthetic","actor_subject":"synthetic","occurred_at":"2026-12-09T18:00:00.000000Z"} for i in range(17)]
raw=("AUDIT_GUARD_PASS\n"+json.dumps(rows)+"\n").encode()
assert a.parse_output(raw,ids)==rows
for bad in [b"AUDIT_GUARD_HOLD\n",raw.replace(b"PASS",b"HOLD"),b"x"*65537,("AUDIT_GUARD_PASS\n"+json.dumps(rows[:-1])+"\n").encode()]:
 try:a.parse_output(bad,ids)
 except ValueError:pass
 else:raise AssertionError("invalid output")
`;
 const r=spawnSync("python3",["-I","-B","-c",code,path],{encoding:"utf8",timeout:10000});assert.equal(r.status,0,r.stderr);
});

test("bridge E2E: escopo exato, entrada restrita, falhas antes de SQL",()=>{
 const bridge=fileURLToPath(new URL("../scripts/validation/peos-permanent-e2e-audit-bridge.py",import.meta.url));
 const code="\nimport importlib.util,sys,json,subprocess\ns=importlib.util.spec_from_file_location(\"bridge\",sys.argv[1]);b=importlib.util.module_from_spec(s);s.loader.exec_module(b)\ne={\"GITHUB_REPOSITORY\":b.REPOSITORY,\"GITHUB_EVENT_NAME\":\"workflow_dispatch\",\"GITHUB_REF\":\"refs/heads/main\",\"GITHUB_WORKFLOW_REF\":b.WORKFLOW,\"GITHUB_SHA\":\"a\"*40,\"GITHUB_WORKFLOW_SHA\":\"a\"*40,\"GITHUB_RUN_ID\":\"12\",\"GITHUB_RUN_ATTEMPT\":\"1\",\"PEOS_E2E_PRIVATE_DIR\":\"/tmp/peos-permanent-e2e-private-12-1\"}\nassert b.context(e)[:2]==(12,1)\nv={\"purpose\":\"fixture-audit\",\"image\":\"sha256:\"+\"a\"*64,\"url\":\"synthetic-invalid\",\"ids\":{}}\nraw=json.dumps(v).encode();assert b.request(raw)==v\nfor patch in [{\"GITHUB_REF\":\"refs/heads/development\"},{\"GITHUB_EVENT_NAME\":\"pull_request\"},{\"GITHUB_WORKFLOW_REF\":b.WORKFLOW.replace(\"e2e.yml\",\"probe.yml\")},{\"GITHUB_WORKFLOW_SHA\":\"b\"*40},{\"GITHUB_RUN_ID\":\"9007199254740992\"},{\"PEOS_E2E_PRIVATE_DIR\":\"/tmp/peos-permanent-e2e-private-12-2\"}]:\n try:b.execute(raw,{**e,**patch})\n except ValueError as err:assert str(err)==\"HOLD_PERMANENT_E2E_AUDIT_BRIDGE\"\n else:raise AssertionError(\"context accepted\")\nfor bad in [b\"\",b\"x\"*16385,raw.replace(b\"fixture-audit\",b\"runtime\"),raw[:-1]+b',\"url\":\"duplicate\"}',json.dumps({**v,\"image\":\"postgres:latest\"}).encode(),json.dumps({**v,\"secret\":\"synthetic\"}).encode()]:\n try:b.request(bad)\n except ValueError:pass\n else:raise AssertionError(\"request accepted\")\ntry:b.execute(raw,e)\nexcept ValueError as err:assert str(err)==\"HOLD_PERMANENT_E2E_AUDIT_BRIDGE\"\nelse:raise AssertionError(\"invalid URL accepted\")\np=subprocess.run([sys.executable,\"-I\",\"-B\",sys.argv[1]],input=raw,capture_output=True)\nassert p.returncode!=0 and p.stdout==b\"\" and b\"HOLD_PERMANENT_E2E_AUDIT_NO_EXECUTOR\" in p.stderr\n";
 const r=spawnSync("python3",["-I","-B","-c",code,bridge],{encoding:"utf8",timeout:10000});assert.equal(r.status,0,r.stderr);
});
