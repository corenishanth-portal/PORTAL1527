# Manual Real-Device Verification Checklist (Phone & Installed PWA)

1. **Teacher Report Cards Studio (`/dashboard/teacher/report-cards` -> Scan):**
   - Open on Android Chrome & installed PWA.
   - Select a class and upload a **photo of a printed mark sheet** (camera capture & gallery pick).
   - Confirm it extracts via `/api/report-cards/extract` (server Gemini / PDF) **without** showing `OCR engine initialization error: Worker blocked`.
   - Test with Wi-Fi temporarily off (offline) to verify browser Tesseract fallback loads `/tesseract/worker.min.js` cleanly under CSP.
   - Edit a flagged mark, click **Verify**, and confirm **Dispatch** only sends after explicit confirmation.
2. **Admin Bulk Role Import (`/dashboard/admin/create-roles/teacher`):**
   - Upload a `.xlsx` and `.csv` Teacher template.
   - Edit a cell in preview and click **Revalidate All** — confirm JSON response updates cleanly without `"An unexpected response was received from the server"`.
   - Click **Download Error Report** and verify Excel opens safely.
3. **Admin Timetable Scan (`/dashboard/admin/timetable`):**
   - Upload a `.xlsx`, `.pdf`, or photo timetable and verify period/class/day extraction in preview before saving.
