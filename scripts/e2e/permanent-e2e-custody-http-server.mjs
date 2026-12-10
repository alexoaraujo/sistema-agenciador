// Minimal Node HTTP listener for the independently hosted custody handler.
// Bind loopback by default; public TLS must terminate at a trusted reverse proxy.
import {createServer} from "node:http";
import {journalB2Scope as b2} from "./permanent-e2e-journal-b2.mjs";
const need=v=>{if(!v)throw Error("REJECTED")};
const json=(res,status,value)=>{res.writeHead(status,{"content-type":"application/json","cache-control":"no-store","connection":"close"});res.end(JSON.stringify(value))};
export function createCustodyPublisherHttpServer({handler,origin,host="127.0.0.1",port=8080,expectedHost,maxBodyBytes=16384}={}){
 try{
  need(typeof handler==="function"&&typeof origin==="string");
  const u=new URL(origin);need(u.protocol==="https:"&&u.origin===origin&&u.username===""&&u.password===""&&u.hash==="");
  need(typeof host==="string"&&host.length>0&&Number.isInteger(port)&&port>=0&&port<=65535&&Number.isInteger(maxBodyBytes)&&maxBodyBytes>0&&maxBodyBytes<=16384);
  const hostHeader=expectedHost??u.host;need(typeof hostHeader==="string"&&hostHeader.length>0&&hostHeader.length<=300);
  const server=createServer((req,res)=>{void handle(req,res).catch(()=>{if(!res.headersSent)json(res,500,{result:"HOLD_CUSTODY_HTTP_SERVER"});else res.destroy()})});
  async function handle(req,res){
   if(req.headers.host!==hostHeader){json(res,421,{result:"HOLD_CUSTODY_HTTP_HOST"});req.resume();return}
   if(req.method==="GET"&&req.url==="/healthz"){json(res,200,{status:"ok"});return}
   if(req.method!=="POST"||req.url!=="/v1/peos/custody-head"){json(res,404,{result:"NOT_FOUND"});req.resume();return}
   const declared=req.headers["content-length"];
   if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxBodyBytes)){json(res,413,{result:"HOLD_CUSTODY_HTTP_SIZE"});req.resume();return}
   const chunks=[];let size=0,oversized=false;
   for await(const chunk of req){size+=chunk.length;if(size>maxBodyBytes)oversized=true;else if(!oversized)chunks.push(Buffer.from(chunk))}
   if(oversized){json(res,413,{result:"HOLD_CUSTODY_HTTP_SIZE"});return}
   if(declared!==undefined&&Number(declared)!==size){json(res,400,{result:"HOLD_CUSTODY_HTTP_LENGTH"});return}
   const headers=new Headers();
   for(const name of ["authorization","content-type","accept","cache-control","cookie","content-encoding"]){
    const value=req.headers[name];if(typeof value==="string")headers.set(name,value);
   }
   const request=new Request(origin+req.url,{method:"POST",headers,body:Buffer.concat(chunks)});
   const response=await handler(request),body=Buffer.from(await response.arrayBuffer());
   res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(body);
  }
  server.headersTimeout=10000;
  server.requestTimeout=30000;
  server.timeout=30000;
  server.keepAliveTimeout=5000;
  server.maxHeadersCount=16;
  server.maxRequestsPerSocket=100;
  server.on("clientError",(_error,socket)=>{if(socket.writable)socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n")});
  return server;
 }catch{throw Error("HOLD_CUSTODY_HTTP_SERVER_CONFIG")}
}
