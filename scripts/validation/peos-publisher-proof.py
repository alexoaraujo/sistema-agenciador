#!/usr/bin/env python3
"""Protected Publisher credential diagnostic. No status publication or admission."""
import argparse, base64, copy, json, os, pathlib, re, subprocess, tempfile, time
import urllib.request, urllib.error
REPO='alexoaraujo/sistema-agenciador'
OWNER='alexoaraujo'; OWNER_ID=325264809
APP=6083101; INSTALL=189638645; SLUG='sistema-agenciador-peos-admission'
ENV='AGENCY-Protected-Admission-Publisher'
PERMS={'metadata':'read','statuses':'write'}
WORKFLOW='.github/workflows/peos-publisher-proof.yml'
ROOT='/repos/'+REPO
EP=ROOT+'/environments/'+ENV
class Hold(Exception): pass

def need(ok, code):
    if not ok: raise Hold(code)

def b64(x): return base64.urlsafe_b64encode(x).rstrip(b'=').decode('ascii')

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=urllib.request.build_opener(NoRedirect())

def request(path,token,method='GET',body=None):
    need(path.startswith('/') and not path.startswith('//'),'UNSAFE_PATH')
    req=urllib.request.Request('https://api.github.com'+path,headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'peos-app-readback','Content-Type':'application/json'},method=method,data=None if body is None else json.dumps(body).encode())
    try:
        with OPENER.open(req,timeout=30) as resp:
            if resp.status==204:return None
            data=json.load(resp)
            need(isinstance(data,(dict,list)),'RESPONSE_TYPE_INVALID')
            return data
    except urllib.error.HTTPError as e: raise Hold('HTTP_'+str(e.code)) from None
    except (urllib.error.URLError,TimeoutError,ValueError,OSError): raise Hold('TRANSPORT_OR_JSON_FAILURE') from None

def verify_app(a):
    need(a.get('id')==APP and a.get('slug')==SLUG and a.get('owner',{}).get('login')==OWNER and a.get('owner',{}).get('id')==OWNER_ID,'APP_IDENTITY_MISMATCH')
    need(a.get('permissions')==PERMS,'APP_PERMISSION_SCOPE_MISMATCH')
    need(a.get('events')==[],'APP_EVENTS_NOT_EMPTY')

def verify_install(i):
    need(i.get('id')==INSTALL and i.get('app_id')==APP and i.get('app_slug')==SLUG and i.get('account',{}).get('id')==OWNER_ID and i.get('account',{}).get('login')==OWNER,'INSTALLATION_IDENTITY_MISMATCH')
    need(i.get('repository_selection')=='selected' and 'suspended_at' in i and i['suspended_at'] is None,'INSTALLATION_SCOPE_OR_SUSPENSION')
    need(i.get('permissions')==PERMS and i.get('events')==[],'INSTALLATION_PERMISSION_SCOPE_MISMATCH')

def verify_repos(d):
    rows=d.get('repositories',[])
    need(d.get('total_count')==1 and len(rows)==1 and rows[0].get('full_name')==REPO,'REPOSITORY_SCOPE_MISMATCH')

def verify_token(d):
    need(d.get('permissions')=={'metadata':'read'},'TEMPORARY_TOKEN_PERMISSION_MISMATCH')
    need(isinstance(d.get('token'),str) and bool(d['token']),'TEMPORARY_TOKEN_MISSING')

