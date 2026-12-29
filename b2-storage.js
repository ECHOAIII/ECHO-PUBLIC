// Private S3-compatible object storage for Cloudflare Workers.
// New objects use Filebase; legacy object keys continue using Backblaze B2.
// Keep this module on the deployment build path so storage-provider changes ship with the Worker.
const encoder=new TextEncoder();
function hex(bytes){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("")}
function enc(value){return encodeURIComponent(String(value)).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase())}
function encodePath(path){return path.split("/").map(enc).join("/")}
function canonicalQuery(params){return [...params.entries()].map(([k,v])=>[enc(k),enc(v)]).sort((a,b)=>a[0]===b[0]?(a[1]<b[1]?-1:a[1]>b[1]?1:0):(a[0]<b[0]?-1:a[0]>b[0]?1:0)).map(([k,v])=>k+"="+v).join("&")}
async function sha256Hex(value){return hex(await crypto.subtle.digest("SHA-256",encoder.encode(value)))}
async function hmac(key,value){const k=await crypto.subtle.importKey("raw",key,{name:"HMAC",hash:"SHA-256"},false,["sign"]);return new Uint8Array(await crypto.subtle.sign("HMAC",k,encoder.encode(value)))}
async function signingKey(secret,date,region){const a=await hmac(encoder.encode("AWS4"+secret),date),b=await hmac(a,region),c=await hmac(b,"s3");return hmac(c,"aws4_request")}
export function getFilebaseConfigurationStatus(env){return {accessKeyId:Boolean(String(env.FILEBASE_ACCESS_KEY_ID||"").trim()),secretAccessKey:Boolean(String(env.FILEBASE_SECRET_ACCESS_KEY||"").trim()),bucketName:Boolean(String(env.FILEBASE_BUCKET_NAME||"").trim())}}
export function isFilebaseConfigured(env){const s=getFilebaseConfigurationStatus(env);return s.accessKeyId&&s.secretAccessKey&&s.bucketName}
export function isB2Configured(env){return Boolean(String(env.B2_KEY_ID||"").trim()&&String(env.B2_APPLICATION_KEY||"").trim()&&String(env.B2_BUCKET_NAME||"").trim())}
function getConfig(env,provider){
 const f=provider==="filebase",keyId=String(f?env.FILEBASE_ACCESS_KEY_ID||"":env.B2_KEY_ID||"").trim(),secret=String(f?env.FILEBASE_SECRET_ACCESS_KEY||"":env.B2_APPLICATION_KEY||"").trim(),bucket=String(f?env.FILEBASE_BUCKET_NAME||"":env.B2_BUCKET_NAME||"").trim();
 const endpoint=String(f?(env.FILEBASE_ENDPOINT||"https://s3.filebase.io"):(env.B2_ENDPOINT||"https://s3.us-east-005.backblazeb2.com")).trim().replace(/\/$/,""),region=String(f?(env.FILEBASE_REGION||"auto"):(env.B2_REGION||"us-east-005")).trim();
 if(!keyId||!secret||!bucket)throw new Error(provider.toUpperCase()+" storage secrets are not configured.");
 const parsed=new URL(endpoint);if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.search||parsed.hash)throw new Error("Object storage endpoint must be a clean HTTPS origin.");
 return {keyId,secret,bucket,endpoint,host:parsed.host,region}
}
async function createPresignedUrl(env,provider,method,objectKey,expiresSeconds=600){
 const c=getConfig(env,provider);if(!["GET","PUT","HEAD","DELETE"].includes(method))throw new Error("Unsupported object storage operation.");if(!Number.isInteger(expiresSeconds)||expiresSeconds<1||expiresSeconds>604800)throw new Error("Invalid URL expiration.");
 const now=new Date(),amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,""),date=amzDate.slice(0,8),scope=date+"/"+c.region+"/s3/aws4_request",path="/"+enc(c.bucket)+"/"+encodePath(objectKey);
 const params=new URLSearchParams({"X-Amz-Algorithm":"AWS4-HMAC-SHA256","X-Amz-Credential":c.keyId+"/"+scope,"X-Amz-Date":amzDate,"X-Amz-Expires":String(expiresSeconds),"X-Amz-SignedHeaders":"host"}),query=canonicalQuery(params);
 const canonical=[method,path,query,"host:"+c.host,"host","UNSIGNED-PAYLOAD"].join("\n"),toSign=["AWS4-HMAC-SHA256",amzDate,scope,await sha256Hex(canonical)].join("\n"),key=await signingKey(c.secret,date,c.region);
 return c.endpoint+path+"?"+query+"&X-Amz-Signature="+hex(await hmac(key,toSign))
}

export async function createFilebaseSignedPutRequest(env,objectKey,body,contentType="application/octet-stream"){
 const c=getConfig(env,"filebase");
 const bytes=body instanceof Uint8Array?body:new Uint8Array(body);
 const now=new Date(),amzDate=now.toISOString().replace(/[:-]|\\.\\d{3}/g,""),date=amzDate.slice(0,8);
 const scope=date+"/"+c.region+"/s3/aws4_request";
 const path="/"+enc(c.bucket)+"/"+encodePath(objectKey);
 const payloadHash=hex(await crypto.subtle.digest("SHA-256",bytes));
 const signedHeaders="content-type;host;x-amz-content-sha256;x-amz-date";
 const canonicalHeaders="content-type:"+String(contentType).trim()+"\\nhost:"+c.host+"\\nx-amz-content-sha256:"+payloadHash+"\\nx-amz-date:"+amzDate;
 const canonicalRequest=["PUT",path,"",canonicalHeaders,signedHeaders,payloadHash].join("\\n");
 const toSign=["AWS4-HMAC-SHA256",amzDate,scope,await sha256Hex(canonicalRequest)].join("\\n");
 const key=await signingKey(c.secret,date,c.region);
 const signature=hex(await hmac(key,toSign));
 return {
  url:c.endpoint+path,
  headers:{
   "Content-Type":String(contentType).trim(),
   "X-Amz-Content-Sha256":payloadHash,
   "X-Amz-Date":amzDate,
   "Authorization":"AWS4-HMAC-SHA256 Credential="+c.keyId+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature
  }
 };
}
export async function createB2PresignedUrl(env,method,key,expires=600){return createPresignedUrl(env,"b2",method,key,expires)}
export async function createFilebasePresignedUrl(env,method,key,expires=600){return createPresignedUrl(env,"filebase",method,key,expires)}
export function createNewStorageObjectKey(env,visitorId,fileId){return "filebase/"+visitorId+"/"+fileId}
export async function createObjectStoragePresignedUrl(env,method,key,expires=600){return String(key).startsWith("filebase/")?createFilebasePresignedUrl(env,method,key,expires):createB2PresignedUrl(env,method,key,expires)}

// [deploy-echo-api] Publish Filebase credential normalization and diagnostics.

// [deploy-echo-api] Publish Filebase credential normalization and provider diagnostics.
