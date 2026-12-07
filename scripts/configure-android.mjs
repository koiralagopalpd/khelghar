import fs from 'node:fs';
import path from 'node:path';

const androidRoot = process.env.ANDROID_PROJECT_DIR || 'android';
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  throw new Error('AndroidManifest.xml not found. Run `npx cap add android` first.');
}

let xml = fs.readFileSync(manifestPath, 'utf8');

const requiredPermissions = [
  '<uses-permission android:name="android.permission.INTERNET" />',
  '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-permission android:name="android.permission.WAKE_LOCK" />',
  '<uses-permission android:name="android.permission.VIBRATE" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />',
  '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />',
  '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
];

const optionalFeatures = [
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
];

for (const tag of [...requiredPermissions, ...optionalFeatures]) {
  const nameMatch = tag.match(/android:name="([^"]+)"/);
  if (!nameMatch) continue;
  if (!xml.includes(`android:name="${nameMatch[1]}"`)) {
    xml = xml.replace('</manifest>', `    ${tag}\n</manifest>`);
  }
}

// Configure <activity> with adjustResize, lockscreen wake attrs, and gchautari:// deep links
const activityMatch = xml.match(/<activity\b[\s\S]*?<\/activity>/);
if (!activityMatch) {
  throw new Error('Main Android activity not found in manifest');
}

let activityBlock = activityMatch[0];
if (!activityBlock.includes('android:windowSoftInputMode=')) {
  activityBlock = activityBlock.replace('<activity', '<activity\n            android:windowSoftInputMode="adjustResize"');
} else {
  activityBlock = activityBlock.replace(/android:windowSoftInputMode="[^"]*"/, 'android:windowSoftInputMode="adjustResize"');
}

if (!activityBlock.includes('android:showWhenLocked=')) {
  activityBlock = activityBlock.replace('<activity', '<activity\n            android:showWhenLocked="true"');
}
if (!activityBlock.includes('android:turnScreenOn=')) {
  activityBlock = activityBlock.replace('<activity', '<activity\n            android:turnScreenOn="true"');
}

const deepLinkHosts = [
  { host: 'auth', label: 'G CHAUTARI authentication' },
  { host: 'call', label: 'G CHAUTARI incoming call' },
  { host: 'chat', label: 'G CHAUTARI chat link' },
];

for (const item of deepLinkHosts) {
  const hasHost =
    activityBlock.includes(`android:scheme="gchautari"`) &&
    activityBlock.includes(`android:host="${item.host}"`);
  if (!hasHost) {
    const intentFilter = [
      `<intent-filter android:label="${item.label}">`,
      '    <action android:name="android.intent.action.VIEW" />',
      '    <category android:name="android.intent.category.DEFAULT" />',
      '    <category android:name="android.intent.category.BROWSABLE" />',
      `    <data android:scheme="gchautari" android:host="${item.host}" />`,
      '</intent-filter>',
    ].join('\n            ');
    activityBlock = activityBlock.replace('</activity>', `            ${intentFilter}\n        </activity>`);
  }
}

xml = xml.replace(activityMatch[0], activityBlock);

if (!xml.includes('com.google.firebase.messaging.default_notification_icon')) {
  xml = xml.replace(
    '</application>',
    '        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_chautari" />\n    </application>'
  );
}
if (!xml.includes('com.google.firebase.messaging.default_notification_channel_id')) {
  xml = xml.replace(
    '</application>',
    '        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="messages_channel" />\n    </application>'
  );
}

fs.writeFileSync(manifestPath, xml);

const verifiedXml = fs.readFileSync(manifestPath, 'utf8');
for (const token of [
  'RECORD_AUDIO',
  'CAMERA',
  'MODIFY_AUDIO_SETTINGS',
  'POST_NOTIFICATIONS',
  'USE_FULL_SCREEN_INTENT',
  'android:host="auth"',
  'android:host="call"',
  'android:host="chat"',
  'default_notification_channel_id',
]) {
  if (!verifiedXml.includes(token)) {
    throw new Error(`AndroidManifest.xml verification failed for ${token}`);
  }
}

