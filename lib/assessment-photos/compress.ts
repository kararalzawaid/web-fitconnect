const accepted = new Set(["image/jpeg", "image/png", "image/webp"]);
const limit = 5 * 1024 * 1024;

export function isAssessmentPhoto(file: File) {
  return accepted.has(file.type);
}

export async function compressPhoto(file: File) {
  if (!isAssessmentPhoto(file)) throw new Error("Choose a JPEG, PNG, or WebP photo.");
  if (file.size > 25 * 1024 * 1024) throw new Error("Choose a photo under 25 MB.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This photo could not be opened. Choose another file.");
  }
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Photo preparation is unavailable in this browser.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.72, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob?.type === "image/jpeg" && blob.size <= limit) return blob;
    }
  } finally {
    bitmap.close();
  }
  throw new Error("This photo could not be compressed under 5 MB.");
}
