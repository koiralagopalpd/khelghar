# G CHAUTARI: shared Web + Android architecture

## Goal
Keep one React/Vite application and one Cloudflare backend. The website and Android APK use the same screens, routes, account system, chats, games, D1 data, Workers, Durable Objects, R2 and existing WebRTC signaling. Android-specific capabilities are added through small native Capacitor plugins; do not fork or duplicate the app UI.

## Current baseline
- The production website remains a Vite/React PWA.
- Capacitor is configured with app ID `com.gchautari.app` and web output `dist`.
- The Android APK workflow builds the exact same Vite output into a Capacitor Android shell.
- This first packaging step does not yet claim native WhatsApp-style background calling.

## Native work still required
1. Add Android Firebase Cloud Messaging client configuration for push delivery only. Chat, user data and call signaling remain on Cloudflare.
2. Implement a native incoming-call notification using Android CallStyle, full-screen intent where permitted, notification actions, and notification-channel setup.
3. Add a native foreground call service and audio focus/routing controls (earpiece, speaker, Bluetooth, wired headset).
4. Bridge incoming call actions to the shared React call state and existing Cloudflare call-inbox APIs.
5. Verify whether the existing WebRTC media session survives WebView backgrounding on supported Android versions. If not, move media transport to a native WebRTC implementation behind a bridge while keeping the same React UI and Cloudflare signaling.
6. Add Android Telecom/ConnectionService integration where appropriate and compliant with Android permissions/policies.
7. Test on real devices: foreground, background, screen locked, app swiped away, battery saver, Wi-Fi/mobile-data switch, Bluetooth, denied permissions and network loss.

## Important boundaries
- Do not replace or recreate the current Cloudflare TURN, Worker signaling, Durable Objects or D1.
- Do not move private chat/media data to Firebase. FCM is only a push transport.
- Do not change the web UI/business logic just to package Android.
- Keep web and Android builds from the same commit and shared `src/` tree.
- The APK produced by the current workflow is a packaging baseline, not a finished native-call release.
