# G CHAUTARI: Shared Web + Android Architecture

## Goal
Keep one React/Vite application and one Cloudflare backend. Both the web PWA and the Android APK (`com.gchautari.app`) share the same screens, accounts, private chats, D1/R2 data, Durable Objects, TURN/WebRTC signaling, and G Live voice.

## Native Android Capabilities Included
- **Capacitor Bridge (`GChautariAndroid`)** in `MainActivity.java`:
  - `setCallAudioMode(active, speakerOn)` for earpiece / speakerphone routing (`AudioManager.MODE_IN_COMMUNICATION`).
  - `keepScreenOn(keepOn)` during active audio/video calls.
  - `showIncomingCall(callId, callerName, mode)` and `clearIncomingCall(callId)` for Android `calls_channel` high-priority full-screen call notifications and lock-screen wake.
  - Deep link & notification tap routing (`gchautari://auth`, `gchautari://chat`, `gchautari://call`) dispatching `khelghar:open-chat` to the shared React drawer.
- **Notification Channels**:
  - `calls_channel`: `IMPORTANCE_HIGH` with ringtone sound, vibration, and public lock-screen visibility.
  - `messages_channel`: `IMPORTANCE_DEFAULT` for private chat messages and friend requests.
- **Capacitor Push Notifications (`@capacitor/push-notifications`)**:
  - Registers FCM device tokens on Android and saves them to Cloudflare D1 (`/api/push/fcm/subscribe`).
  - Backend dispatches FCM HTTP v1 pushes when `FCM_SERVICE_ACCOUNT_JSON` is configured.
- **Conditional Firebase Gradle Configuration**:
  - `scripts/configure-android.mjs` applies `com.google.gms.google-services` only when `android/app/google-services.json` exists, so unsigned/local CI debug builds succeed even before Firebase secrets are added.

## GitHub Actions Android Secrets
Set these in **GitHub Repository -> Settings -> Secrets and variables -> Actions**:
- `ANDROID_GOOGLE_SERVICES_JSON_B64`: Base64-encoded `google-services.json` downloaded from Firebase Console for package `com.gchautari.app`.
- `ANDROID_KEYSTORE_B64`: Base64-encoded release `.jks` keystore generated with `keytool`.
- `ANDROID_KEY_ALIAS`: Key alias inside the `.jks`.
- `ANDROID_KEYSTORE_PASS`: Keystore password.
- `ANDROID_KEY_PASS`: Key password.

When `ANDROID_KEYSTORE_B64` and its passwords/alias are set, `.github/workflows/android-apk.yml` builds and uploads both `g-chautari-android-debug` and signed `g-chautari-android-release`.

## Important Boundaries
- All accounts, chat storage, call signaling, blocks/reports, and friend relationships remain on Cloudflare D1/R2/Durable Objects. Firebase is used strictly as an Android push delivery transport.
- Keep web and Android builds synced from the same commit and shared `src/` tree.