// Configure Gradle for optional Firebase Messaging (safe when google-services.json is absent)
const rootGradlePath = path.join(androidRoot, 'build.gradle');
if (fs.existsSync(rootGradlePath)) {
  let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
  if (!rootGradle.includes('com.google.gms:google-services') && rootGradle.includes('dependencies {')) {
    rootGradle = rootGradle.replace(
      'dependencies {',
      "dependencies {\n        classpath 'com.google.gms:google-services:4.4.2'"
    );
    fs.writeFileSync(rootGradlePath, rootGradle);
  }
}

const appGradlePath = path.join(androidRoot, 'app/build.gradle');
if (fs.existsSync(appGradlePath)) {
  let appGradle = fs.readFileSync(appGradlePath, 'utf8');
  if (!appGradle.includes('com.google.gms.google-services')) {
    appGradle = `${appGradle.trimEnd()}\n\ntry {\n    def servicesJSON = file('google-services.json')\n    if (servicesJSON.exists() && servicesJSON.text) {\n        apply plugin: 'com.google.gms.google-services'\n    }\n} catch (Exception ignored) {\n}\n`;
    fs.writeFileSync(appGradlePath, appGradle);
  }
}

// Find MainActivity.java and inject WebView media playback, channels, deep-link routing, and crash-safe bridges
function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(path.join(androidRoot, 'app/src/main/java'));
if (!mainActivityPath) {
  throw new Error(`MainActivity.java not found under ${path.join(androidRoot, 'app/src/main/java')}`);
}

const existingMainActivity = fs.readFileSync(mainActivityPath, 'utf8');
const pkgMatch = existingMainActivity.match(/^\s*package\s+([^;]+);/m);
const pkgName = pkgMatch ? pkgMatch[1].trim() : 'com.gchautari.app';
const mainActivityDir = path.dirname(mainActivityPath);

const safePushPluginCode = `package ${pkgName};

import android.Manifest;
import android.content.Intent;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

@CapacitorPlugin(
    name = "PushNotifications",
    permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "receive")
)
public class SafePushNotificationsPlugin extends PushNotificationsPlugin {

    private boolean isFirebaseConfigured() {
        try {
            if (getContext() == null) return false;
            int resId = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
            if (resId == 0) return false;
            String val = getContext().getString(resId);
            return val != null && !val.trim().isEmpty();
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public void load() {
        try {
            super.load();
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void handleOnNewIntent(Intent data) {
        if (data == null) return;
        try {
            super.handleOnNewIntent(data);
        } catch (Throwable ignored) {
        }
    }

    @PluginMethod
    @Override
    public void checkPermissions(PluginCall call) {
        try {
            super.checkPermissions(call);
        } catch (Throwable t) {
            call.reject("Unable to check notification permissions", t instanceof Exception ? (Exception) t : null);
        }
    }

    @PluginMethod
    @Override
    public void requestPermissions(PluginCall call) {
        try {
            super.requestPermissions(call);
        } catch (Throwable t) {
            call.reject("Unable to request notification permissions", t instanceof Exception ? (Exception) t : null);
        }
    }

    @PluginMethod
    @Override
    public void register(PluginCall call) {
        if (!isFirebaseConfigured()) {
            sendError("Firebase google-services.json is not configured in this APK.");
            call.resolve();
            return;
        }
        try {
            super.register(call);
        } catch (Throwable t) {
            sendError(t.getMessage() != null ? t.getMessage() : "Push registration unavailable");
            call.resolve();
        }
    }

    @PluginMethod
    @Override
    public void unregister(PluginCall call) {
        if (!isFirebaseConfigured()) {
            call.resolve();
            return;
        }
        try {
            super.unregister(call);
        } catch (Throwable t) {
            call.resolve();
        }
    }

    @PluginMethod
    @Override
    public void getDeliveredNotifications(PluginCall call) {
        try {
            super.getDeliveredNotifications(call);
        } catch (Throwable t) {
            call.reject("Unable to read delivered notifications", t instanceof Exception ? (Exception) t : null);
        }
    }

    @PluginMethod
    @Override
    public void removeDeliveredNotifications(PluginCall call) {
        try {
            super.removeDeliveredNotifications(call);
        } catch (Throwable t) {
            call.resolve();
        }
    }

    @PluginMethod
    @Override
    public void removeAllDeliveredNotifications(PluginCall call) {
        try {
            super.removeAllDeliveredNotifications(call);
        } catch (Throwable t) {
            call.resolve();
        }
    }

    @PluginMethod
    @Override
    public void createChannel(PluginCall call) {
        try {
            super.createChannel(call);
        } catch (Throwable t) {
            call.resolve();
        }
    }

    @PluginMethod
    @Override
    public void deleteChannel(PluginCall call) {
        try {
            super.deleteChannel(call);
        } catch (Throwable t) {
            call.resolve();
        }
    }

    @PluginMethod
    @Override
    public void listChannels(PluginCall call) {
        try {
            super.listChannels(call);
        } catch (Throwable t) {
            call.reject("Unable to list channels", t instanceof Exception ? (Exception) t : null);
        }
    }
}
`;

