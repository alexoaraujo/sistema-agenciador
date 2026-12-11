// Contrato de configuração da custódia. A variável protegida é proposta,
// não provisionada. Não contém credenciais nem autoriza execução live.
import {createHash,createPublicKey} from "node:crypto";
import {e2eScope,verifyE2EAuthorization} from "./permanent-e2e-contract.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
const keys=["version","purpose","repository","environment","controller","candidate","deployment","runId","attempt","origin","publicKeySha256","recipientSha256","writerKeyIdSha256","readerKeyIdSha256","toolchainManifestSha256","awsImageId","issuedAt","expiresAt","revoked"];
export const custodyAuthorizationVariable="PEOS_PERMANENT_E2E_CUSTODY_AUTHORIZATION";
const secret=v=>typeof v==="string"&&v.length>0&&v.length<=8192&&/^[\x21-\x7e]+$/.test(v)&&!v.includes(":");
export function verifyPreparedCustodyConfig(e,x,expectedRaw,remoteRaw,now){
 try{
  const a=verifyE2EAuthorization(e.PEOS_PERMANENT_E2E_AUTHORIZATION,e.PEOS_PERMANENT_E2E_AUTHORIZATION,x,now);
  need(typeof expectedRaw==="string"&&expectedRaw.length<=4096&&expectedRaw===remoteRaw&&expectedRaw===e[custodyAuthorizationVariable]);
  const c=JSON.parse(expectedRaw);
  need(c&&Object.keys(c).sort().join(",")===[...keys].sort().join(",")&&canonical(c)===expectedRaw&&c.version===1&&c.purpose==="permanent-preview-journal-custody"&&c.repository===e2eScope.repository&&c.environment===e2eScope.environment&&c.revoked===false);
  need(["controller","candidate","deployment","runId","attempt"].every(k=>c[k]===x[k])&&c.issuedAt===a.issuedAt&&c.expiresAt===a.expiresAt);
  need(typeof c.origin==="string"&&/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(c.origin)&&c.origin.length<=253&&new URL(c.origin).origin===c.origin&&c.origin!=="https://"+e2eScope.alias);
  const pem=e.PEOS_CUSTODY_PUBLIC_KEY;
  need(typeof pem==="string"&&pem.length<=512&&pem.startsWith("-----BEGIN PUBLIC KEY-----"));
  const publicKey=createPublicKey(pem);
  need(publicKey.asymmetricKeyType==="ed25519"&&hash(publicKey.export({format:"der",type:"spki"}))===c.publicKeySha256);
  const recipient=e.PEOS_CUSTODY_AGE_RECIPIENT;
  need(typeof recipient==="string"&&/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(recipient)&&hash(recipient)===c.recipientSha256);
  const writer={keyId:e.PEOS_CUSTODY_B2_WRITE_KEY_ID,applicationKey:e.PEOS_CUSTODY_B2_WRITE_KEY},reader={keyId:e.PEOS_CUSTODY_B2_READ_KEY_ID,applicationKey:e.PEOS_CUSTODY_B2_READ_KEY};
  need([writer.keyId,writer.applicationKey,reader.keyId,reader.applicationKey].every(secret)&&writer.keyId!==reader.keyId&&writer.applicationKey!==reader.applicationKey&&hash(writer.keyId)===c.writerKeyIdSha256&&hash(reader.keyId)===c.readerKeyIdSha256);
  need(/^[a-f0-9]{64}$/.test(c.toolchainManifestSha256)&&c.toolchainManifestSha256===e.AGENCY_TOOLCHAIN_MANIFEST_SHA&&/^sha256:[a-f0-9]{64}$/.test(c.awsImageId));
  return Object.freeze({origin:c.origin,expectedOriginSha256:hash(c.origin),publicKey,expectedPublicKeySha256:c.publicKeySha256,recipient,expectedRecipientSha256:c.recipientSha256,writer:Object.freeze(writer),reader:Object.freeze(reader),expectedImageId:c.awsImageId,toolchainManifestSha256:c.toolchainManifestSha256});
 }catch{throw Error("HOLD_PREPARED_CUSTODY_CONFIG")}
}
