#!/usr/bin/env python3
import importlib.util, os, pathlib, unittest, unittest.mock
p=pathlib.Path(__file__).with_name("agency-external-backup.py")
spec=importlib.util.spec_from_file_location("custody",p); c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
class Scope(unittest.TestCase):
    def test_scope(self):
        for mode in ("backup","readback","restore"):
            required=["listBuckets","readBucketRetentions"]+(["writeFiles","writeFileRetentions"] if mode=="backup" else ["readFiles","readFileRetentions"])
            env={"AGENCY_B2_BUCKET":c.BUCKET,"AGENCY_B2_BUCKET_ID":c.BUCKET_ID,"AGENCY_B2_PREFIX":c.PREFIX,"AGENCY_B2_REGION":"us-east-005","AGENCY_B2_ENDPOINT":c.ENDPOINT,"AWS_ACCESS_KEY_ID":"synthetic-id","AWS_SECRET_ACCESS_KEY":"synthetic-secret"}
            for defect in ("none","wrong_prefix","wrong_bucket","extra_delete","public","unlocked","wrong_endpoint","missing_cap"):
                allowed={"buckets":[{"id":c.BUCKET_ID,"name":c.BUCKET}],"namePrefix":c.PREFIX,"capabilities":required.copy()}
                api={"s3ApiUrl":c.ENDPOINT,"apiUrl":"https://api001.backblazeb2.com","allowed":allowed}
                b={"bucketId":c.BUCKET_ID,"bucketName":c.BUCKET,"bucketType":"allPrivate","fileLockConfiguration":{"isClientAuthorizedToRead":True,"value":{"isFileLockEnabled":True}}}
                if defect=="wrong_prefix": allowed["namePrefix"]=""
                if defect=="wrong_bucket": allowed["buckets"][0]["id"]="other"
                if defect=="extra_delete": allowed["capabilities"].append("deleteFiles")
                if defect=="public": b["bucketType"]="allPublic"
                if defect=="unlocked": b["fileLockConfiguration"]["value"]["isFileLockEnabled"]=False
                if defect=="wrong_endpoint": api["s3ApiUrl"]="https://s3.us-west-001.backblazeb2.com"
                if defect=="missing_cap": allowed["capabilities"].pop()
                response={"apiInfo":{"storageApi":api},"authorizationToken":"synthetic-token","accountId":"synthetic"}
                with unittest.mock.patch.dict(os.environ,env,clear=True),unittest.mock.patch.object(c,"b2_json",side_effect=[response,{"buckets":[b]}]):
                    if defect=="none": c.attest_b2(mode)
                    else:
                        with self.assertRaises(ValueError): c.attest_b2(mode)
if __name__=="__main__": unittest.main()