fs.writeFileSync(path.join(mainActivityDir, 'SafePushNotificationsPlugin.java'), safePushPluginCode);

const patchedMainActivity = `package ${pkgName};

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_CODE = 4201;
    private static final String CALLS_CHANNEL_ID = "calls_channel";
    private static final String MESSAGES_CHANNEL_ID = "messages_channel";
    private static final int DEFAULT_CALL_NOTIFICATION_ID = 7001;
    private boolean webViewBridgeAttached = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        try {
            registerPlugin(SafePushNotificationsPlugin.class);
        } catch (Throwable ignored) {
        }

        super.onCreate(savedInstanceState);

        try {
            Window window = getWindow();
            if (window != null) {
                window.setStatusBarColor(Color.parseColor("#0E141B"));
                window.setNavigationBarColor(Color.parseColor("#0E141B"));
                WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, window.getDecorView());
                if (insetsController != null) {
                    insetsController.setAppearanceLightStatusBars(false);
                    insetsController.setAppearanceLightNavigationBars(false);
                }
            }
        } catch (Throwable ignored) {
        }

        try {
            createNotificationChannels();
        } catch (Throwable ignored) {
        }

        attachWebViewBridge();

        try {
            if (Build.VERSION.SDK_INT >= 33) {
                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    try {
                        if (isFinishing() || isDestroyed()) return;
                        if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_CODE);
                        }
                    } catch (Throwable ignored) {
                    }
                }, 1200L);
            }
        } catch (Throwable ignored) {
        }

        dispatchRouteIntent(getIntent());
    }

    @Override
    protected void load() {
        super.load();
        attachWebViewBridge();
    }

    private void attachWebViewBridge() {
        if (webViewBridgeAttached) return;
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                WebSettings settings = webView.getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
                webView.addJavascriptInterface(new GChautariAndroidBridge(), "GChautariAndroid");
                webViewBridgeAttached = true;
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        try {
            super.onNewIntent(intent);
            setIntent(intent);
            dispatchRouteIntent(intent);
        } catch (Throwable ignored) {
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        NotificationChannel callsChannel = new NotificationChannel(
            CALLS_CHANNEL_ID,
            "Incoming Voice & Video Calls",
            NotificationManager.IMPORTANCE_HIGH
        );
        callsChannel.setDescription("High-priority incoming audio and video calls from friends.");
        callsChannel.enableVibration(true);
        callsChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        try {
            Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (ringtoneUri != null) {
                AudioAttributes ringAttr = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                callsChannel.setSound(ringtoneUri, ringAttr);
            }
        } catch (Throwable ignored) {
        }
        manager.createNotificationChannel(callsChannel);

        NotificationChannel messagesChannel = new NotificationChannel(
            MESSAGES_CHANNEL_ID,
            "Chat Messages & Friend Requests",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        messagesChannel.setDescription("Private messages and social notifications.");
        messagesChannel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(messagesChannel);
    }

    private void dispatchRouteIntent(Intent intent) {
        if (intent == null) return;
        try {
            String chatId = intent.getStringExtra("chatId");
            String peerUid = intent.getStringExtra("peerUid");
            Uri data = intent.getData();
            if (data != null && "gchautari".equals(data.getScheme())) {
                String host = data.getHost();
                if ("chat".equals(host) || "call".equals(host)) {
                    String pathSeg = data.getLastPathSegment();
                    if ((peerUid == null || peerUid.isEmpty()) && pathSeg != null) {
                        peerUid = pathSeg;
                    }
                    String queryChat = data.getQueryParameter("chatId");
                    if ((chatId == null || chatId.isEmpty()) && queryChat != null) {
                        chatId = queryChat;
                    }
                }
            }
            if ((chatId == null || chatId.isEmpty()) && (peerUid == null || peerUid.isEmpty())) return;
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            JSONObject detail = new JSONObject();
            if (chatId != null && !chatId.isEmpty()) detail.put("chatId", chatId);
            if (peerUid != null && !peerUid.isEmpty()) detail.put("peerUid", peerUid);
            final String js = "window.dispatchEvent(new CustomEvent('khelghar:open-chat', { detail: " + detail.toString() + " }));";
            this.bridge.getWebView().postDelayed(() -> {
                try {
                    if (!isFinishing() && !isDestroyed() && this.bridge != null && this.bridge.getWebView() != null) {
                        this.bridge.getWebView().evaluateJavascript(js, null);
                    }
                } catch (Throwable ignored) {
                }
            }, 450);
        } catch (Throwable ignored) {
        }
    }

    private class GChautariAndroidBridge {
        @JavascriptInterface
        public boolean isFirebaseConfigured() {
            try {
                int resId = getResources().getIdentifier("google_app_id", "string", getPackageName());
                if (resId == 0) return false;
                String val = getString(resId);
                return val != null && !val.trim().isEmpty();
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.fromParts("package", getPackageName(), null));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setCallAudioMode(final boolean active, final boolean speakerOn) {
            runOnUiThread(() -> {
                try {
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) return;
                    if (active) {
                        am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                        am.setSpeakerphoneOn(speakerOn);
                    } else {
                        am.setSpeakerphoneOn(false);
                        am.setMode(AudioManager.MODE_NORMAL);
                    }
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean keepOn) {
            runOnUiThread(() -> {
                try {
                    Window window = getWindow();
                    if (window == null) return;
                    if (keepOn) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void showIncomingCall(final String callId, final String callerName, final String mode) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33 &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        return;
                    }
                    try {
                        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                        if (pm != null) {
                            @SuppressWarnings("deprecation")
                            PowerManager.WakeLock wl = pm.newWakeLock(
                                PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                                "gchautari:incoming_call"
                            );
                            wl.acquire(10000L);
                        }
                    } catch (Throwable ignored) {
                    }
                    Intent launchIntent = new Intent(MainActivity.this, MainActivity.class);
                    launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    if (callId != null && !callId.isEmpty()) {
                        launchIntent.putExtra("callId", callId);
                    }
                    int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
                    PendingIntent pendingIntent = PendingIntent.getActivity(
                        MainActivity.this,
                        DEFAULT_CALL_NOTIFICATION_ID,
                        launchIntent,
                        piFlags
                    );
                    int statIcon = getResources().getIdentifier("ic_stat_chautari", "drawable", getPackageName());
                    if (statIcon == 0) statIcon = getApplicationInfo().icon;
                    String safeName = (callerName != null && !callerName.trim().isEmpty()) ? callerName.trim() : "साथी";
                    String callKind = "video".equalsIgnoreCase(mode) ? "भिडियो कल आउँदैछ..." : "अडियो कल आउँदैछ...";
                    NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, CALLS_CHANNEL_ID)
                        .setSmallIcon(statIcon)
                        .setContentTitle(safeName)
                        .setContentText(callKind)
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_CALL)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setOngoing(true)
                        .setAutoCancel(true)
                        .setContentIntent(pendingIntent)
                        .setFullScreenIntent(pendingIntent, true);

                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager != null) {
                        int nid = (callId != null && !callId.isEmpty()) ? Math.abs(callId.hashCode()) : DEFAULT_CALL_NOTIFICATION_ID;
                        manager.notify(nid, builder.build());
                    }
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void clearIncomingCall(final String callId) {
            runOnUiThread(() -> {
                try {
                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager == null) return;
                    if (callId != null && !callId.isEmpty()) {
                        manager.cancel(Math.abs(callId.hashCode()));
                    }
                    manager.cancel(DEFAULT_CALL_NOTIFICATION_ID);
                } catch (Throwable ignored) {
                }
            });
        }
    }
}
`;

