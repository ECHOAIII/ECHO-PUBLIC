import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

function required(value, name) {
  const result = String(value ?? "").trim();
  if (!result) throw new Error("Filebase " + name + " is not configured.");
  return result;
}

/** Upload a private object using AWS SDK Signature V4. */
export async function putFilebaseObject(env, objectKey, body, contentType = "application/octet-stream", adapters = {}) {
  const rawEndpoint = String(env.FILEBASE_ENDPOINT || "https://s3.filebase.io").trim();
  const endpoint = rawEndpoint.endsWith("/") ? rawEndpoint.slice(0, -1) : rawEndpoint;
  const parsed = new URL(endpoint);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new Error("Filebase endpoint must be a clean HTTPS origin.");
  }

  const accessKeyId = required(env.FILEBASE_ACCESS_KEY_ID, "access key ID");
  const secretAccessKey = required(env.FILEBASE_SECRET_ACCESS_KEY, "secret access key");
  const bucket = required(env.FILEBASE_BUCKET_NAME, "bucket name");
  const region = String(env.FILEBASE_REGION || "auto").trim() || "auto";
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const Client = adapters.S3Client || S3Client;
  const Command = adapters.PutObjectCommand || PutObjectCommand;
  const client = new Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED"
  });

  try {
    return await client.send(new Command({
      Bucket: bucket,
      Key: String(objectKey),
      Body: bytes,
      ContentType: String(contentType || "application/octet-stream")
    }));
  } finally {
    if (typeof client.destroy === "function") client.destroy();
  }
}

export function getFilebaseSdkDiagnostic(error, stage = "put") {
  const metadata = error?.$metadata || {};
  return {
    stage,
    status: Number.isInteger(metadata.httpStatusCode) ? metadata.httpStatusCode : null,
    code: String(error?.Code || error?.code || error?.name || "S3_CLIENT_ERROR").slice(0, 120),
    message: String(error?.message || "Filebase S3 request failed").slice(0, 500),
    requestId: String(metadata.requestId || error?.RequestId || "").slice(0, 160),
    resource: String(error?.Resource || "").slice(0, 500)
  };
}
