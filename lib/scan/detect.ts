import { createHash } from "crypto";

export type DetectedFileKind =
  | "XLSX"
  | "XLS"
  | "CSV"
  | "TSV"
  | "JSON"
  | "PDF"
  | "PNG"
  | "JPEG"
  | "WEBP"
  | "HEIC"
  | "UNKNOWN";

export interface FileDetectionResult {
  ok: boolean;
  kind: DetectedFileKind;
  mimeType: string;
  sanitizedName: string;
  sha256: string;
  sizeBytes: number;
  error?: string;
  warnings: string[];
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export function sanitizeScanFilename(rawName: string): string {
  const base = rawName.replace(/\\/g, "/").split("/").pop() || "upload";
  const cleaned = base.replace(/[\x00-\x1f<>:"|?*]/g, "_").replace(/^\.+/, "").trim();
  return cleaned.slice(0, 180) || "upload";
}

function isLikelyTextBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096);
  let controlCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i]!;
    if (b === 0) return false; // NUL byte -> binary
    if (b < 0x09 || (b > 0x0d && b < 0x20)) {
      controlCount++;
    }
  }
  return controlCount / Math.max(1, sampleLen) < 0.05;
}

export function detectScanFile(
  buffer: Buffer,
  rawFileName: string,
  options?: {
    maxBytes?: number;
    allowedKinds?: DetectedFileKind[];
  }
): FileDetectionResult {
  const sanitizedName = sanitizeScanFilename(rawFileName);
  const ext = sanitizedName.split(".").pop()?.toLowerCase() || "";
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const warnings: string[] = [];

  if (!buffer || buffer.length === 0) {
    return {
      ok: false,
      kind: "UNKNOWN",
      mimeType: "application/octet-stream",
      sanitizedName,
      sha256: "",
      sizeBytes: 0,
      error: "Uploaded file is empty (0 bytes).",
      warnings,
    };
  }

  if (buffer.length > maxBytes) {
    return {
      ok: false,
      kind: "UNKNOWN",
      mimeType: "application/octet-stream",
      sanitizedName,
      sha256: "",
      sizeBytes: buffer.length,
      error: `File size exceeds ${(maxBytes / (1024 * 1024)).toFixed(1)} MB limit.`,
      warnings,
    };
  }

  const sha256 = createHash("sha256").update(buffer).digest("hex");

  // Reject Windows PE / ELF executables immediately
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) // ELF
  ) {
    return {
      ok: false,
      kind: "UNKNOWN",
      mimeType: "application/octet-stream",
      sanitizedName,
      sha256,
      sizeBytes: buffer.length,
      error: "Executable files are blocked for security.",
      warnings,
    };
  }

  let kind: DetectedFileKind = "UNKNOWN";
  let mimeType = "application/octet-stream";

  // 1. PDF (%PDF-)
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    kind = "PDF";
    mimeType = "application/pdf";
    const headLatin = buffer.subarray(0, Math.min(buffer.length, 65536)).toString("latin1");
    if (/\/Encrypt\b/.test(headLatin)) {
      return {
        ok: false,
        kind,
        mimeType,
        sanitizedName,
        sha256,
        sizeBytes: buffer.length,
        error: "Password-protected PDF files cannot be scanned. Please unlock the PDF and retry.",
        warnings,
      };
    }
  }
  // 2. PNG
  else if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    kind = "PNG";
    mimeType = "image/png";
  }
  // 3. JPEG
  else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    kind = "JPEG";
    mimeType = "image/jpeg";
  }
  // 4. WEBP
  else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    kind = "WEBP";
    mimeType = "image/webp";
  }
  // 5. HEIC / HEIF
  else if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString("ascii") === "ftyp" &&
    /^(heic|heix|hevc|mif1|msf1)$/i.test(buffer.subarray(8, 12).toString("ascii"))
  ) {
    kind = "HEIC";
    mimeType = "image/heic";
  }
  // 6. ZIP-based Office OpenXML (.xlsx / .xlsm)
  else if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    const zipText = buffer.subarray(0, Math.min(buffer.length, 262144)).toString("latin1");
    if (ext === "xlsm" || zipText.includes("vbaProject.bin")) {
      return {
        ok: false,
        kind: "UNKNOWN",
        mimeType: "application/vnd.ms-excel.sheet.macroEnabled.12",
        sanitizedName,
        sha256,
        sizeBytes: buffer.length,
        error: "Macro-enabled workbooks (.xlsm / VBA macros) are blocked for security. Save as .xlsx and retry.",
        warnings,
      };
    }
    if (zipText.includes("EncryptedPackage")) {
      return {
        ok: false,
        kind: "UNKNOWN",
        mimeType: "application/octet-stream",
        sanitizedName,
        sha256,
        sizeBytes: buffer.length,
        error: "Password-protected Excel workbooks cannot be scanned. Remove the password and retry.",
        warnings,
      };
    }
    kind = "XLSX";
    mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  // 7. Legacy OLE2 Binary (.xls)
  else if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    const oleHead = buffer.subarray(0, Math.min(buffer.length, 131072)).toString("latin1");
    if (oleHead.includes("EncryptedPackage") || oleHead.includes("E\0n\0c\0r\0y\0p\0t\0e\0d")) {
      return {
        ok: false,
        kind: "UNKNOWN",
        mimeType: "application/vnd.ms-excel",
        sanitizedName,
        sha256,
        sizeBytes: buffer.length,
        error: "Password-protected .xls workbooks cannot be scanned.",
        warnings,
      };
    }
    kind = "XLS";
    mimeType = "application/vnd.ms-excel";
  }
  // 8. Plain-text structured files (CSV, TSV, JSON)
  else if (isLikelyTextBuffer(buffer)) {
    const trimmed = buffer.subarray(0, Math.min(buffer.length, 2048)).toString("utf8").trimStart();
    if (ext === "json" || trimmed.startsWith("{") || trimmed.startsWith("[")) {
      kind = "JSON";
      mimeType = "application/json";
    } else if (ext === "tsv" || (trimmed.split("\n")[0] || "").includes("\t")) {
      kind = "TSV";
      mimeType = "text/tab-separated-values";
    } else {
      kind = "CSV";
      mimeType = "text/csv";
    }
  }

  if (kind === "UNKNOWN") {
    return {
      ok: false,
      kind,
      mimeType,
      sanitizedName,
      sha256,
      sizeBytes: buffer.length,
      error: "Unrecognized or corrupted file format.",
      warnings,
    };
  }

  // Warn if extension does not match detected magic bytes (spoofing check)
  if (ext && ext !== kind.toLowerCase() && !(ext === "jpg" && kind === "JPEG")) {
    warnings.push(`File extension (.${ext}) differs from detected content (${kind}).`);
  }

  if (options?.allowedKinds && !options.allowedKinds.includes(kind)) {
    return {
      ok: false,
      kind,
      mimeType,
      sanitizedName,
      sha256,
      sizeBytes: buffer.length,
      error: `Unsupported file type (${kind}). Allowed: ${options.allowedKinds.join(", ")}.`,
      warnings,
    };
  }

  return {
    ok: true,
    kind,
    mimeType,
    sanitizedName,
    sha256,
    sizeBytes: buffer.length,
    warnings,
  };
}
