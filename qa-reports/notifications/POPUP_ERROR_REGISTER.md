# New Notifications Pop-up Error Register (`POPUP_ERROR_REGISTER.md`)

| ID | Severity | Symptom | Root Cause | File / Line | Fix | Test | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POPUP-001` | HIGH | On `375px` mobile, `NotificationPermissionGate` (`<aside aria-label="Notification prompt">`) intercepted pointer clicks on `NewNotificationsPopup` ("Load more" button) | `.backdrop` had `z-index: 9998`, lower than or equal to the permission prompt banner | `frontend/components/notifications/NewNotificationsPopup.module.css:4` | Raised `.backdrop` `z-index` to `99999` | `tests/e2e/notifications-popup.spec.ts` | Fixed + Verified |