def protection_checks(e,p):
    rules=e.get('protection_rules')
    valid_rules=isinstance(rules,list) and all(isinstance(x,dict) for x in rules)
    rules=rules if valid_rules else []
    reviewer_rules=[x for x in rules if x.get('type')=='required_reviewers']
    branch_rules=[x for x in rules if x.get('type')=='branch_policy']
    r=reviewer_rules[0] if len(reviewer_rules)==1 else {}
    rev=r.get('reviewers',[]); rev=rev if isinstance(rev,list) and all(isinstance(x,dict) for x in rev) else []
    bp=e.get('deployment_branch_policy') or {}; pol=p.get('branch_policies',[])
    # The branch policy rule can be returned separately from the reviewer rule.
    # Require one reviewer rule; tolerate at most one branch-policy rule, with
    # the exact main-only branch inventory verified independently. Reject unknown
    # or duplicate rules without removing them or claiming weaker protection.
    return {
        'environment_name': e.get('name')==ENV,
        'admin_bypass_disabled': e.get('can_admins_bypass') is False,
        'recognized_protection_rules': valid_rules and len(rules)==len(reviewer_rules)+len(branch_rules) and len(branch_rules)<=1,
        'exactly_one_required_reviewers_rule': len(reviewer_rules)==1,
        'required_reviewers_rule': r.get('type')=='required_reviewers',
        'prevent_self_review_disabled': r.get('prevent_self_review') is False,
        'sole_maintainer_reviewer': len(rev)==1 and rev[0].get('type')=='User' and rev[0].get('reviewer',{}).get('id')==OWNER_ID,
        'custom_branch_policies': bp.get('custom_branch_policies') is True,
        'protected_branches_mode_disabled': bp.get('protected_branches') is False,
        'branch_policy_inventory_complete': p.get('total_count')==len(pol),
        'exactly_main_branch_only': p.get('total_count')==1 and len(pol)==1 and pol[0].get('name')=='main' and pol[0].get('type')=='branch',
    }

def verify_env(e,p):
    need(all(protection_checks(e,p).values()),'PUBLISHER_PROTECTION_MISMATCH')


def verify_executor(e,run,main,checkout):
    need(isinstance(run,dict) and all(isinstance(run.get(k),dict) for k in ('repository','head_repository','actor','triggering_actor')),'RUN_RESPONSE_INVALID')
    need(isinstance(main,dict) and isinstance(main.get('object'),dict),'MAIN_RESPONSE_INVALID')
    sha=e.get('GITHUB_SHA',''); expected=e.get('APPROVED_EXECUTOR_SHA','')
    need(re.fullmatch('[0-9a-f]{40}',sha) and sha==expected==checkout==e.get('GITHUB_WORKFLOW_SHA')==main.get('object',{}).get('sha'),'EXECUTOR_SHA_MISMATCH')
    need(e.get('GITHUB_REPOSITORY')==REPO and e.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and e.get('GITHUB_REF')=='refs/heads/main' and e.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WORKFLOW+'@refs/heads/main','EXECUTOR_SCOPE_MISMATCH')
    need(e.get('GITHUB_RUN_ATTEMPT')=='1' and e.get('GITHUB_ACTOR_ID')==str(OWNER_ID) and e.get('GITHUB_ACTOR')==OWNER and e.get('GITHUB_TRIGGERING_ACTOR')==OWNER,'EXECUTOR_ACTOR_OR_ATTEMPT_MISMATCH')
    need(str(run.get('id'))==e.get('GITHUB_RUN_ID') and run.get('run_attempt')==1 and run.get('event')=='workflow_dispatch' and run.get('head_branch')=='main' and run.get('head_sha')==sha and run.get('path')==WORKFLOW and run.get('repository',{}).get('full_name')==REPO and run.get('head_repository',{}).get('full_name')==REPO,'RUN_BINDING_MISMATCH')
    need(run.get('actor',{}).get('id')==OWNER_ID and run.get('triggering_actor',{}).get('id')==OWNER_ID and run.get('status')=='in_progress','RUN_ACTOR_OR_STATE_MISMATCH')


def verify_approval(rows,environment):
    need(isinstance(rows,list) and type(environment.get('id')) is int and environment['id']>0,'APPROVAL_INVENTORY_INVALID')
    matched=[x for x in rows if any(y.get('id')==environment['id'] for y in x.get('environments',[]))]
    need(len(matched)==1,'APPROVAL_COUNT_MISMATCH')
    a=matched[0]
    need(a.get('state')=='approved' and a.get('user',{}).get('id')==OWNER_ID and a.get('user',{}).get('login')==OWNER and len(a.get('environments',[]))==1 and a['environments'][0].get('name')==ENV,'APPROVAL_IDENTITY_MISMATCH')


