import { Files } from "files-sdk";
import { neon as neonStorage } from "files-sdk/neon";

const BUCKET = "blotter-scans";

let cachedFiles: Files | null = null;

function getFilesClient(): Files | null {
  if (!process.env.AWS_ENDPOINT_URL_S3 || !process.env.AWS_ACCESS_KEY_ID) {
    return null;
  }
  if (!cachedFiles) {
    cachedFiles = new Files({ adapter: neonStorage({ bucket: BUCKET }) });
  }
  return cachedFiles;
}

export async function uploadBlotterScan(params: {
  buffer: Buffer;
  contentType: string;
  originalName: string;
}): Promise<{ key: string; presignedUrl: string }> {
  const files = getFilesClient();
  if (!files) {
    throw new Error("Neon Object Storage (AWS_* env vars) is not configured.");
  }

  const ext = params.originalName.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const key = `scans/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  await files.upload(key, params.buffer, {
    contentType: params.contentType || "image/jpeg",
  });

  const presignedUrl = await files.url(key, { expiresIn: 3600 });
  return { key, presignedUrl };
}

export async function getBlotterScanUrl(key: string): Promise<string | null> {
  const files = getFilesClient();
  if (!files) return null;
  try {
    return await files.url(key, { expiresIn: 3600 });
  } catch {
    return null;
  }
}
