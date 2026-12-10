// Envelope binário canônico, anterior à criptografia age. Sem rede ou CLI.
// O digest esperado do manifesto deve vir de referência independente.
import {createHash} from "node:crypto";
import {recoverJournalCheckpoint} from "./permanent-e2e-journal-custody.mjs";
const MAGIC=Buffer.from("PEOS-E2E-JOURNAL-V1\n","ascii");
const MAX_MANIFEST=4096,MAX_JOURNAL=131072;
const MAX_BUNDLE=MAGIC.length+8+MAX_MANIFEST+MAX_JOURNAL;
const need=v=>{if(!v)throw Error("REJECTED")};
const hash=b=>createHash("sha256").update(b).digest("hex");
export function packJournalCheckpoint(manifest,journal,x,expectedManifestSha256){
 try{
  recoverJournalCheckpoint(manifest,journal,x,expectedManifestSha256);
  const lengths=Buffer.alloc(8);lengths.writeUInt32BE(manifest.length,0);lengths.writeUInt32BE(journal.length,4);
  return Buffer.concat([MAGIC,lengths,manifest,journal]);
 }catch{throw Error("HOLD_JOURNAL_ENVELOPE_PACK")}
}
export function unpackJournalCheckpoint(bundle,x,expectedManifestSha256){
 try{
  need(Buffer.isBuffer(bundle)&&bundle.length>=MAGIC.length+8&&bundle.length<=MAX_BUNDLE&&bundle.subarray(0,MAGIC.length).equals(MAGIC));
  const m=bundle.readUInt32BE(MAGIC.length),j=bundle.readUInt32BE(MAGIC.length+4),offset=MAGIC.length+8;
  need(m>0&&m<=MAX_MANIFEST&&j>0&&j<=MAX_JOURNAL&&bundle.length===offset+m+j);
  const manifest=Buffer.from(bundle.subarray(offset,offset+m)),journal=Buffer.from(bundle.subarray(offset+m));
  const recovered=recoverJournalCheckpoint(manifest,journal,x,expectedManifestSha256);
  return Object.freeze({manifest,journal,recovered});
 }catch{throw Error("HOLD_JOURNAL_ENVELOPE_UNPACK")}
}
// Adaptador interno: o executor futuro deve fixar a implementação age,
// verificar o executável selado e vincular o destinatário à autorização.
// O prefixo age não autentica o ciphertext. O recibo continua não operacional.
export async function encryptJournalCheckpoint(manifest,journal,x,expectedManifestSha256,{recipient,expectedRecipientSha256,encrypt}={}){
 let bundle;
 try{
  need(typeof recipient==="string"&&/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(recipient)&&typeof expectedRecipientSha256==="string"&&/^[a-f0-9]{64}$/.test(expectedRecipientSha256)&&hash(recipient)===expectedRecipientSha256&&typeof encrypt==="function");
  bundle=packJournalCheckpoint(manifest,journal,x,expectedManifestSha256);
  const ciphertext=await encrypt(bundle,recipient);
  need(Buffer.isBuffer(ciphertext)&&ciphertext.length>32&&ciphertext.length<=262144&&ciphertext.subarray(0,22).equals(Buffer.from("age-encryption.org/v1\n")));
  const bytes=Buffer.from(ciphertext);
  return Object.freeze({ciphertext:bytes,ciphertextSha256:hash(bytes),ciphertextSize:bytes.length,manifestSha256:expectedManifestSha256,operationalAdmission:"NOT_ATTESTED",liveExecutionAuthorized:false});
 }catch{throw Error("HOLD_JOURNAL_ENCRYPTION")}
 finally{if(bundle)bundle.fill(0)}
}
export async function decryptJournalCheckpoint(ciphertext,x,expectedManifestSha256,expectedCiphertextSha256,{decrypt}={}){
 let bundle;
 try{
  need(Buffer.isBuffer(ciphertext)&&ciphertext.length>32&&ciphertext.length<=262144&&typeof expectedCiphertextSha256==="string"&&/^[a-f0-9]{64}$/.test(expectedCiphertextSha256)&&hash(ciphertext)===expectedCiphertextSha256&&ciphertext.subarray(0,22).equals(Buffer.from("age-encryption.org/v1\n"))&&typeof decrypt==="function");
  bundle=await decrypt(Buffer.from(ciphertext));
  const result=unpackJournalCheckpoint(bundle,x,expectedManifestSha256);
  return result;
 }catch{throw Error("HOLD_JOURNAL_DECRYPTION")}
 finally{if(Buffer.isBuffer(bundle))bundle.fill(0)}
}
