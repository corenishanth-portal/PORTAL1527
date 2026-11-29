# Cloudflare R2 / S3 Bucket Setup Guide

The portal uses a **private** S3-compatible bucket (Cloudflare R2 `srt-portal-r2`), storing `storageKey` in the `Attachment` table and issuing short-lived presigned URLs via `/api/uploads/presign` (PUT) and `/api/uploads/file/[id]` (GET).

## 1. Required Environment Variables
- `S3_UPLOADS_BUCKET="srt-portal-r2"`
- `S3_UPLOADS_REGION="auto"`
- `S3_UPLOADS_KEY_ID="<R2 Access Key ID>"`
- `S3_UPLOADS_SECRET_KEY="<R2 Secret Access Key>"`
- `S3_ENDPOINT="https://<ACCOUNT_ID>.r2.cloudflarestorage.com"`

## 2. Bucket CORS Policy (Cloudflare R2 → Bucket → Settings → CORS Policy)
```json
[
  {
    "AllowedOrigins": [
      "https://main.d1yybx71gdiffy.amplifyapp.com",
      "http://localhost:3000"
    ],
    "AllowedMethods": ["GET", "PUT", "POST", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

## 3. R2 API Token Permissions
Create an **Account API Token** scoped to `srt-portal-r2` with **Object Read & Write** permissions. Keep **Public Development URL** disabled.

## 4. Orphan & Deleted-Message Cleanup
When a message is deleted (`DELETE /api/messages/[id]?mode=for_everyone`), linked `Attachment` objects are removed from R2 via `deleteS3Object`. Any failed deletes are marked `CLEANUP_FAILED` and can be retried via `POST /api/uploads/cleanup` (authenticated by `Authorization: Bearer <CRON_SECRET>` or an `ADMIN` session).
