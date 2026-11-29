# Native Secure Screen Setup (Capacitor Android & iOS)

Web browsers cannot block OS-level screenshots (`PrintScreen`, Windows Snipping Tool, iOS/Android hardware button captures). `<ProtectedContent>` provides web-level deterrence (watermark, blur on `blur`/`visibilitychange`/`pagehide`, key/print/copy blocking) and automatically calls the native secure-screen bridge when running inside Capacitor.

## Option A: Existing Android Native Bridge (`AndroidSecureScreen`)
Your Android shell (`android/app/`) already exposes `window.AndroidSecureScreen.setSecureMode(boolean)` which toggles `WindowManager.LayoutParams.FLAG_SECURE` on the Activity window when parents enter `/dashboard/parent` or `/parent`.

## Option B: Official Capacitor Privacy Screen Plugin (Android + iOS)
If you want a maintained cross-platform Capacitor plugin:

1. Install the plugin:
   ```bash
   npm install @capacitor-community/privacy-screen
   npx cap sync
   ```
2. `<ProtectedContent>` already checks `window.Capacitor?.Plugins?.PrivacyScreen` and calls `.enable()` on mount and `.disable()` on unmount automatically.
3. Rebuild the native apps:
   ```bash
   npm run cap:sync
   npm run cap:open
   ```
   - **Android:** `FLAG_SECURE` blocks screenshots and screen recordings at the OS level and blanks the app switcher preview.
   - **iOS:** Blurs/covers the app snapshot in the iOS app switcher and detects screen recording.
