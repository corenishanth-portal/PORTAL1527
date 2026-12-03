# PORTAL1527 Chat Architecture & Root Cause Map

Generated: 2026-12-03

## 1. Deployed App Entry vs Duplicate Paths
- **Deployed App Router:** Root `app/` directory is the Next.js App Router entry point.
- **API Routes (`app/api/` vs `frontend/app/api/`):**
  - `app/api/messages/route.ts` -> canonical `POST /api/messages` (and `GET`).
  - `app/api/messages/[id]/route.ts` -> re-exports `frontend/app/api/messages/[id]/route.ts`, which re-exports `backend/api/messages/[id]/routeHandler.ts` (`PATCH`, `DELETE`).
  - `app/api/messages/upload/route.ts` -> canonical `POST /api/messages/upload`; `frontend/app/api/messages/upload/route.ts` re-exports `@/app/api/messages/upload/route`.
  - `app/api/messages/thread/route.ts` -> `GET /api/messages/thread` (incremental `since` polling).
  - `app/api/messages/clear/route.ts` -> `POST /api/messages/clear`.
  - `app/api/messages/broadcast/route.ts` -> `POST /api/messages/broadcast`.
  - `app/api/uploads/presign/route.ts` -> `POST /api/uploads/presign`.
  - `app/api/uploads/complete/route.ts` -> `POST /api/uploads/complete`.
  - `app/api/uploads/stream/route.ts` -> fallback server-streamed upload.
  - `app/api/uploads/file/[id]/route.ts` -> `GET /api/uploads/file/[id]`.
  - `app/api/files/signed-url/route.ts` -> `POST /api/files/signed-url` (60s presigned GET/PUT).

## 2. Prisma Models (`prisma/schema.prisma`)
- **`Message` (lines 1112–1144):**
  - `id`, `content`, `senderId`, `receiverId`, `isRead`, `isDeleted`, `deletedForSender`, `deletedForReceiver`, `clientMessageId`, `status` (`sent`/`delivered`/`read`/`failed`), `deliveredAt`, `readAt`, `messageType` (`TEXT`/`AUDIO`/`FILE`/`IMAGE`), `fileUrl`, `fileName`, `fileSize`, `fileType`, `duration`, `editedAt`, `createdAt`, `attachments Attachment[]`.
  - Indexes: `@@index([receiverId, isRead])` (note: missing composite index on `(senderId, receiverId, createdAt)`).
- **`Attachment` (lines 1146–1165):**
  - `id`, `fileName`, `fileSize`, `fileType`, `storageKey` (`@unique`), `url`, `status` (`PENDING`, `READY`, `FAILED`, `ORPHANED`, `PENDING_DELETE`, `CLEANUP_FAILED`), `uploaderId`, `messageId`, `createdAt`, `updatedAt`, `expiresAt`.
- **`ConversationMeta` (line 1167+):**
  - Per-user `clearedAt` boundary (`userId_otherUserId`).

## 3. R2 / S3 Helpers
- **`backend/lib/storage/s3Storage.ts`:**
  - Uses `S3_UPLOADS_BUCKET` / `AWS_S3_BUCKET`, `S3_ENDPOINT` (`0e68a50b035c65683f2990222cd3ec57.r2.cloudflarestorage.com`), `forcePathStyle: true`.
  - `uploadBufferToS3()` (lines 154–156) & `getPresignedUploadUrl()` (lines 204–206) construct raw unsigned URLs: `${endpoint}/${bucket}/${key}`.
  - `getS3ObjectMetadata()`, `getS3ObjectHeadBytes()`, `deleteS3Object()`.
- **`lib/s3Secure.ts`:**
  - `getSecureS3Config()`, `getSecureS3Client()`, `sanitizeS3Key()`, `getSecurePresignedUrl()` (caps `expiresIn` at 60s, uses `APP_AWS_*` -> `AWS_*` -> `S3_UPLOADS_*`).

## 4. Chat UI Components (`frontend/components/chat/`)
- `ChatThreadClient.tsx`: Message list, 1:1 thread polling (`/api/messages/thread`), send/retry/delete handlers, scroll-to-bottom.
- `ChatComposer.tsx`: File picker, drag/drop, paste, client-side canvas image compression (`max 1600px`, `quality 0.8`), `uploadFileWithProgress()` (`/api/uploads/presign` -> direct PUT -> `/api/uploads/complete`).
- `ChatMessageItem.tsx`: Renders image `<img src={message.fileUrl}>` (line 141), `VoiceNotePlayer`, file card `<a href={message.fileUrl}>` (line 202), and lightbox `<img src={message.fileUrl}>` (line 547).
- `VoiceNotePlayer.tsx`, `BroadcastModal.tsx`.

## 5. Root Cause Evidence: Why R2 Returns `InvalidArgument: Authorization` & Broken Image
1. **Live DB State (read-only audit):**
   - `Message` rows with `fileUrl != null`: `1` (`msgR2Url: 1`, `msgProxyUrl: 0`)
   - `Attachment` rows: `1` (`attR2Url: 1`)
   - Bucket: `srt-portal-r2` at `0e68a50b035c65683f2990222cd3ec57.r2.cloudflarestorage.com` (private bucket).
2. **Exact Code Path Producing the Broken Raw URL:**
   - `backend/lib/storage/s3Storage.ts` (`getPresignedUploadUrl` line 204 & `uploadBufferToS3` line 154) builds `publicUrl` / `s3Url` = `https://0e68a50b035c65683f2990222cd3ec57.r2.cloudflarestorage.com/srt-portal-r2/<key>` (unsigned!).
   - `app/api/uploads/presign/route.ts` (line 135) stores that raw unsigned URL in `Attachment.url`.
   - `app/api/uploads/complete/route.ts` (line 76) returns `updated.url` because it starts with `"http"`.
   - `app/api/messages/route.ts` (line 93) copies `firstAtt.url` (raw unsigned R2 URL) into `Message.fileUrl`.
   - Even `app/api/uploads/file/[id]/route.ts` (line 61) does `NextResponse.redirect(attachment.url)` to that same raw unsigned R2 URL instead of signing a `GetObjectCommand`!
   - `ChatMessageItem.tsx` sets `<img src={message.fileUrl}>` and `<a href={message.fileUrl}>` directly to that private R2 URL, which Cloudflare R2 rejects with `<Error><Code>InvalidArgument</Code><Message>Authorization</Message></Error>`.
3. **Additional Bugs Identified During Audit:**
   - `app/api/uploads/complete/route.ts` (line 67) marks `status: "READY"` without calling `getS3ObjectMetadata()` / `getS3ObjectHeadBytes()` (no size/existence/magic-bytes verification on direct S3 uploads!).
   - `backend/api/messages/[id]/routeHandler.ts` (line 146) deletes `Attachment` rows linked via `messageId` (only 1 attachment? Wait: `Message` POST only links `allAttachmentIds[0]` or doesn't link `messageId` when `fileUrl` was passed without `attachmentId`! Let's verify `Message.attachments` linking in `app/api/messages/route.ts`!).
   - `ChatMessageItem.tsx` lightbox has no loading skeleton, no error/retry state, no zoom, no `Esc` or mobile back-button close, and uses `toLocaleTimeString()` without `Asia/Kolkata` timezone.
