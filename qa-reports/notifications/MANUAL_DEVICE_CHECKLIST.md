# Manual Device Checklist (iOS & Android / Capacitor)

Desktop Playwright (Chromium/Firefox/WebKit emulation) cannot verify real OS-level push delivery, APNs/FCM device tokens, or Capacitor native bridge behavior. Run these checks on physical devices before production release:

## 1. Android (Chrome PWA & Capacitor Android)
- [ ] **Fresh install / First visit**: Open portal in Chrome Android, log in as a test account (`PARENT` or `TEACHER`), tap **Enable Notifications** -> OS permission dialog appears -> tap **Allow**.
- [ ] **Token persisted**: Confirm `PushSubscription` / `DeviceNotificationsRegistry` row exists for the user with `platform: "Android"`.
- [ ] **Tab open (foreground)**: Trigger **Test This Device** -> in-app toast + unread badge updates without refresh.
- [ ] **Backgrounded / Screen locked**: Lock screen or switch to another app, trigger **Test This Device** -> OS notification appears on lock screen with title, body, and school icon.
- [ ] **App closed (swiped away)**: Swipe Chrome/Capacitor app away from recents, send push -> notification wakes device (high-priority FCM).
- [ ] **Deep link tap**: Tap notification on lock screen -> opens the exact `url` (e.g. `/dashboard/parent/notifications`).
- [ ] **Logout cleanup**: Log out -> confirm `POST /api/push/unsubscribe` deactivates the device token so next user on same device does not receive old alerts.

## 2. iOS (Safari 16.4+ Home Screen PWA & Capacitor iOS)
- [ ] **iOS Install Prompt**: Open portal in Safari on iPhone -> confirm iOS "Add to Home Screen" instruction banner appears (since Safari tabs do not support Web Push until added to Home Screen).
- [ ] **Standalone PWA**: Open from Home Screen icon -> tap **Enable Notifications** -> iOS native permission prompt appears -> tap **Allow**.
- [ ] **APNs / FCM Delivery**: Trigger **Test This Device** with screen locked -> notification appears on iOS lock screen and updates app icon badge count.
- [ ] **Previously Denied**: Deny notifications in iOS Settings -> reopen app -> confirm UI shows clear settings recovery message instead of silent failure.
- [ ] **Capacitor iOS Native (`@capacitor/push-notifications`)**: Verify APNs registration token maps to FCM/push registry and delivers while app is killed.
