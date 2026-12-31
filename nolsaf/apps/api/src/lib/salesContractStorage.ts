import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

function bucketName(): string {
  return String(
    process.env.SALES_CONTRACT_S3_BUCKET ||
      process.env.AWS_S3_BUCKET ||
      process.env.S3_BUCKET ||
      "",
  ).trim();
}

function s3Client(): S3Client {
  return new S3Client({
    region: process.env.AWS_REGION || "us-east-1",
    ...(process.env.AWS_S3_ENDPOINT
      ? {
          endpoint: process.env.AWS_S3_ENDPOINT,
          forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === "true",
        }
      : {}),
  });
}

export function hasSalesContractObjectStorage(): boolean {
  return Boolean(bucketName());
}

export async function storeSalesContractPdf(params: {
  partnerId: number;
  contractNumber: string;
  pdfSha256: string;
  pdf: Buffer;
}): Promise<string | null> {
  const bucket = bucketName();
  if (!bucket) return null;

  const safeContractNumber = params.contractNumber.replace(/[^A-Za-z0-9._-]/g, "_");
  const key = `private/sales-contracts/${params.partnerId}/${safeContractNumber}/${params.pdfSha256}.pdf`;
  await s3Client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: params.pdf,
      ContentType: "application/pdf",
      ContentDisposition: `attachment; filename="${safeContractNumber}.pdf"`,
      CacheControl: "private, no-store",
      ServerSideEncryption: process.env.SALES_CONTRACT_S3_KMS_KEY_ID ? "aws:kms" : "AES256",
      ...(process.env.SALES_CONTRACT_S3_KMS_KEY_ID
        ? { SSEKMSKeyId: process.env.SALES_CONTRACT_S3_KMS_KEY_ID }
        : {}),
      Metadata: {
        "contract-number": safeContractNumber,
        "sha256": params.pdfSha256,
      },
    }),
  );
  return `s3://${bucket}/${key}`;
}

/** AWS refused the key or the bucket, as opposed to being slow or away. */
const NOT_LET_IN = new Set(["InvalidAccessKeyId", "SignatureDoesNotMatch", "AccessDenied", "ExpiredToken", "InvalidToken", "TokenRefreshRequired", "NoSuchBucket", "PermanentRedirect", "CredentialsProviderError"]);

/**
 * A sponsor's signed contract, or an event's permits. Null where no private store works, in local development
 * only. Anywhere else a file that was not kept stops the request: nothing is recorded as signed without its paper.
 */
export async function storeProgrammeContract(params: { programmeKey: string; sha256: string; pdf: Buffer }): Promise<string | null> {
  const bucket = bucketName();
  if (!bucket) return null;
  const key = `private/programme-contracts/${params.programmeKey}/${params.sha256}.pdf`;
  const put = new PutObjectCommand({
    Bucket: bucket, Key: key, Body: params.pdf, ContentType: "application/pdf", ContentDisposition: 'attachment; filename="sponsor-contract.pdf"', CacheControl: "private, no-store",
    ServerSideEncryption: process.env.SALES_CONTRACT_S3_KMS_KEY_ID ? "aws:kms" : "AES256",
    ...(process.env.SALES_CONTRACT_S3_KMS_KEY_ID ? { SSEKMSKeyId: process.env.SALES_CONTRACT_S3_KMS_KEY_ID } : {}),
  });
  try { await s3Client().send(put); } catch (error: any) {
    const reason = String(error?.name || "unknown");
    if (process.env.NODE_ENV !== "production" && NOT_LET_IN.has(reason)) {
      console.warn(`Private file store refused this computer (${reason}). The file was NOT kept. Check AWS_ACCESS_KEY_ID in apps/api/.env.`);
      return null;
    }
    console.error(`Private file store failed (${reason}).`);
    throw Object.assign(new Error("The file could not be kept."), { refusal: { status: 503, body: { error: "The private file store did not take the file, so nothing was recorded. Try again, and tell the technical team if it repeats." } } });
  }
  return `s3://${bucket}/${key}`;
}

function parsePrivateS3Reference(reference: string, folder = "private/sales-contracts/"): { bucket: string; key: string } | null {
  const match = /^s3:\/\/([^/]+)\/(.+)$/.exec(String(reference || ""));
  if (!match) return null;
  const [, bucket, key] = match;
  if (
    !bucket ||
    bucket !== bucketName() ||
    !key ||
    !key.startsWith(folder)
  ) {
    return null;
  }
  return { bucket, key };
}

export const programmeContractUrl = (reference: string) => signedUrl(parsePrivateS3Reference(reference, "private/programme-contracts/"));
export const salesContractDownloadUrl = (reference: string) => signedUrl(parsePrivateS3Reference(reference));

async function signedUrl(parsed: { bucket: string; key: string } | null): Promise<string | null> {
  if (!parsed) return null;
  return getSignedUrl(
    s3Client() as any,
    new GetObjectCommand({ Bucket: parsed.bucket, Key: parsed.key }) as any,
    { expiresIn: 300 },
  );
}
