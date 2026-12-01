# New Notifications Pop-up — Manual Device Checklist (Android & iOS)

Desktop Playwright verifies web, mobile viewports (`375/768/1440px`), `visibilitychange`, `focus`, `online`, `BroadcastChannel`, and API retry logic. Run these checks on physical phones to verify native OS and Capacitor lifecycle behavior:

## 1. Android (Installed PWA & Capacitor Android)
- [ ] **Cold start with missed alerts:** Put phone in Airplane Mode, create 3 test notifications for your test account from another device, turn off Airplane Mode, and open the app -> single "New Notifications" pop-up shows all 3 with `Asia/Kolkata` timestamps.
- [ ] **Close & reopen:** Tap "Got it" -> force-close the app -> reopen -> pop-up does NOT appear again.
- [ ] **Background to foreground (`appStateChange`):** Home-button out of app -> create 1 new notification -> tap app icon to resume -> pop-up shows ONLY that 1 new notification.
- [ ] **Push tap while app is closed:** Lock screen / kill app -> send test push -> tap lock-screen notification -> app opens, target deep link loads, and notification is marked read without duplicate pop-ups.
- [ ] **Second device sync:** Open app on Device A (see pop-up & dismiss) -> open app on Device B with the same account -> pop-up does NOT re-show those items.

## 2. iOS (Safari Home Screen PWA & Capacitor iOS)
- [ ] **Cold start & resume:** Repeat cold start, background-to-foreground resume, and Airplane Mode -> online checks on iPhone Safari Standalone PWA and Capacitor iOS app.
- [ ] **Safe area & small screen (`375px`):** Confirm pop-up header/close button and "Got it" footer stay cleanly inside safe-area insets without horizontal overflow.
- [ ] **User switch on shared phone:** Log out User A -> log in User B on the same phone -> User B sees only User B's unseen notifications (never User A's).
