"""Orchestration fixtures: no real API, no real credentials."""
import importlib.util, os, pathlib, types
from unittest.mock import patch
s=importlib.util.spec_from_file_location('proof',pathlib.Path(__file__).parent/'peos-publisher-proof.py'); p=importlib.util.module_from_spec(s);s.loader.exec_module(p)
sha='a'*40
base={'GITHUB_SHA':sha,'APPROVED_EXECUTOR_SHA':sha,'GITHUB_WORKFLOW_SHA':sha,'GITHUB_REPOSITORY':p.REPO,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':'refs/heads/main','GITHUB_WORKFLOW_REF':p.REPO+'/'+p.WORKFLOW+'@refs/heads/main','GITHUB_RUN_ATTEMPT':'1','GITHUB_ACTOR_ID':str(p.OWNER_ID),'GITHUB_ACTOR':p.OWNER,'GITHUB_TRIGGERING_ACTOR':p.OWNER,'GITHUB_RUN_ID':'42','GH_TOKEN':'fixture-runner-token','PEOS_APP_ID':str(p.APP),'PEOS_INSTALLATION_ID':str(p.INSTALL)}
r={'id':42,'run_attempt':1,'event':'workflow_dispatch','head_branch':'main','head_sha':sha,'path':p.WORKFLOW,'repository':{'full_name':p.REPO},'head_repository':{'full_name':p.REPO},'actor':{'id':p.OWNER_ID},'triggering_actor':{'id':p.OWNER_ID},'status':'in_progress'}
env={'id':123,'name':p.ENV,'can_admins_bypass':False,'protection_rules':[{'type':'branch_policy'},{'type':'required_reviewers','prevent_self_review':False,'reviewers':[{'type':'User','reviewer':{'id':p.OWNER_ID}}]}],'deployment_branch_policy':{'custom_branch_policies':True,'protected_branches':False}}
pol={'total_count':1,'branch_policies':[{'name':'main','type':'branch'}]};approval=[{'state':'approved','user':{'id':p.OWNER_ID,'login':p.OWNER},'environments':[{'id':123,'name':p.ENV}]}]
a={'id':p.APP,'slug':p.SLUG,'owner':{'login':p.OWNER,'id':p.OWNER_ID},'permissions':p.PERMS,'events':[]};i={'id':p.INSTALL,'app_id':p.APP,'app_slug':p.SLUG,'account':{'id':p.OWNER_ID,'login':p.OWNER},'repository_selection':'selected','suspended_at':None,'permissions':p.PERMS,'events':[]}
def test(case,mode='protected'):
    events=[]; checks=0
    def req(path,token,method='GET',body=None):
        nonlocal checks
        events.append((method,path))
        if path==p.ROOT+'/actions/runs/42':return r
        if path==p.ROOT+'/git/ref/heads/main':
            checks+=1;return {'object':{'sha':'b'*40 if case=='changed_main' and checks>1 else sha}}
        if path==p.EP:return env
        if path==p.EP+'/deployment-branch-policies?per_page=100':return pol
        if path==p.ROOT+'/actions/runs/42/approvals':return [] if case=='missing_approval' else approval
        if path=='/app':return a
        if path in ['/app/installations/'+str(p.INSTALL),p.ROOT+'/installation']:return i
        if method=='POST' and path=='/app/installations/'+str(p.INSTALL)+'/access_tokens':
            assert body=={'permissions':{'metadata':'read'}};return {'token':'fixture-token','permissions':{'metadata':'read'}}
        if path=='/installation/repositories?per_page=100':return {'total_count':2 if case=='bad_scope' else 1,'repositories':[{'full_name':p.REPO}]}
        if method=='DELETE' and path=='/installation/token':
            if case=='revocation_failed':raise p.Hold('HTTP_403')
            return None
        raise AssertionError('unexpected endpoint')
    E=base.copy()
    if mode=='protected' or case=='secret_in_preflight':E['PEOS_APP_PRIVATE_KEY']='fixture-key'
    with patch.dict(os.environ,E,clear=True),patch.object(p,'request',side_effect=req),patch.object(p,'sign_private_key',return_value='fixture-jwt') as sign,patch.object(p.subprocess,'run',return_value=types.SimpleNamespace(stdout=sha+'\n')):
        out,rc=p.run(mode)
        if case=='ok':assert rc==0 and out['result']=='PASS_PUBLISHER_CREDENTIAL_ONLY_NOT_ADMISSION'
        elif case=='preflight':assert rc==0 and out['result']=='PASS_PREFLIGHT_NO_SECRET' and sign.call_count==0
        else:assert rc==1 and out['protected_executor']=='HOLD'
        if case in ('missing_approval','secret_in_preflight'):assert sign.call_count==0 and not any(x[0]=='POST' for x in events)
        if case in ('ok','bad_scope','changed_main','revocation_failed'):assert ('DELETE','/installation/token') in events
        assert not any('/statuses/' in path or '/merges' in path or '/rulesets' in path for method,path in events)
for c in ('ok','bad_scope','changed_main','revocation_failed','missing_approval'):test(c)
test('preflight','preflight');test('secret_in_preflight','preflight')
print('PASS_OFFLINE_ORCHESTRATION 7/7')