def sign_private_key(key):
    now=int(time.time());data=b64(b'{"alg":"RS256","typ":"JWT"}')+'.'+b64(json.dumps({'iat':now-60,'exp':now+480,'iss':str(APP)},separators=(',',':')).encode())
    # Runner temporary directory is private; key is never passed as a command argument.
    with tempfile.TemporaryDirectory(prefix='peos-publisher-') as d:
        p=pathlib.Path(d)/'key.pem';p.write_text(key);p.chmod(0o600)
        try:
            proc=subprocess.run(['openssl','dgst','-sha256','-sign',str(p),'-passin','pass:'],input=data.encode(),capture_output=True,timeout=15,env={'PATH':os.environ.get('PATH','/usr/bin:/bin')})
            need(proc.returncode==0 and bool(proc.stdout),'KEY_SIGNING_FAILED')
        except (OSError,subprocess.TimeoutExpired):raise Hold('OPENSSL_OR_SIGNING_FAILURE') from None
    return data+'.'+b64(proc.stdout)


def run(mode):
    out={'mode':mode,'repository':REPO,'publication':'NOT_PERFORMED','merge':'NOT_PERFORMED','production':'HOLD','operational_admission':'HOLD_NOT_ATTESTED','protected_executor':'HOLD'}
    token=None; stage='preflight'; key=os.environ.pop('PEOS_APP_PRIVATE_KEY',None); gh_token=os.environ.pop('GH_TOKEN',None)
    try:
        need(bool(gh_token),'RUNNER_TOKEN_MISSING')
        if mode=='preflight':need(key is None,'SECRET_IN_PREFLIGHT')
        def read(path):return request(path,gh_token)
        runid=os.environ.get('GITHUB_RUN_ID','');need(re.fullmatch('[1-9][0-9]*',runid),'RUN_ID_INVALID')
        runpath=ROOT+'/actions/runs/'+runid
        checkout=subprocess.run(['git','rev-parse','HEAD'],capture_output=True,text=True,check=True,timeout=10,env={'PATH':os.environ.get('PATH','/usr/bin:/bin')}).stdout.strip()
        def validate():
            verify_executor(os.environ,read(runpath),read(ROOT+'/git/ref/heads/main'),checkout)
            environment=read(EP);verify_env(environment,read(EP+'/deployment-branch-policies?per_page=100'))
            if mode=='protected':verify_approval(read(runpath+'/approvals'),environment)
        validate();out['executor_sha']=checkout;out['run_id']=runid;out['run_attempt']=1;out['environment_protection']='PASS'
        if mode=='preflight':out['result']='PASS_PREFLIGHT_NO_SECRET';return out,0
        out['approval_history']='PASS';stage='app'
        need(os.environ.get('PEOS_APP_ID')==str(APP) and os.environ.get('PEOS_INSTALLATION_ID')==str(INSTALL) and bool(key),'APP_BINDINGS_MISMATCH')
        signed=sign_private_key(key);key=None
        verify_app(request('/app',signed));out['app_identity']='PASS'
        verify_install(request('/app/installations/'+str(INSTALL),signed));verify_install(request(ROOT+'/installation',signed));out['installation']='PASS'
        stage='metadata_token';td=request('/app/installations/'+str(INSTALL)+'/access_tokens',signed,'POST',{'permissions':{'metadata':'read'}});token=td.get('token');verify_token(td);verify_repos(request('/installation/repositories?per_page=100',token));out['repository_scope']='PASS'
        stage='final_readback';validate();out['final_readback']='PASS'
    except Hold as e:out['failure']={'stage':stage,'code':str(e)}
    except Exception:out['failure']={'stage':stage,'code':'UNEXPECTED_RESPONSE_OR_LOCAL_ERROR'}
    finally:
        if token:
            try:request('/installation/token',token,'DELETE');out['temporary_token_revocation']='PASS'
            except Exception:out['temporary_token_revocation']='HOLD_REVOCATION_UNCONFIRMED'
    if out.get('final_readback')=='PASS' and out.get('temporary_token_revocation')=='PASS':
        out['protected_executor']='PASS_CREDENTIAL_DIAGNOSTIC_ONLY';out['result']='PASS_PUBLISHER_CREDENTIAL_ONLY_NOT_ADMISSION';return out,0
    return out,1