fs.writeFileSync(mainActivityPath, patchedMainActivity);

// Configure adaptive G CHAUTARI launcher icon vectors + monochrome notification icon
const resDir = path.join(androidRoot, 'app/src/main/res');
if (fs.existsSync(resDir)) {
  const drawableDir = path.join(resDir, 'drawable');
  const drawableV24Dir = path.join(resDir, 'drawable-v24');
  const mipmapV26Dir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.mkdirSync(drawableV24Dir, { recursive: true });
  fs.mkdirSync(mipmapV26Dir, { recursive: true });

  fs.writeFileSync(
    path.join(drawableDir, 'ic_stat_chautari.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
    <path
        android:fillColor="@android:color/white"
        android:pathData="M12,2C6.48,2 2,6.48 2,12s4.48,10 10,10 10,-4.48 10,-10S17.52,2 12,2zM12,17.5c-3.04,0 -5.5,-2.46 -5.5,-5.5S8.96,6.5 12,6.5c1.48,0 2.75,0.58 3.69,1.52l-1.5,1.44C13.6,8.88 12.86,8.5 12,8.5c-1.93,0 -3.5,1.57 -3.5,3.5s1.57,3.5 3.5,3.5c1.56,0 2.75,-0.92 3.12,-2.25H12v-1.95h5.34c0.07,0.34 0.11,0.7 0.11,1.1C17.45,15.54 15.17,17.5 12,17.5z" />
</vector>
`
  );

  fs.writeFileSync(
    path.join(drawableDir, 'ic_launcher_background.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path android:fillColor="#0E141B" android:pathData="M0,0h108v108h-108z" />
    <path android:fillColor="#10B981" android:fillAlpha="0.32" android:pathData="M0,0L108,0L108,58Q54,82 0,48Z" />
    <path android:fillColor="#0E7490" android:fillAlpha="0.28" android:pathData="M0,108L108,108L108,54Q54,76 0,92Z" />
</vector>
`
  );

  const foregroundVector = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#141E2B"
        android:strokeColor="#10B981"
        android:strokeWidth="2.5"
        android:pathData="M54,22C71.67,22 86,36.33 86,54C86,71.67 71.67,86 54,86C36.33,86 22,71.67 22,54C22,36.33 36.33,22 54,22Z" />
    <path
        android:fillColor="#F8FAFC"
        android:pathData="M66.2,52.2H54.5V58.8H60.8C59.8,63.2 56.1,66.1 51.3,66.1C45.3,66.1 40.9,61.4 40.9,54C40.9,46.6 45.4,41.9 51.5,41.9C55.4,41.9 58.3,43.5 60.2,46.1L65.4,41.6C62.1,37.3 57.3,35 51.4,35C41.1,35 33.4,42.8 33.4,54C33.4,65.2 41,73 51.2,73C61.5,73 68,65.9 68,55.2C68,54.1 67.6,52.2 66.2,52.2Z" />
</vector>
`;
  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_foreground.xml'), foregroundVector);
  fs.writeFileSync(path.join(drawableV24Dir, 'ic_launcher_foreground.xml'), foregroundVector);

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(mipmapV26Dir, 'ic_launcher.xml'), adaptiveXml);
  fs.writeFileSync(path.join(mipmapV26Dir, 'ic_launcher_round.xml'), adaptiveXml);
}

console.log('Android manifest permissions, adjustResize, notification channels, SafePushNotificationsPlugin, incoming call bridge, conditional Google Services, and launcher icon configured.');
