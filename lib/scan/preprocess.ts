import { createHash } from "crypto";

export interface PreprocessedImageResult {
  buffer: Buffer;
  mimeType: string;
  sha256: string;
  width?: number;
  height?: number;
  preprocessed: boolean;
}

/**
 * Server-side image pre-processing with sharp:
 * - Auto-rotates based on EXIF orientation
 * - Downscales oversized camera photos to max 2048px
 * - Optionally boosts contrast/grayscale for low-light or blurry scans
 * - Compresses to JPEG/PNG within Gemini payload limits
 */
export async function preprocessImageBuffer(
  input: Buffer,
  mimeType: string,
  options?: {
    maxDimension?: number;
    enhanceContrast?: boolean;
    quality?: number;
  }
): Promise<PreprocessedImageResult> {
  const maxDimension = options?.maxDimension ?? 2048;
  const quality = options?.quality ?? 85;

  try {
    const sharpMod = await import("sharp");
    const sharp = sharpMod.default;
    let pipeline = sharp(input).rotate().resize({
      width: maxDimension,
      height: maxDimension,
      fit: "inside",
      withoutEnlargement: true,
    });

    if (options?.enhanceContrast) {
      pipeline = pipeline.grayscale().normalize();
    }

    const outFormat = mimeType === "image/png" && !options?.enhanceContrast ? "png" : "jpeg";
    const { data, info } =
      outFormat === "png"
        ? await pipeline.png({ compressionLevel: 8 }).toBuffer({ resolveWithObject: true })
        : await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer({ resolveWithObject: true });

    const outMime = outFormat === "png" ? "image/png" : "image/jpeg";
    const sha256 = createHash("sha256").update(data).digest("hex");

    return {
      buffer: data,
      mimeType: outMime,
      sha256,
      width: info.width,
      height: info.height,
      preprocessed: true,
    };
  } catch {
    // Graceful fallback if sharp cannot decode (e.g. mocked test buffer)
    return {
      buffer: input,
      mimeType,
      sha256: createHash("sha256").update(input).digest("hex"),
      preprocessed: false,
    };
  }
}