def selftest():
    s='a'*40;e={'GITHUB_SHA':s,'APPROVED_EXECUTOR_SHA':s,'GITHUB_WORKFLOW_SHA':s,'GITHUB_REPOSITORY':REPO,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':'refs/heads/main','GITHUB_WORKFLOW_REF':REPO+'/'+WORKFLOW+'@refs/heads/main','GITHUB_RUN_ATTEMPT':'1','GITHUB_ACTOR_ID':str(OWNER_ID),'GITHUB_ACTOR':OWNER,'GITHUB_TRIGGERING_ACTOR':OWNER,'GITHUB_RUN_ID':'42'}
    r={'id':42,'run_attempt':1,'event':'workflow_dispatch','head_branch':'main','head_sha':s,'path':WORKFLOW,'repository':{'full_name':REPO},'head_repository':{'full_name':REPO},'actor':{'id':OWNER_ID},'triggering_actor':{'id':OWNER_ID},'status':'in_progress'}
    m={'object':{'sha':s}};env={'id':123,'name':ENV,'can_admins_bypass':False,'protection_rules':[{'type':'branch_policy'},{'type':'required_reviewers','prevent_self_review':False,'reviewers':[{'type':'User','reviewer':{'id':OWNER_ID}}]}],'deployment_branch_policy':{'custom_branch_policies':True,'protected_branches':False}};pol={'total_count':1,'branch_policies':[{'name':'main','type':'branch'}]};ap=[{'state':'approved','user':{'id':OWNER_ID,'login':OWNER},'environments':[{'id':123,'name':ENV}]}]
    verify_executor(e,r,m,s);verify_env(env,pol);verify_approval(ap,env)
    a={'id':APP,'slug':SLUG,'owner':{'login':OWNER,'id':OWNER_ID},'permissions':PERMS,'events':[]};i={'id':INSTALL,'app_id':APP,'app_slug':SLUG,'account':{'id':OWNER_ID,'login':OWNER},'repository_selection':'selected','suspended_at':None,'permissions':PERMS,'events':[]};t={'token':'fixture','permissions':{'metadata':'read'}};d={'total_count':1,'repositories':[{'full_name':REPO}]}
    verify_app(a);verify_install(i);verify_token(t);verify_repos(d)
    cases=[]
    for k in e:cases.append((verify_executor,[dict(e,**{k:'wrong'}),r,m,s]))
    for k in r:cases.append((verify_executor,[e,dict(r,**{k:None}),m,s]))
    cases += [(verify_executor,[e,r,{'object':{'sha':'b'*40}},s]),(verify_executor,[e,r,m,'b'*40]),(verify_env,[dict(env,can_admins_bypass=True),pol]),(verify_env,[dict(env,protection_rules=[]),pol]),(verify_env,[env,dict(pol,branch_policies=[{'name':'*','type':'branch'}])]),(verify_approval,[[],env]),(verify_approval,[ap*2,env]),(verify_approval,[[dict(ap[0],state='rejected')],env]),(verify_approval,[[dict(ap[0],user={'id':1,'login':'other'})],env]),(verify_approval,[ap,dict(env,id=999)]),(verify_approval,[[dict(ap[0],environments=[{'id':123,'name':'Production'}])],env]),(verify_app,[dict(a,id=1)]),(verify_app,[dict(a,permissions={'metadata':'read','contents':'write'})]),(verify_install,[dict(i,suspended_at='now')]),(verify_install,[dict(i,repository_selection='all')]),(verify_token,[dict(t,permissions=PERMS)]),(verify_repos,[dict(d,total_count=2)])]
    for fn,args in cases:
        try:fn(*args)
        except Hold:continue
        raise AssertionError('NEGATIVE_ACCEPTED')
    return {'result':'PASS_SYNTHETIC_PUBLISHER_PROOF','positive_cases':2,'negative_cases':len(cases),'live_evidence':'NOT_ATTESTED','merge':'NOT_PERFORMED','production':'HOLD'}

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['selftest','preflight','protected']);args=p.parse_args()
    if args.mode=='selftest':print(json.dumps(selftest(),indent=2))
    else:
        out,rc=run(args.mode);print(json.dumps(out,indent=2));raise SystemExit(rc)
