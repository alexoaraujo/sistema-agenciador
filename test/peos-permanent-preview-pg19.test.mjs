import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

test("cliente permanente PG19: testes Python sem rede ou Docker real",()=>{
 const path=fileURLToPath(new URL("./peos-permanent-preview-pg19.py",import.meta.url));
 const result=spawnSync("python3",["-B",path],{encoding:"utf8",timeout:30000,env:{PATH:process.env.PATH,LANG:"C",PYTHONDONTWRITEBYTECODE:"1"}});
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stderr,/Ran 11 tests/);
 assert.match(result.stderr,/OK\s*$/);
});
