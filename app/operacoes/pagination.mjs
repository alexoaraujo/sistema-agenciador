// O registro adicional comprova a existência de uma próxima página.
export const PAGE_SIZE=25;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** @param {string} query @param {string|null} after */
export function pageQuery(query,after){
 const params=new URLSearchParams({limit:String(PAGE_SIZE+1)});
 if(query)params.set("q",query);
 if(after!==null){
  if(!UUID.test(after))throw new Error("Cursor inválido.");
  params.set("after",after);
 }
 return params.toString();
}
/** @template {{id:string}} T @param {unknown} value @param {string|null} [after] @returns {{rows:T[],hasNext:boolean}} */
export function splitPage(value,after=null){
 if(!Array.isArray(value)||value.length>PAGE_SIZE+1||value.some(r=>!r||typeof r.id!=="string"||!UUID.test(r.id)))throw new Error("Resposta de paginação inválida.");
 const ids=value.map(r=>r.id.toLowerCase());
 // O servidor deve respeitar o limite exclusivo solicitado, mesmo com IDs ordenados.
 if(after!==null&&(!UUID.test(after)||ids.some(id=>id<=after.toLowerCase())))throw new Error("Limite do cursor inválido.");
 if(ids.some((id,i)=>i>0&&id<=ids[i-1]))throw new Error("Ordem de paginação inválida.");
 return {rows:value.slice(0,PAGE_SIZE),hasNext:value.length>PAGE_SIZE};
}
