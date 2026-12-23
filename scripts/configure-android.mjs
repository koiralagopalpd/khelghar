import fs from 'node:fs';
import path from 'node:path';

const androidRoot = process.env.ANDROID_PROJECT_DIR || 'android';
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  throw new Error('AndroidManifest.xml not found. Run `npx cap add android` first.');
}

let xml = fs.readFileSync(manifestPath, 'utf8');

if (!xml.includes('xmlns:tools=')) {
  xml = xml.replace(
    '<manifest ',
    '<manifest xmlns:tools="http://schemas.android.com/tools" '
  );
}

const isPlayStoreBuild = process.env.PLAY_STORE_BUILD === '1' || process.env.PLAY_STORE_BUILD === 'true';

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
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CAMERA" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_PHONE_CALL" />',
  '<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />',
  ...(isPlayStoreBuild ? [] : ['<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />']),
  '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />',
  '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
  '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />',
  '<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />',
  '<uses-permission android:name="android.permission.MANAGE_OWN_CALLS" />',
];

const optionalFeatures = [
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
  '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
];

for (const tag of [...requiredPermissions, ...optionalFeatures]) {
  const nameMatch = tag.match(/android:name="([^"]+)"/);
  if (!nameMatch) continue;
  if (!xml.includes(`android:name="${nameMatch[1]}"`)) {
    xml = xml.replace('</manifest>', `    ${tag}\n</manifest>`);
  }
}

if (isPlayStoreBuild) {
  xml = xml.replace(/\s*<uses-permission\s+android:name="android\.permission\.REQUEST_INSTALL_PACKAGES"\s*\/>/g, '');
}

// Configure <activity> with adjustResize, lockscreen wake attrs, PiP, and gchautari:// deep links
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
if (!activityBlock.includes('android:supportsPictureInPicture=')) {
  activityBlock = activityBlock.replace('<activity', '<activity\n            android:supportsPictureInPicture="true"');
}
const requiredConfigChanges = 'orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout|locale|uiMode|density|fontScale|layoutDirection';
if (!activityBlock.includes('android:configChanges=')) {
  activityBlock = activityBlock.replace('<activity', `<activity\n            android:configChanges="${requiredConfigChanges}"`);
} else {
  activityBlock = activityBlock.replace(/android:configChanges="[^"]*"/, `android:configChanges="${requiredConfigChanges}"`);
}

const deepLinkHosts = [
  { host: 'auth', label: 'G CHAUTARI authentication' },
  { host: 'call', label: 'G CHAUTARI incoming call' },
  { host: 'chat', label: 'G CHAUTARI chat link' },
  { host: 'add', label: 'G CHAUTARI add friend' },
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

const appComponents = [
  {
    key: 'android:name=".IncomingCallActivity"',
    xml: `        <activity
            android:name=".IncomingCallActivity"
            android:exported="false"
            android:launchMode="singleTop"
            android:excludeFromRecents="true"
            android:taskAffinity=""
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize"
            android:showWhenLocked="true"
            android:turnScreenOn="true"
            android:theme="@style/AppTheme.NoActionBar" />`,
  },
  {
    key: 'android:name=".CallActionReceiver"',
    xml: `        <receiver
            android:name=".CallActionReceiver"
            android:exported="false" />`,
  },
  {
    key: 'android:name=".CallForegroundService"',
    xml: `        <service
            android:name=".CallForegroundService"
            android:exported="false"
            android:foregroundServiceType="phoneCall|microphone|camera" />`,
  },
  {
    key: 'android:name=".GChautariMessagingService"',
    xml: `        <service
            android:name=".GChautariMessagingService"
            android:exported="false">
            <intent-filter android:priority="100">
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>`,
  },
  {
    key: 'com.capacitorjs.plugins.pushnotifications.MessagingService',
    xml: `        <service
            android:name="com.capacitorjs.plugins.pushnotifications.MessagingService"
            tools:node="remove" />`,
  },
  {
    key: 'android:name=".ScreenCaptureService"',
    xml: `        <service
            android:name=".ScreenCaptureService"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />`,
  },
  {
    key: 'android:name=".RemoteHelpOverlayService"',
    xml: `        <service
            android:name=".RemoteHelpOverlayService"
            android:exported="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="remote_assistance_emergency_stop" />
        </service>`,
  },
  {
    key: 'android:name=".GChautariConnectionService"',
    xml: `        <service
            android:name=".GChautariConnectionService"
            android:permission="android.permission.BIND_TELECOM_CONNECTION_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.telecom.ConnectionService" />
            </intent-filter>
        </service>`,
  },
  {
    key: 'android:name=".NativeCallActivity"',
    xml: `        <activity
            android:name=".NativeCallActivity"
            android:exported="false"
            android:launchMode="singleTop"
            android:supportsPictureInPicture="true"
            android:showWhenLocked="true"
            android:turnScreenOn="true"
            android:resizeableActivity="true"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"
            android:theme="@style/AppTheme.NoActionBar" />`,
  },
  {
    key: 'android:name=".AppUpdateReceiver"',
    xml: `        <receiver
            android:name=".AppUpdateReceiver"
            android:exported="false" />`,
  },
];

for (const comp of appComponents) {
  if (!xml.includes(comp.key)) {
    xml = xml.replace('</application>', `${comp.xml}\n    </application>`);
  }
}

if (!xml.includes('android:name="com.gchautari.helper"')) {
  if (xml.includes('<queries>')) {
    xml = xml.replace('<queries>', '<queries>\n        <package android:name="com.gchautari.helper" />');
  } else {
    xml = xml.replace('</manifest>', '    <queries>\n        <package android:name="com.gchautari.helper" />\n    </queries>\n</manifest>');
  }
}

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
if (verifiedXml.includes('BIND_ACCESSIBILITY_SERVICE') || verifiedXml.includes('.RemoteControlAccessibilityService')) {
  throw new Error('Main app AndroidManifest.xml must NOT contain BIND_ACCESSIBILITY_SERVICE (keep Play Protect-safe)');
}
for (const token of [
  'RECORD_AUDIO',
  'CAMERA',
  'MODIFY_AUDIO_SETTINGS',
  'POST_NOTIFICATIONS',
  'USE_FULL_SCREEN_INTENT',
  'FOREGROUND_SERVICE',
  'FOREGROUND_SERVICE_MICROPHONE',
  'FOREGROUND_SERVICE_CAMERA',
  'FOREGROUND_SERVICE_PHONE_CALL',
  'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  ...(isPlayStoreBuild ? [] : ['REQUEST_INSTALL_PACKAGES']),
  'ACCESS_FINE_LOCATION',
  'FOREGROUND_SERVICE_MEDIA_PROJECTION',
  'SYSTEM_ALERT_WINDOW',
  'com.gchautari.helper',
  'android:host="auth"',
  'android:host="call"',
  'android:host="chat"',
  'android:host="add"',
  '.IncomingCallActivity',
  '.NativeCallActivity',
  '.CallForegroundService',
  '.ScreenCaptureService',
  '.RemoteHelpOverlayService',
  '.GChautariConnectionService',
  'MANAGE_OWN_CALLS',
  '.GChautariMessagingService',
  'default_notification_channel_id',
]) {
  if (!verifiedXml.includes(token)) {
    throw new Error(`AndroidManifest.xml verification failed for ${token}`);
  }
}

// Configure Gradle for Firebase Messaging + optional google-services plugin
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
  const rawCode = Number.parseInt(process.env.ANDROID_VERSION_CODE || '1', 10);
  const versionCode = Number.isInteger(rawCode) && rawCode > 0 ? rawCode : 1;
  const versionName = (process.env.ANDROID_VERSION_NAME || `1.0.${versionCode}`).replace(/[^0-9A-Za-z._-]/g, '');
  appGradle = appGradle.replace(/\bversionCode\s+\d+/, `versionCode ${versionCode}`);
  appGradle = appGradle.replace(/\bversionName\s+"[^"]*"/, `versionName "${versionName}"`);
  if (!appGradle.includes('com.google.firebase:firebase-messaging') && appGradle.includes('dependencies {')) {
    appGradle = appGradle.replace(
      'dependencies {',
      'dependencies {\n    implementation "com.google.firebase:firebase-messaging:24.1.0"'
    );
  }
  if (!appGradle.includes('io.getstream:stream-webrtc-android') && appGradle.includes('dependencies {')) {
    appGradle = appGradle.replace(
      'dependencies {',
      'dependencies {\n    implementation "io.getstream:stream-webrtc-android:1.3.10"'
    );
  }
  if (!appGradle.includes('abiFilters') && appGradle.includes('defaultConfig {')) {
    appGradle = appGradle.replace(
      'defaultConfig {',
      'defaultConfig {\n        ndk {\n            abiFilters "arm64-v8a", "armeabi-v7a"\n        }'
    );
  }
  if (!appGradle.includes('com.google.gms.google-services')) {
    appGradle = `${appGradle.trimEnd()}\n\ntry {\n    def servicesJSON = file('google-services.json')\n    if (servicesJSON.exists() && servicesJSON.text) {\n        apply plugin: 'com.google.gms.google-services'\n    }\n} catch (Exception ignored) {\n}\n`;
  }
  fs.writeFileSync(appGradlePath, appGradle);
  const proguardPath = path.join(androidRoot, 'app/proguard-rules.pro');
  if (fs.existsSync(proguardPath)) {
    let proguard = fs.readFileSync(proguardPath, 'utf8');
    if (!proguard.includes('org.webrtc.**')) {
      proguard = `${proguard.trimEnd()}\n\n# Keep native WebRTC JNI bindings intact for release builds\n-keep class org.webrtc.** { *; }\n-dontwarn org.webrtc.**\n`;
      fs.writeFileSync(proguardPath, proguard);
    }
  }
}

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
            call.reject("Unable to check notification permissions");
        }
    }

    @PluginMethod
    @Override
    public void requestPermissions(PluginCall call) {
        try {
            super.requestPermissions(call);
        } catch (Throwable t) {
            call.reject("Unable to request notification permissions");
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
            call.reject("Unable to read delivered notifications");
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
            call.reject("Unable to list channels");
        }
    }
}
`;

const incomingCallHelperCode = `package ${pkgName};

import android.Manifest;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.content.ContextCompat;

public final class IncomingCallHelper {
    public static final String CALLS_CHANNEL_ID = "calls_channel_v2";
    public static final String LEGACY_CALLS_CHANNEL_ID = "calls_channel";
    public static final String ACTIVE_CALL_CHANNEL_ID = "active_call_channel";
    public static final String MESSAGES_CHANNEL_ID = "messages_channel";
    public static final int DEFAULT_CALL_NOTIFICATION_ID = 7001;
    public static final String ACTION_DISMISS_INCOMING_CALL = "${pkgName}.ACTION_DISMISS_INCOMING_CALL";

    private static final String PREFS_NAME = "gchautari_call_prefs";
    private static final String KEY_ENDED_IDS = "ended_call_ids";
    private static final Object LOCK = new Object();
    private static Ringtone activeRingtone = null;
    private static Vibrator activeVibrator = null;
    private static String activeRingingCallId = null;
    private static volatile String activeIncomingCallId = null;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final java.util.Map<String, Runnable> TELECOM_FALLBACKS = new java.util.concurrent.ConcurrentHashMap<>();
    private static Runnable autoTimeoutRunnable = null;

    private IncomingCallHelper() {}

    public static void ensureNotificationChannels(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            try {
                manager.deleteNotificationChannel(LEGACY_CALLS_CHANNEL_ID);
            } catch (Throwable ignored) {
            }

            NotificationChannel callsChannel = new NotificationChannel(
                CALLS_CHANNEL_ID,
                "Incoming Voice & Video Calls",
                NotificationManager.IMPORTANCE_HIGH
            );
            callsChannel.setDescription("High-priority incoming audio and video calls from friends.");
            // Native startRinging() handles single ringtone + vibration without overlapping OS notification chimes.
            callsChannel.setSound(null, null);
            callsChannel.enableVibration(false);
            callsChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(callsChannel);

            NotificationChannel activeCallChannel = new NotificationChannel(
                ACTIVE_CALL_CHANNEL_ID,
                "Ongoing Calls",
                NotificationManager.IMPORTANCE_LOW
            );
            activeCallChannel.setDescription("Keeps voice and video calls connected while screen is off or minimized.");
            activeCallChannel.setSound(null, null);
            activeCallChannel.enableVibration(false);
            activeCallChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(activeCallChannel);

            NotificationChannel messagesChannel = new NotificationChannel(
                MESSAGES_CHANNEL_ID,
                "Chat Messages & Friend Requests",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            messagesChannel.setDescription("Private messages and social notifications.");
            messagesChannel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(messagesChannel);
        } catch (Throwable ignored) {
        }
    }

    public static boolean isCallEnded(Context context, String callId) {
        if (context == null || callId == null || callId.trim().isEmpty()) return false;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_ENDED_IDS, "");
            return raw != null && raw.contains("|" + callId.trim() + "|");
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void markCallEnded(Context context, String callId) {
        if (context == null || callId == null || callId.trim().isEmpty()) return;
        try {
            String clean = callId.trim();
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_ENDED_IDS, "");
            if (raw == null) raw = "";
            if (raw.contains("|" + clean + "|")) return;
            String updated = "|" + clean + (raw.isEmpty() ? "|" : raw);
            if (updated.length() > 1600) {
                updated = updated.substring(0, 1600);
            }
            prefs.edit().putString(KEY_ENDED_IDS, updated).apply();
        } catch (Throwable ignored) {
        }
    }

    public static int notificationIdFor(String callId) {
        if (callId == null || callId.trim().isEmpty()) return DEFAULT_CALL_NOTIFICATION_ID;
        int hash = Math.abs(callId.trim().hashCode());
        return hash == 0 ? DEFAULT_CALL_NOTIFICATION_ID : hash;
    }

    public static void cancelBannerNotificationOnly(Context context, String callId) {
        if (context == null) return;
        try {
            NotificationManager manager = (NotificationManager) context.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                if (callId != null && !callId.trim().isEmpty()) {
                    manager.cancel(notificationIdFor(callId));
                }
                manager.cancel(DEFAULT_CALL_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
    }

    public static void startRinging(Context context, final String callId) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        synchronized (LOCK) {
            if (callId != null && !callId.trim().isEmpty() && callId.trim().equals(activeRingingCallId) && activeRingtone != null) {
                return;
            }
            stopRingingLocked();
            activeRingingCallId = callId != null ? callId.trim() : "";
            boolean inCellularCall = false;
            try {
                AudioManager am = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    int mode = am.getMode();
                    inCellularCall = (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_RINGTONE);
                }
            } catch (Throwable ignored) {
            }
            if (!inCellularCall) {
                try {
                    Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                    if (ringUri == null) ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                    if (ringUri != null) {
                        Ringtone ringtone = RingtoneManager.getRingtone(appCtx, ringUri);
                        if (ringtone != null) {
                            if (Build.VERSION.SDK_INT >= 21) {
                                ringtone.setAudioAttributes(
                                    new AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                        .build()
                                );
                            }
                            if (Build.VERSION.SDK_INT >= 28) {
                                ringtone.setLooping(true);
                            }
                            ringtone.play();
                            activeRingtone = ringtone;
                        }
                    }
                } catch (Throwable ignored) {
                }
            }

            try {
                @SuppressWarnings("deprecation")
                Vibrator vibrator = (Vibrator) appCtx.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    long[] pattern = inCellularCall ? new long[]{0L, 250L, 600L} : new long[]{0L, 450L, 250L, 450L, 800L};
                    int repeat = inCellularCall ? -1 : 0;
                    if (Build.VERSION.SDK_INT >= 26) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, repeat));
                    } else {
                        @SuppressWarnings("deprecation")
                        Runnable legacyVib = () -> vibrator.vibrate(pattern, repeat);
                        legacyVib.run();
                    }
                    activeVibrator = vibrator;
                }
            } catch (Throwable ignored) {
            }

            if (autoTimeoutRunnable != null) {
                MAIN_HANDLER.removeCallbacks(autoTimeoutRunnable);
            }
            autoTimeoutRunnable = () -> dismissIncomingCall(appCtx, callId, false);
            MAIN_HANDLER.postDelayed(autoTimeoutRunnable, 45000L);
        }
    }

    private static void stopRingingLocked() {
        if (autoTimeoutRunnable != null) {
            MAIN_HANDLER.removeCallbacks(autoTimeoutRunnable);
            autoTimeoutRunnable = null;
        }
        if (activeRingtone != null) {
            try {
                if (activeRingtone.isPlaying()) activeRingtone.stop();
            } catch (Throwable ignored) {
            }
            activeRingtone = null;
        }
        if (activeVibrator != null) {
            try {
                activeVibrator.cancel();
            } catch (Throwable ignored) {
            }
            activeVibrator = null;
        }
        activeRingingCallId = null;
    }

    public static void stopRingingOnly() {
        synchronized (LOCK) {
            stopRingingLocked();
        }
    }

    public static void markTelecomUiPresented(String callId) {
        if (callId == null || callId.trim().isEmpty()) return;
        Runnable pending = TELECOM_FALLBACKS.remove(callId.trim());
        if (pending != null) {
            MAIN_HANDLER.removeCallbacks(pending);
        }
    }

    public static void showIncomingCall(
        Context context,
        String callId,
        String chatId,
        String callerUid,
        String callerName,
        String mode
    ) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        ensureNotificationChannels(appCtx);

        final String cleanCallId = callId != null ? callId.trim() : "";
        if (CallForegroundService.isRunning() || NativeCallActivity.isCallActive()) {
            MainActivity.notifyIncomingCallToForeground(cleanCallId, chatId, callerUid, callerName, mode);
            if (NativeCallActivity.isCallActive()) {
                NativeCallActivity.deliverCallWaiting(cleanCallId, chatId, callerUid, callerName, mode);
            }
            return;
        }
        synchronized (LOCK) {
            if (!cleanCallId.isEmpty() && isCallEnded(appCtx, cleanCallId)) {
                return;
            }
            if (CallForegroundService.isRunning()) {
                return;
            }
            if (!cleanCallId.isEmpty() && IncomingCallActivity.isVisibleFor(cleanCallId)) {
                return;
            }
            if (!cleanCallId.isEmpty() && cleanCallId.equals(activeIncomingCallId)) {
                return;
            }
            activeIncomingCallId = cleanCallId;
        }

        // Android Telecom is the single authoritative entry point on API 26+.
        // If Telecom is supported, it invokes GChautariCallConnection.onShowIncomingCallUi().
        if (TelecomCallManager.reportIncomingCall(appCtx, cleanCallId, chatId, callerUid, callerName, mode)) {
            if (!cleanCallId.isEmpty()) {
                Runnable previous = TELECOM_FALLBACKS.remove(cleanCallId);
                if (previous != null) MAIN_HANDLER.removeCallbacks(previous);
                Runnable fallback = () -> {
                    TELECOM_FALLBACKS.remove(cleanCallId);
                    if (!isCallEnded(appCtx, cleanCallId) && !CallForegroundService.isRunning() && !IncomingCallActivity.isVisibleFor(cleanCallId)) {
                        presentIncomingCallUi(appCtx, cleanCallId, chatId, callerUid, callerName, mode);
                    }
                };
                TELECOM_FALLBACKS.put(cleanCallId, fallback);
                MAIN_HANDLER.postDelayed(fallback, 950L);
            }
            return;
        }

        presentIncomingCallUi(appCtx, cleanCallId, chatId, callerUid, callerName, mode);
    }

    public static void presentIncomingCallUi(
        Context context,
        String callId,
        String chatId,
        String callerUid,
        String callerName,
        String mode
    ) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        markTelecomUiPresented(callId);
        ensureNotificationChannels(appCtx);

        String cleanCallId = callId != null ? callId.trim() : "";
        if (!cleanCallId.isEmpty() && isCallEnded(appCtx, cleanCallId)) {
            return;
        }
        if (CallForegroundService.isRunning()) {
            return;
        }
        if (!cleanCallId.isEmpty() && IncomingCallActivity.isVisibleFor(cleanCallId)) {
            cancelBannerNotificationOnly(appCtx, cleanCallId);
            return;
        }
        activeIncomingCallId = cleanCallId;

        try {
            PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "gchautari:incoming_call"
                );
                wl.acquire(12000L);
            }
        } catch (Throwable ignored) {
        }

        // 1) App already on screen: deliver straight to in-app UI + ring, zero duplicate notifications
        if (MainActivity.isForegroundVisible()) {
            cancelBannerNotificationOnly(appCtx, cleanCallId);
            startRinging(appCtx, cleanCallId);
            MainActivity.notifyIncomingCallToForeground(cleanCallId, chatId, callerUid, callerName, mode);
            return;
        }

        String safeName = (callerName != null && !callerName.trim().isEmpty()) ? callerName.trim() : "साथी";
        String safeMode = "video".equalsIgnoreCase(mode) ? "video" : "audio";
        String callKind = "video".equals(safeMode) ? "भिडियो कल आउँदैछ…" : "आवाज कल आउँदैछ…";
        int nid = notificationIdFor(cleanCallId);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent fullScreenIntent = new Intent(appCtx, IncomingCallActivity.class);
        fullScreenIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (!cleanCallId.isEmpty()) fullScreenIntent.putExtra("callId", cleanCallId);
        if (chatId != null) fullScreenIntent.putExtra("chatId", chatId);
        if (callerUid != null) fullScreenIntent.putExtra("peerUid", callerUid);
        fullScreenIntent.putExtra("callerName", safeName);
        fullScreenIntent.putExtra("mode", safeMode);

        boolean isLockedOrOff = false;
        try {
            KeyguardManager km = (KeyguardManager) appCtx.getSystemService(Context.KEYGUARD_SERVICE);
            PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
            boolean locked = km != null && km.isKeyguardLocked();
            boolean screenOff = pm != null && (Build.VERSION.SDK_INT >= 20 ? !pm.isInteractive() : !pm.isScreenOn());
            isLockedOrOff = locked || screenOff;
        } catch (Throwable ignored) {
        }
        boolean hasOverlay = Build.VERSION.SDK_INT >= 23 && android.provider.Settings.canDrawOverlays(appCtx);

        boolean canPostNotifications = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(appCtx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        boolean notificationPosted = false;
        boolean activityLaunched = false;

        // 2) Always post the CallStyle full-screen notification FIRST when permitted so Android 10-15
        //    BAL restrictions can NEVER leave the user with a looping ringtone and zero visible call UI.
        if (canPostNotifications) {
            PendingIntent fullScreenPi = PendingIntent.getActivity(appCtx, nid, fullScreenIntent, piFlags);

            Intent acceptIntent = new Intent(appCtx, MainActivity.class);
            acceptIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            acceptIntent.putExtra("pendingAction", "accept_call");
            if (!cleanCallId.isEmpty()) acceptIntent.putExtra("callId", cleanCallId);
            if (chatId != null) acceptIntent.putExtra("chatId", chatId);
            if (callerUid != null) acceptIntent.putExtra("peerUid", callerUid);
            acceptIntent.putExtra("callerName", safeName);
            acceptIntent.putExtra("mode", safeMode);
            PendingIntent acceptPi = PendingIntent.getActivity(appCtx, nid + 1, acceptIntent, piFlags);

            Intent declineIntent = new Intent(appCtx, CallActionReceiver.class);
            declineIntent.setAction(CallActionReceiver.ACTION_DECLINE_CALL);
            if (!cleanCallId.isEmpty()) declineIntent.putExtra("callId", cleanCallId);
            if (chatId != null) declineIntent.putExtra("chatId", chatId);
            if (callerUid != null) declineIntent.putExtra("peerUid", callerUid);
            PendingIntent declinePi = PendingIntent.getBroadcast(appCtx, nid + 2, declineIntent, piFlags);

            int statIcon = appCtx.getResources().getIdentifier("ic_stat_chautari", "drawable", appCtx.getPackageName());
            if (statIcon == 0) statIcon = appCtx.getApplicationInfo().icon;

            Person callerPerson = new Person.Builder()
                .setName(safeName)
                .setImportant(true)
                .build();

            NotificationCompat.Builder builder = new NotificationCompat.Builder(appCtx, CALLS_CHANNEL_ID)
                .setSmallIcon(statIcon)
                .setContentTitle(safeName)
                .setContentText(callKind)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setSilent(true)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setTimeoutAfter(45000L)
                .setContentIntent(fullScreenPi)
                .setFullScreenIntent(fullScreenPi, true)
                .setStyle(
                    NotificationCompat.CallStyle.forIncomingCall(callerPerson, declinePi, acceptPi)
                        .setIsVideo("video".equals(safeMode))
                );

            try {
                NotificationManager manager = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (manager != null) {
                    manager.notify(nid, builder.build());
                    notificationPosted = true;
                }
            } catch (Throwable ignored) {
            }
        }

        // 3) On lockscreen / screen off / overlay granted, also launch IncomingCallActivity directly.
        //    IncomingCallActivity.onResume() cancels the redundant banner notification once actually shown.
        if (Build.VERSION.SDK_INT < 29 || isLockedOrOff || hasOverlay) {
            try {
                appCtx.startActivity(fullScreenIntent);
                activityLaunched = true;
            } catch (Throwable ignored) {
            }
        }

        // 4) Never start a phantom looping ringtone if neither a notification nor full-screen UI could be shown.
        if (notificationPosted || activityLaunched) {
            startRinging(appCtx, cleanCallId);
        }
    }

    public static void dismissIncomingCall(Context context, String callId, boolean markEnded) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        markTelecomUiPresented(callId);
        String cleanId = callId != null ? callId.trim() : "";
        if (cleanId.isEmpty() || cleanId.equals(activeIncomingCallId)) {
            activeIncomingCallId = null;
        }
        if (markEnded) {
            markCallEnded(appCtx, cleanId);
            TelecomCallManager.endCall(cleanId);
            if (!cleanId.isEmpty() && MainActivity.isForegroundVisible()) {
                MainActivity.notifyCallActionToForeground("hangup_call", cleanId);
            }
        }
        synchronized (LOCK) {
            if (cleanId.isEmpty() || activeRingingCallId == null || cleanId.equals(activeRingingCallId)) {
                stopRingingLocked();
            }
        }
        cancelBannerNotificationOnly(appCtx, cleanId);
        try {
            Intent closeUi = new Intent(ACTION_DISMISS_INCOMING_CALL);
            closeUi.setPackage(appCtx.getPackageName());
            if (!cleanId.isEmpty()) closeUi.putExtra("callId", cleanId);
            appCtx.sendBroadcast(closeUi);
        } catch (Throwable ignored) {
        }
    }

    private static final int CHAT_SUMMARY_NOTIFICATION_ID = 9201;

    public static void showChatSummaryNotification(
        Context context,
        String chatId,
        String actorUid,
        String senderName,
        String preview,
        int unreadCount
    ) {
        if (context == null || chatId == null || chatId.trim().isEmpty()) return;
        Context appCtx = context.getApplicationContext();
        ensureNotificationChannels(appCtx);

        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(appCtx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        String cleanChatId = chatId.trim();
        String safeSender = (senderName != null && !senderName.trim().isEmpty()) ? senderName.trim() : "साथी";
        String safePreview = (preview != null && !preview.trim().isEmpty()) ? preview.trim() : "नयाँ सन्देश";
        String bodyText = (unreadCount > 1 && !safePreview.contains("नयाँ सन्देश"))
            ? ("(" + unreadCount + " नयाँ सन्देश) · " + safePreview)
            : safePreview;

        Intent openIntent = new Intent(appCtx, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra("pendingAction", "open_chat");
        openIntent.putExtra("chatId", cleanChatId);
        if (actorUid != null && !actorUid.trim().isEmpty()) {
            openIntent.putExtra("actorUid", actorUid.trim());
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        int reqCode = Math.abs(("open_chat_" + cleanChatId).hashCode());
        PendingIntent openPi = PendingIntent.getActivity(appCtx, reqCode, openIntent, piFlags);

        int statIcon = appCtx.getResources().getIdentifier("ic_stat_chautari", "drawable", appCtx.getPackageName());
        if (statIcon == 0) statIcon = appCtx.getApplicationInfo().icon;

        NotificationCompat.Builder publicVersion = new NotificationCompat.Builder(appCtx, MESSAGES_CHANNEL_ID)
            .setSmallIcon(statIcon)
            .setContentTitle("G CHAUTARI")
            .setContentText("तपाईंलाई नयाँ सूचना आएको छ।");

        NotificationCompat.Builder builder = new NotificationCompat.Builder(appCtx, MESSAGES_CHANNEL_ID)
            .setSmallIcon(statIcon)
            .setContentTitle(safeSender)
            .setContentText(bodyText)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(bodyText))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion.build())
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setNumber(Math.max(1, unreadCount))
            .setContentIntent(openPi);

        try {
            NotificationManager manager = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify("chat_" + cleanChatId, CHAT_SUMMARY_NOTIFICATION_ID, builder.build());
            }
        } catch (Throwable ignored) {
        }
    }

    public static void dismissChatNotification(Context context, String chatId) {
        if (context == null || chatId == null || chatId.trim().isEmpty()) return;
        Context appCtx = context.getApplicationContext();
        try {
            NotificationManager manager = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel("chat_" + chatId.trim(), CHAT_SUMMARY_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
    }
}
`;

const incomingCallActivityCode = `package ${pkgName};

import android.animation.Animator;
import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.ValueAnimator;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

public class IncomingCallActivity extends AppCompatActivity {
    private static final String AVATAR_ORIGIN = "https://khelghar-b8z.pages.dev";
    private static final Pattern SAFE_UID = Pattern.compile("^[A-Za-z0-9_-]{3,128}$");
    private static volatile boolean activityVisible = false;
    private static volatile String visibleCallId = "";

    public static boolean isVisibleFor(String cid) {
        return activityVisible && cid != null && !cid.isEmpty() && cid.equals(visibleCallId);
    }

    private String callId = "";
    private String chatId = "";
    private String peerUid = "";
    private String callerName = "साथी";
    private String mode = "audio";
    private boolean receiverRegistered = false;

    private TextView avatarInitialView;
    private ImageView avatarPhotoView;
    private TextView nameView;
    private TextView subtitleView;
    private ImageButton acceptBtn;
    private final List<Animator> activeAnimators = new ArrayList<>();
    private final ExecutorService avatarExecutor = Executors.newSingleThreadExecutor();

    private final BroadcastReceiver dismissReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String targetId = intent.getStringExtra("callId");
            if (targetId == null || targetId.isEmpty() || callId.isEmpty() || targetId.equals(callId)) {
                finishAndRemoveTaskSafely();
            }
        }
    };

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private void readExtras(Intent intent) {
        if (intent == null) return;
        String cid = intent.getStringExtra("callId");
        String chId = intent.getStringExtra("chatId");
        String pUid = intent.getStringExtra("peerUid");
        String cName = intent.getStringExtra("callerName");
        String cMode = intent.getStringExtra("mode");
        if (cid != null) callId = cid;
        if (chId != null) chatId = chId;
        if (pUid != null) peerUid = pUid.trim();
        if (cName != null && !cName.trim().isEmpty()) callerName = cName.trim();
        if ("video".equalsIgnoreCase(cMode)) mode = "video";
        else mode = "audio";
    }

    private void applyCallerUi() {
        if (avatarInitialView != null) {
            String initial = callerName.length() > 0 ? callerName.substring(0, 1).toUpperCase() : "G";
            avatarInitialView.setText(initial);
        }
        if (nameView != null) {
            nameView.setText(callerName);
        }
        if (subtitleView != null) {
            subtitleView.setText("video".equals(mode) ? "भिडियो कल आउँदैछ…" : "आवाज कल आउँदैछ…");
        }
        if (acceptBtn != null) {
            int iconRes = getResources().getIdentifier(
                "video".equals(mode) ? "ic_call_video" : "ic_call_accept",
                "drawable",
                getPackageName()
            );
            if (iconRes != 0) acceptBtn.setImageResource(iconRes);
        }
        loadCallerAvatarAsync();
    }

    private void loadCallerAvatarAsync() {
        if (avatarPhotoView == null || !SAFE_UID.matcher(peerUid).matches()) return;
        final String targetUid = peerUid;
        avatarPhotoView.setVisibility(View.GONE);
        avatarPhotoView.setAlpha(0f);

        avatarExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(AVATAR_ORIGIN + "/api/avatar/" + Uri.encode(targetUid));
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(5000);
                conn.setInstanceFollowRedirects(false);
                if (conn.getResponseCode() != 200) return;

                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int total = 0;
                try (InputStream in = conn.getInputStream()) {
                    int read;
                    while ((read = in.read(chunk)) != -1) {
                        total += read;
                        if (total > 2 * 1024 * 1024) return;
                        buffer.write(chunk, 0, read);
                    }
                }
                byte[] raw = buffer.toByteArray();
                if (raw.length == 0) return;

                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(raw, 0, raw.length, bounds);
                int sample = 1;
                while (bounds.outWidth / sample > 512 || bounds.outHeight / sample > 512) {
                    sample *= 2;
                }
                BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
                decodeOpts.inSampleSize = sample;
                final Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length, decodeOpts);
                if (bmp == null) return;

                runOnUiThread(() -> {
                    try {
                        if (isFinishing() || isDestroyed() || !targetUid.equals(peerUid) || avatarPhotoView == null) {
                            return;
                        }
                        avatarPhotoView.setImageBitmap(bmp);
                        avatarPhotoView.setVisibility(View.VISIBLE);
                        avatarPhotoView.animate().alpha(1f).setDuration(220L).start();
                    } catch (Throwable ignored) {
                    }
                });
            } catch (Throwable ignored) {
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
            }
        });
    }

    private void startPulseAnimation(View ring, long delayMs, float maxScale) {
        ObjectAnimator anim = ObjectAnimator.ofPropertyValuesHolder(
            ring,
            PropertyValuesHolder.ofFloat(View.SCALE_X, 0.72f, maxScale),
            PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.72f, maxScale),
            PropertyValuesHolder.ofFloat(View.ALPHA, 0.65f, 0f)
        );
        anim.setDuration(1900L);
        anim.setStartDelay(delayMs);
        anim.setRepeatCount(ValueAnimator.INFINITE);
        anim.setInterpolator(new AccelerateDecelerateInterpolator());
        anim.start();
        activeAnimators.add(anim);
    }

    private void startAcceptBreathAnimation(View target) {
        ObjectAnimator anim = ObjectAnimator.ofPropertyValuesHolder(
            target,
            PropertyValuesHolder.ofFloat(View.SCALE_X, 1f, 1.07f, 1f),
            PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f, 1.07f, 1f)
        );
        anim.setDuration(1200L);
        anim.setRepeatCount(ValueAnimator.INFINITE);
        anim.setInterpolator(new AccelerateDecelerateInterpolator());
        anim.start();
        activeAnimators.add(anim);
    }

    private void finishAndRemoveTaskSafely() {
        try {
            if (Build.VERSION.SDK_INT >= 21) finishAndRemoveTask();
            else finish();
        } catch (Throwable ignored) {
            try { finish(); } catch (Throwable ignored2) {}
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        readExtras(getIntent());
        activityVisible = true;
        visibleCallId = callId != null ? callId : "";
        IncomingCallHelper.cancelBannerNotificationOnly(getApplicationContext(), callId);

        try {
            if (Build.VERSION.SDK_INT >= 27) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            }
            Window window = getWindow();
            if (window != null) {
                window.setStatusBarColor(Color.parseColor("#0E141B"));
                window.setNavigationBarColor(Color.parseColor("#090E16"));
                WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, window.getDecorView());
                if (insetsController != null) {
                    insetsController.setAppearanceLightStatusBars(false);
                    insetsController.setAppearanceLightNavigationBars(false);
                }
                @SuppressWarnings("deprecation")
                int legacyFlags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                window.addFlags(legacyFlags);
            }
        } catch (Throwable ignored) {
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setClipChildren(false);
        root.setClipToPadding(false);
        GradientDrawable rootGradient = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{
                Color.parseColor("#0E141B"),
                Color.parseColor("#0B221E"),
                Color.parseColor("#090E16")
            }
        );
        root.setBackground(rootGradient);
        root.setPadding(dp(24), dp(54), dp(24), dp(46));

        TextView badge = new TextView(this);
        badge.setText("G CHAUTARI · सुरक्षित कल");
        badge.setTextColor(Color.parseColor("#6EE7B7"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        badge.setTypeface(null, Typeface.BOLD);
        badge.setPadding(dp(16), dp(7), dp(16), dp(7));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#112622"));
        badgeBg.setStroke(dp(1), Color.parseColor("#2A10B981"));
        badgeBg.setCornerRadius(dp(24));
        badge.setBackground(badgeBg);
        root.addView(badge);

        View topSpacer = new View(this);
        root.addView(topSpacer, new LinearLayout.LayoutParams(1, 0, 0.9f));

        // Avatar stage with two pulsing concentric glow rings
        FrameLayout avatarStage = new FrameLayout(this);
        avatarStage.setClipChildren(false);
        avatarStage.setClipToPadding(false);
        LinearLayout.LayoutParams stageParams = new LinearLayout.LayoutParams(dp(224), dp(224));
        stageParams.bottomMargin = dp(18);
        root.addView(avatarStage, stageParams);

        for (int i = 0; i < 2; i++) {
            View ring = new View(this);
            GradientDrawable ringBg = new GradientDrawable();
            ringBg.setShape(GradientDrawable.OVAL);
            ringBg.setColor(Color.parseColor("#1A10B981"));
            ringBg.setStroke(dp(2), Color.parseColor("#4D34D399"));
            ring.setBackground(ringBg);
            FrameLayout.LayoutParams rp = new FrameLayout.LayoutParams(dp(170), dp(170));
            rp.gravity = Gravity.CENTER;
            avatarStage.addView(ring, rp);
            startPulseAnimation(ring, i * 950L, 1.24f);
        }

        FrameLayout avatarContainer = new FrameLayout(this);
        GradientDrawable avatarBg = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{Color.parseColor("#059669"), Color.parseColor("#047857")}
        );
        avatarBg.setShape(GradientDrawable.OVAL);
        avatarBg.setStroke(dp(3), Color.parseColor("#34D399"));
        avatarContainer.setBackground(avatarBg);
        if (Build.VERSION.SDK_INT >= 21) {
            avatarContainer.setElevation(dp(12));
        }
        FrameLayout.LayoutParams avatarParams = new FrameLayout.LayoutParams(dp(124), dp(124));
        avatarParams.gravity = Gravity.CENTER;
        avatarStage.addView(avatarContainer, avatarParams);

        avatarInitialView = new TextView(this);
        avatarInitialView.setTextColor(Color.WHITE);
        avatarInitialView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 46);
        avatarInitialView.setTypeface(null, Typeface.BOLD);
        avatarInitialView.setGravity(Gravity.CENTER);
        avatarContainer.addView(avatarInitialView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        avatarPhotoView = new ImageView(this);
        avatarPhotoView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        avatarPhotoView.setVisibility(View.GONE);
        if (Build.VERSION.SDK_INT >= 21) {
            avatarPhotoView.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    int pad = dp(3);
                    outline.setOval(pad, pad, Math.max(pad + 1, view.getWidth() - pad), Math.max(pad + 1, view.getHeight() - pad));
                }
            });
            avatarPhotoView.setClipToOutline(true);
        }
        avatarContainer.addView(avatarPhotoView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));

        nameView = new TextView(this);
        nameView.setTextColor(Color.WHITE);
        nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        nameView.setTypeface(null, Typeface.BOLD);
        nameView.setGravity(Gravity.CENTER);
        nameView.setMaxLines(2);
        nameView.setEllipsize(TextUtils.TruncateAt.END);
        root.addView(nameView);

        subtitleView = new TextView(this);
        subtitleView.setTextColor(Color.parseColor("#A7F3D0"));
        subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        subtitleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(8);
        root.addView(subtitleView, subParams);

        View bottomSpacer = new View(this);
        root.addView(bottomSpacer, new LinearLayout.LayoutParams(1, 0, 1.3f));

        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        actionsRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );

        // Decline column (circular 72dp vector button + label)
        LinearLayout declineCol = new LinearLayout(this);
        declineCol.setOrientation(LinearLayout.VERTICAL);
        declineCol.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams declineColParams = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f);

        ImageButton declineBtn = new ImageButton(this);
        GradientDrawable declineBg = new GradientDrawable();
        declineBg.setShape(GradientDrawable.OVAL);
        declineBg.setColor(Color.parseColor("#E11D48"));
        declineBg.setStroke(dp(2), Color.parseColor("#4DFDA4AF"));
        declineBtn.setBackground(declineBg);
        declineBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        declineBtn.setPadding(dp(20), dp(20), dp(20), dp(20));
        declineBtn.setContentDescription("कल काट्नुहोस्");
        int declineIconRes = getResources().getIdentifier("ic_call_decline", "drawable", getPackageName());
        if (declineIconRes != 0) declineBtn.setImageResource(declineIconRes);
        if (Build.VERSION.SDK_INT >= 21) declineBtn.setElevation(dp(8));
        declineBtn.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            CallActionReceiver.handleDecline(getApplicationContext(), callId, chatId, peerUid);
            finishAndRemoveTaskSafely();
        });
        declineCol.addView(declineBtn, new LinearLayout.LayoutParams(dp(72), dp(72)));

        TextView declineLabel = new TextView(this);
        declineLabel.setText("काट्नुहोस्");
        declineLabel.setTextColor(Color.parseColor("#FECDD3"));
        declineLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        declineLabel.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams decLblParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        decLblParams.topMargin = dp(10);
        declineCol.addView(declineLabel, decLblParams);

        // Accept column (circular 72dp vector button + breathing pulse + label)
        LinearLayout acceptCol = new LinearLayout(this);
        acceptCol.setOrientation(LinearLayout.VERTICAL);
        acceptCol.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams acceptColParams = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f);

        acceptBtn = new ImageButton(this);
        GradientDrawable acceptBg = new GradientDrawable();
        acceptBg.setShape(GradientDrawable.OVAL);
        acceptBg.setColor(Color.parseColor("#10B981"));
        acceptBg.setStroke(dp(2), Color.parseColor("#66A7F3D0"));
        acceptBtn.setBackground(acceptBg);
        acceptBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        acceptBtn.setPadding(dp(20), dp(20), dp(20), dp(20));
        acceptBtn.setContentDescription("कल उठाउनुहोस्");
        if (Build.VERSION.SDK_INT >= 21) acceptBtn.setElevation(dp(10));
        acceptBtn.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            try {
                if (Build.VERSION.SDK_INT >= 26) {
                    KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                    if (km != null) km.requestDismissKeyguard(IncomingCallActivity.this, null);
                }
            } catch (Throwable ignored) {
            }
            TelecomCallManager.markAnswered(callId);
            IncomingCallHelper.dismissIncomingCall(getApplicationContext(), callId, false);
            Intent mainIntent = new Intent(IncomingCallActivity.this, MainActivity.class);
            mainIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            mainIntent.putExtra("pendingAction", "accept_call");
            mainIntent.putExtra("callId", callId);
            mainIntent.putExtra("chatId", chatId);
            mainIntent.putExtra("peerUid", peerUid);
            mainIntent.putExtra("callerName", callerName);
            mainIntent.putExtra("mode", mode);
            startActivity(mainIntent);
            finishAndRemoveTaskSafely();
        });
        acceptCol.addView(acceptBtn, new LinearLayout.LayoutParams(dp(72), dp(72)));
        startAcceptBreathAnimation(acceptBtn);

        TextView acceptLabel = new TextView(this);
        acceptLabel.setText("उठाउनुहोस्");
        acceptLabel.setTextColor(Color.parseColor("#A7F3D0"));
        acceptLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        acceptLabel.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams accLblParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        accLblParams.topMargin = dp(10);
        acceptCol.addView(acceptLabel, accLblParams);

        actionsRow.addView(declineCol, declineColParams);
        actionsRow.addView(acceptCol, acceptColParams);
        root.addView(actionsRow, rowParams);

        setContentView(root);
        applyCallerUi();
        IncomingCallHelper.cancelBannerNotificationOnly(getApplicationContext(), callId);

        try {
            ContextCompat.registerReceiver(
                this,
                dismissReceiver,
                new IntentFilter(IncomingCallHelper.ACTION_DISMISS_INCOMING_CALL),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
            receiverRegistered = true;
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityVisible = true;
        visibleCallId = callId != null ? callId : "";
        // Ensure heads-up banner never hovers on top of the full-screen IncomingCallActivity
        IncomingCallHelper.cancelBannerNotificationOnly(getApplicationContext(), callId);
    }

    @Override
    protected void onPause() {
        if (isFinishing()) {
            activityVisible = false;
            visibleCallId = "";
        }
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readExtras(intent);
        activityVisible = true;
        visibleCallId = callId != null ? callId : "";
        applyCallerUi();
        IncomingCallHelper.cancelBannerNotificationOnly(getApplicationContext(), callId);
    }

    @Override
    protected void onDestroy() {
        activityVisible = false;
        visibleCallId = "";
        for (Animator anim : activeAnimators) {
            try { anim.cancel(); } catch (Throwable ignored) {}
        }
        activeAnimators.clear();
        try { avatarExecutor.shutdownNow(); } catch (Throwable ignored) {}
        if (receiverRegistered) {
            try { unregisterReceiver(dismissReceiver); } catch (Throwable ignored) {}
            receiverRegistered = false;
        }
        super.onDestroy();
    }
}
`;

const callActionReceiverCode = `package ${pkgName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONObject;

public class CallActionReceiver extends BroadcastReceiver {
    public static final String ACTION_DECLINE_CALL = "${pkgName}.ACTION_DECLINE_CALL";
    public static final String ACTION_END_ACTIVE_CALL = "${pkgName}.ACTION_END_ACTIVE_CALL";
    private static final String API_ORIGIN = "https://khelghar-b8z.pages.dev";
    private static final Pattern SAFE_UUID = Pattern.compile("^[a-fA-F0-9-]{36}$");
    private static final Pattern SAFE_ID = Pattern.compile("^[A-Za-z0-9_-]{3,128}$");
    private static final ExecutorService NETWORK_EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (ACTION_END_ACTIVE_CALL.equals(action)) {
            final String callId = safeStr(intent.getStringExtra("callId"));
            MainActivity.notifyCallActionToForeground("hangup_call", callId);
            if (callId.isEmpty()) {
                TelecomCallManager.endAllActiveCalls();
            } else {
                TelecomCallManager.endCall(callId);
            }
            CallForegroundService.stop(context.getApplicationContext());
            return;
        }
        if (!ACTION_DECLINE_CALL.equals(action)) return;

        final String callId = safeStr(intent.getStringExtra("callId"));
        final String chatId = safeStr(intent.getStringExtra("chatId"));
        final String peerUid = safeStr(intent.getStringExtra("peerUid"));
        IncomingCallHelper.dismissIncomingCall(context, callId, true);

        final PendingResult pendingResult = goAsync();
        final Context appCtx = context.getApplicationContext();
        NETWORK_EXECUTOR.execute(() -> {
            try {
                sendRejectSignal(appCtx, callId, chatId, peerUid);
            } finally {
                try { pendingResult.finish(); } catch (Throwable ignored) {}
            }
        });
    }

    public static void handleDecline(Context context, final String callId, final String chatId, final String peerUid) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        IncomingCallHelper.dismissIncomingCall(appCtx, callId, true);
        NETWORK_EXECUTOR.execute(() -> sendRejectSignal(appCtx, safeStr(callId), safeStr(chatId), safeStr(peerUid)));
    }

    private static String safeStr(String value) {
        return value == null ? "" : value.trim();
    }

    private static void sendRejectSignal(Context context, String callId, String chatId, String peerUid) {
        try {
            if (!SAFE_UUID.matcher(callId).matches() || !SAFE_ID.matcher(chatId).matches() || !SAFE_ID.matcher(peerUid).matches()) {
                return;
            }
            SharedPreferences capStorage = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
            String token = capStorage.getString("gchautari.native.session", null);
            if (token == null || token.trim().isEmpty()) return;

            URL url = new URL(API_ORIGIN + "/api/call-hub/" + Uri.encode(chatId) + "/signal");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + token.trim());

            JSONObject body = new JSONObject();
            body.put("type", "reject");
            body.put("callId", callId);
            body.put("toUid", peerUid);
            body.put("reason", "rejected");

            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }
            conn.getResponseCode();
            conn.disconnect();
        } catch (Throwable ignored) {
        }
    }
}
`;

const callForegroundServiceCode = `package ${pkgName};

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.content.ContextCompat;

public class CallForegroundService extends Service {
    public static final String ACTION_START = "${pkgName}.ACTION_START_CALL_SERVICE";
    public static final String ACTION_STOP = "${pkgName}.ACTION_STOP_CALL_SERVICE";
    private static final int SERVICE_NOTIFICATION_ID = 7002;
    private static volatile boolean running = false;
    private static volatile String lastPeerName = "";
    private static volatile boolean lastIsVideo = false;
    private PowerManager.WakeLock cpuWakeLock = null;
    private WifiManager.WifiLock wifiLock = null;

    public static boolean isRunning() {
        return running;
    }

    public static void start(Context context, String peerName, boolean isVideo) {
        if (context == null) return;
        String cleanPeer = (peerName != null && !peerName.trim().isEmpty()) ? peerName.trim() : "साथी";
        if (running && cleanPeer.equals(lastPeerName) && isVideo == lastIsVideo) {
            return;
        }
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_START);
            intent.putExtra("peerName", cleanPeer);
            intent.putExtra("isVideo", isVideo);
            if (running) {
                context.startService(intent);
            } else if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Throwable ignored) {
        }
    }

    public static void stop(Context context) {
        if (context == null) return;
        running = false;
        lastPeerName = "";
        lastIsVideo = false;
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_STOP);
            context.stopService(intent);
        } catch (Throwable ignored) {
        }
    }

    private Notification buildOngoingNotification(String peerName, boolean isVideo) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra("pendingAction", "resume_call");
        PendingIntent openPi = PendingIntent.getActivity(this, SERVICE_NOTIFICATION_ID, openIntent, piFlags);

        Intent hangupIntent = new Intent(this, CallActionReceiver.class);
        hangupIntent.setAction(CallActionReceiver.ACTION_END_ACTIVE_CALL);
        PendingIntent hangupPi = PendingIntent.getBroadcast(this, SERVICE_NOTIFICATION_ID + 1, hangupIntent, piFlags);

        int statIcon = getResources().getIdentifier("ic_stat_chautari", "drawable", getPackageName());
        if (statIcon == 0) statIcon = getApplicationInfo().icon;

        Person peerPerson = new Person.Builder()
            .setName(peerName)
            .setImportant(true)
            .build();

        return new NotificationCompat.Builder(this, IncomingCallHelper.ACTIVE_CALL_CHANNEL_ID)
            .setSmallIcon(statIcon)
            .setContentTitle("G CHAUTARI · " + peerName)
            .setContentText(isVideo ? "भिडियो कल चलिरहेको छ — खोल्न थिच्नुहोस्" : "आवाज कल चलिरहेको छ — खोल्न थिच्नुहोस्")
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openPi)
            .setStyle(
                NotificationCompat.CallStyle.forOngoingCall(peerPerson, hangupPi)
                    .setIsVideo(isVideo)
            )
            .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            releaseResources();
            stopForegroundSafely();
            stopSelf();
            return START_NOT_STICKY;
        }

        IncomingCallHelper.ensureNotificationChannels(this);

        String peerName = intent != null ? intent.getStringExtra("peerName") : null;
        if (peerName == null || peerName.trim().isEmpty()) peerName = "साथी";
        peerName = peerName.trim();
        boolean isVideo = intent != null && intent.getBooleanExtra("isVideo", false);

        Notification notification = buildOngoingNotification(peerName, isVideo);
        lastPeerName = peerName;
        lastIsVideo = isVideo;

        // If already in foreground, just update the notification cleanly without risking Android 14+ background FGS type restrictions.
        if (running) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.notify(SERVICE_NOTIFICATION_ID, notification);
                }
            } catch (Throwable ignored) {
            }
            acquireWakeLock();
            return START_STICKY;
        }

        try {
            if (Build.VERSION.SDK_INT >= 30) {
                boolean hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                boolean hasCam = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
                int fgsType = 0;
                if (Build.VERSION.SDK_INT >= 34) {
                    fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL;
                }
                if (hasMic) fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                if (isVideo && hasCam) fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;

                if (fgsType != 0) {
                    try {
                        startForeground(SERVICE_NOTIFICATION_ID, notification, fgsType);
                    } catch (Throwable fgsErr) {
                        // Android 14+ fallbacks: phoneCall+mic, then mic-only, then phoneCall-only
                        boolean started = false;
                        if (hasMic) {
                            try {
                                startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                                started = true;
                            } catch (Throwable ignored2) {
                            }
                        }
                        if (!started && Build.VERSION.SDK_INT >= 34) {
                            try {
                                startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL);
                                started = true;
                            } catch (Throwable ignored3) {
                            }
                        }
                        if (!started) throw fgsErr;
                    }
                } else if (Build.VERSION.SDK_INT >= 34) {
                    try {
                        startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL);
                    } catch (Throwable ignored4) {
                        running = false;
                        stopForegroundSafely();
                        stopSelf();
                        return START_NOT_STICKY;
                    }
                } else {
                    startForeground(SERVICE_NOTIFICATION_ID, notification);
                }
            } else {
                startForeground(SERVICE_NOTIFICATION_ID, notification);
            }
            running = true;
            acquireWakeLock();
        } catch (Throwable ignored) {
            running = false;
            stopForegroundSafely();
            stopSelf();
        }
        return START_STICKY;
    }

    private void acquireWakeLock() {
        try {
            if (cpuWakeLock == null || !cpuWakeLock.isHeld()) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    cpuWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gchautari:active_call");
                    cpuWakeLock.acquire(3 * 60 * 60 * 1000L);
                }
            }
        } catch (Throwable ignored) {
        }
        try {
            if (wifiLock == null || !wifiLock.isHeld()) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    @SuppressWarnings("deprecation")
                    int wifiMode = Build.VERSION.SDK_INT >= 29
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(wifiMode, "gchautari:active_call_wifi");
                    wifiLock.setReferenceCounted(false);
                    wifiLock.acquire();
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private void releaseResources() {
        running = false;
        lastPeerName = "";
        lastIsVideo = false;
        try {
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
                cpuWakeLock.release();
            }
        } catch (Throwable ignored) {
        }
        cpuWakeLock = null;
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Throwable ignored) {
        }
        wifiLock = null;
        CallAudioController.deactivate(getApplicationContext());
    }

    private void stopForegroundSafely() {
        try {
            if (Build.VERSION.SDK_INT >= 24) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                @SuppressWarnings("deprecation")
                Runnable legacyStop = () -> stopForeground(true);
                legacyStop.run();
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        releaseResources();
        stopForegroundSafely();
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        releaseResources();
        stopForegroundSafely();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

const callAudioControllerCode = `package ${pkgName};

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;
import java.util.List;
import org.json.JSONObject;

public final class CallAudioController {
    public interface Listener {
        void onAudioRouteChanged(String stateJson);
        void onAudioInterruptionChanged(boolean interrupted, String reason);
    }

    private static final Object LOCK = new Object();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private static boolean active = false;
    private static boolean videoCall = false;
    private static String preferredRoute = "auto";
    private static String activeRoute = "earpiece";
    private static boolean bluetoothAvailable = false;
    private static boolean wiredAvailable = false;
    private static String bluetoothName = "";
    private static boolean interrupted = false;

    private static Listener listener = null;
    private static AudioManager audioManager = null;
    private static AudioFocusRequest focusRequest = null;
    private static AudioDeviceCallback deviceCallback = null;
    private static Object commDeviceListener = null;
    private static PowerManager.WakeLock proximityWakeLock = null;
    private static Context appContext = null;

    private CallAudioController() {}

    public static void setListener(Listener nextListener) {
        synchronized (LOCK) {
            listener = nextListener;
        }
    }

    private static final AudioManager.OnAudioFocusChangeListener FOCUS_LISTENER = focusChange -> {
        boolean shouldNotify = false;
        boolean nowInterrupted = false;
        String reason = "";
        synchronized (LOCK) {
            if (!active) return;
            if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
                focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                if (!interrupted) {
                    interrupted = true;
                    shouldNotify = true;
                    reason = (focusChange == AudioManager.AUDIOFOCUS_LOSS) ? "audio_focus_lost" : "external_call";
                }
                nowInterrupted = true;
                releaseProximityWakeLockLocked();
            } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                if (interrupted) {
                    interrupted = false;
                    shouldNotify = true;
                    reason = "focus_regained";
                }
                nowInterrupted = false;
                if (appContext != null) {
                    applyLocked(appContext);
                }
            }
        }
        if (shouldNotify) {
            notifyInterruption(nowInterrupted, reason);
            notifyStateChanged();
        }
    };

    public static boolean hasBluetoothPermission(Context context) {
        if (context == null || Build.VERSION.SDK_INT < 31) return true;
        try {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return true;
        }
    }

    public static void activate(Context context, boolean isVideo, String requestedRoute) {
        if (context == null) return;
        final Context ctx = context.getApplicationContext();
        final String nextPref = (requestedRoute != null && !requestedRoute.trim().isEmpty())
            ? normalizeRoute(requestedRoute)
            : "auto";
        MAIN_HANDLER.post(() -> {
            synchronized (LOCK) {
                appContext = ctx;
                boolean wasActive = active;
                if (audioManager == null) {
                    audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                }
                active = true;
                videoCall = isVideo;
                preferredRoute = nextPref;
                if (!wasActive) {
                    interrupted = false;
                    registerCallbacksLocked(ctx);
                    requestFocusLocked();
                }
                applyLocked(ctx, false);
            }
            notifyStateChanged();
            // Single gentle drift-check after Chromium WebRTC initializes AudioTrack/AudioRecord (no-ops if route already matches)
            MAIN_HANDLER.postDelayed(() -> reapply(ctx), 650L);
        });
    }

    public static void reapply(Context context) {
        final Context ctx = context != null ? context.getApplicationContext() : appContext;
        if (ctx == null) return;
        MAIN_HANDLER.post(() -> {
            boolean changed = false;
            synchronized (LOCK) {
                if (!active) return;
                appContext = ctx;
                if (audioManager == null) {
                    audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                }
                if (isRouteAlreadySyncedLocked()) {
                    return;
                }
                applyLocked(ctx, false);
                changed = true;
            }
            if (changed) notifyStateChanged();
        });
    }

    public static void setRoute(Context context, String route) {
        setRouteInternal(context, route, false);
    }

    public static void setRouteFromTelecom(Context context, String route) {
        setRouteInternal(context, route, true);
    }

    private static void setRouteInternal(Context context, String route, boolean fromTelecom) {
        if (context == null) return;
        final Context ctx = context.getApplicationContext();
        final String normalized = normalizeRoute(route);
        MAIN_HANDLER.post(() -> {
            synchronized (LOCK) {
                appContext = ctx;
                if (audioManager == null) {
                    audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                }
                preferredRoute = normalized;
                if (active) {
                    applyLocked(ctx, fromTelecom);
                }
            }
            notifyStateChanged();
        });
    }

    public static void setSpeakerCompatible(Context context, boolean isVideo, boolean speakerOn) {
        setRoute(context, speakerOn ? "speaker" : "auto");
        synchronized (LOCK) {
            videoCall = isVideo;
        }
    }

    public static void deactivate(Context context) {
        final Context ctx = context != null ? context.getApplicationContext() : appContext;
        MAIN_HANDLER.post(() -> {
            synchronized (LOCK) {
                active = false;
                videoCall = false;
                preferredRoute = "auto";
                activeRoute = "earpiece";
                interrupted = false;
                releaseProximityWakeLockLocked();
                unregisterCallbacksLocked();
                if (audioManager == null && ctx != null) {
                    audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                }
                if (audioManager != null) {
                    if (Build.VERSION.SDK_INT >= 31) {
                        try {
                            audioManager.clearCommunicationDevice();
                        } catch (Throwable ignored) {
                        }
                    }
                    stopLegacyBluetoothScoLocked(audioManager);
                    try {
                        audioManager.setSpeakerphoneOn(false);
                    } catch (Throwable ignored) {
                    }
                    try {
                        audioManager.setMode(AudioManager.MODE_NORMAL);
                    } catch (Throwable ignored) {
                    }
                    abandonFocusLocked();
                }
            }
            notifyStateChanged();
        });
    }

    public static String getStateJson(Context context) {
        synchronized (LOCK) {
            if (audioManager == null && context != null) {
                audioManager = (AudioManager) context.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            }
            refreshAvailableDevicesLocked();
            JSONObject obj = new JSONObject();
            try {
                obj.put("active", active);
                obj.put("activeRoute", activeRoute);
                obj.put("preferredRoute", preferredRoute);
                obj.put("bluetoothAvailable", bluetoothAvailable);
                obj.put("wiredAvailable", wiredAvailable);
                obj.put("bluetoothName", bluetoothName != null ? bluetoothName : "");
                obj.put("interrupted", interrupted);
                obj.put("speakerOn", "speaker".equals(activeRoute));
            } catch (Throwable ignored) {
            }
            return obj.toString();
        }
    }

    private static String normalizeRoute(String route) {
        if (route == null) return "auto";
        String r = route.trim().toLowerCase();
        if ("speaker".equals(r) || "earpiece".equals(r) || "bluetooth".equals(r) || "wired".equals(r) || "auto".equals(r)) {
            return r;
        }
        return "auto";
    }

    private static void requestFocusLocked() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(FOCUS_LISTENER, MAIN_HANDLER)
                    .build();
                int res = audioManager.requestAudioFocus(focusRequest);
                if (res == AudioManager.AUDIOFOCUS_REQUEST_FAILED) {
                    interrupted = true;
                }
            } else {
                @SuppressWarnings("deprecation")
                int res = audioManager.requestAudioFocus(
                    FOCUS_LISTENER,
                    AudioManager.STREAM_VOICE_CALL,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
                if (res == AudioManager.AUDIOFOCUS_REQUEST_FAILED) {
                    interrupted = true;
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static void abandonFocusLocked() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 26 && focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest);
                focusRequest = null;
            } else {
                @SuppressWarnings("deprecation")
                Runnable legacyAbandon = () -> audioManager.abandonAudioFocus(FOCUS_LISTENER);
                legacyAbandon.run();
            }
        } catch (Throwable ignored) {
        }
    }

    private static void registerCallbacksLocked(Context ctx) {
        if (audioManager == null) return;
        if (deviceCallback == null && Build.VERSION.SDK_INT >= 23) {
            deviceCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                    onDevicesChanged(true);
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                    onDevicesChanged(false);
                }
            };
            try {
                audioManager.registerAudioDeviceCallback(deviceCallback, MAIN_HANDLER);
            } catch (Throwable ignored) {
                deviceCallback = null;
            }
        }
        if (commDeviceListener == null && Build.VERSION.SDK_INT >= 31) {
            try {
                AudioManager.OnCommunicationDeviceChangedListener l = device -> {
                    synchronized (LOCK) {
                        if (!active) return;
                        refreshAvailableDevicesLocked();
                        if (device != null) {
                            activeRoute = routeForDeviceType(device.getType());
                        }
                        updateProximityWakeLockLocked(ctx);
                    }
                    notifyStateChanged();
                };
                audioManager.addOnCommunicationDeviceChangedListener(ctx.getMainExecutor(), l);
                commDeviceListener = l;
            } catch (Throwable ignored) {
                commDeviceListener = null;
            }
        }
    }

    private static void unregisterCallbacksLocked() {
        if (audioManager == null) return;
        if (deviceCallback != null && Build.VERSION.SDK_INT >= 23) {
            try {
                audioManager.unregisterAudioDeviceCallback(deviceCallback);
            } catch (Throwable ignored) {
            }
            deviceCallback = null;
        }
        if (commDeviceListener != null && Build.VERSION.SDK_INT >= 31) {
            try {
                audioManager.removeOnCommunicationDeviceChangedListener(
                    (AudioManager.OnCommunicationDeviceChangedListener) commDeviceListener
                );
            } catch (Throwable ignored) {
            }
            commDeviceListener = null;
        }
    }

    private static void onDevicesChanged(boolean added) {
        synchronized (LOCK) {
            if (!active || appContext == null) return;
            boolean prevBt = bluetoothAvailable;
            boolean prevWired = wiredAvailable;
            refreshAvailableDevicesLocked();
            if (added) {
                if (!prevBt && bluetoothAvailable && !"speaker".equals(preferredRoute)) {
                    preferredRoute = "bluetooth";
                } else if (!prevWired && wiredAvailable && !"speaker".equals(preferredRoute) && !"bluetooth".equals(preferredRoute)) {
                    preferredRoute = "wired";
                }
            } else {
                if ("bluetooth".equals(preferredRoute) && !bluetoothAvailable) {
                    preferredRoute = "auto";
                } else if ("wired".equals(preferredRoute) && !wiredAvailable) {
                    preferredRoute = "auto";
                }
            }
            applyLocked(appContext);
        }
        notifyStateChanged();
    }

    private static boolean isBluetoothCommType(int type) {
        if (type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) return true;
        if (Build.VERSION.SDK_INT >= 28 && type == AudioDeviceInfo.TYPE_HEARING_AID) return true;
        if (Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_HEADSET) return true;
        return false;
    }

    private static boolean isWiredType(int type) {
        if (type == AudioDeviceInfo.TYPE_WIRED_HEADSET || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES) return true;
        if (Build.VERSION.SDK_INT >= 26 && type == AudioDeviceInfo.TYPE_USB_HEADSET) return true;
        return false;
    }

    private static String routeForDeviceType(int type) {
        if (isBluetoothCommType(type)) return "bluetooth";
        if (isWiredType(type)) return "wired";
        if (type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return "speaker";
        return "earpiece";
    }

    private static void refreshAvailableDevicesLocked() {
        bluetoothAvailable = false;
        wiredAvailable = false;
        bluetoothName = "";
        if (audioManager == null) return;

        try {
            if (Build.VERSION.SDK_INT >= 31) {
                List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
                for (AudioDeviceInfo d : devices) {
                    int t = d.getType();
                    if (isBluetoothCommType(t)) {
                        bluetoothAvailable = true;
                        CharSequence pn = d.getProductName();
                        if (pn != null && pn.length() > 0) bluetoothName = pn.toString().trim();
                    } else if (isWiredType(t)) {
                        wiredAvailable = true;
                    }
                }
            } else if (Build.VERSION.SDK_INT >= 23) {
                AudioDeviceInfo[] outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
                for (AudioDeviceInfo d : outputs) {
                    int t = d.getType();
                    if (t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP) {
                        bluetoothAvailable = true;
                        CharSequence pn = d.getProductName();
                        if (pn != null && pn.length() > 0) bluetoothName = pn.toString().trim();
                    } else if (isWiredType(t)) {
                        wiredAvailable = true;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static boolean isRouteAlreadySyncedLocked() {
        if (!active || audioManager == null) return true;
        try {
            if (audioManager.getMode() != AudioManager.MODE_IN_COMMUNICATION) return false;
            refreshAvailableDevicesLocked();
            String desired = resolveDesiredRouteLocked();
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo current = audioManager.getCommunicationDevice();
                if (current == null) return false;
                return desired.equals(routeForDeviceType(current.getType()));
            }
            return desired.equals(activeRoute);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String resolveDesiredRouteLocked() {
        String desired = preferredRoute;
        if ("auto".equals(desired)) {
            if (bluetoothAvailable) desired = "bluetooth";
            else if (wiredAvailable) desired = "wired";
            else desired = videoCall ? "speaker" : "earpiece";
        } else if ("bluetooth".equals(desired) && !bluetoothAvailable) {
            desired = wiredAvailable ? "wired" : (videoCall ? "speaker" : "earpiece");
        } else if ("wired".equals(desired) && !wiredAvailable) {
            desired = bluetoothAvailable ? "bluetooth" : (videoCall ? "speaker" : "earpiece");
        }
        return desired;
    }

    private static void applyLocked(Context ctx) {
        applyLocked(ctx, false);
    }

    private static void applyLocked(Context ctx, boolean fromTelecom) {
        if (!active || audioManager == null) return;
        refreshAvailableDevicesLocked();
        String desired = resolveDesiredRouteLocked();

        if (!fromTelecom) {
            TelecomCallManager.requestAudioRoute(desired);
        }

        try {
            if (audioManager.getMode() != AudioManager.MODE_IN_COMMUNICATION) {
                audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            }
        } catch (Throwable ignored) {
        }

        if (Build.VERSION.SDK_INT >= 31) {
            AudioDeviceInfo target = findCommunicationDeviceLocked(desired);
            if (target != null) {
                try {
                    boolean ok = audioManager.setCommunicationDevice(target);
                    if (ok) {
                        activeRoute = routeForDeviceType(target.getType());
                    } else {
                        activeRoute = desired;
                        try {
                            audioManager.setSpeakerphoneOn("speaker".equals(desired));
                        } catch (Throwable ignored2) {
                        }
                    }
                } catch (Throwable ignored) {
                    activeRoute = desired;
                    try {
                        audioManager.setSpeakerphoneOn("speaker".equals(desired));
                    } catch (Throwable ignored2) {
                    }
                }
            } else {
                activeRoute = desired;
                try {
                    audioManager.setSpeakerphoneOn("speaker".equals(desired));
                } catch (Throwable ignored) {
                }
            }
        } else {
            if ("bluetooth".equals(desired)) {
                try {
                    audioManager.setSpeakerphoneOn(false);
                    startLegacyBluetoothScoLocked(audioManager);
                    activeRoute = "bluetooth";
                } catch (Throwable ignored) {
                    stopLegacyBluetoothScoLocked(audioManager);
                    activeRoute = videoCall ? "speaker" : "earpiece";
                    audioManager.setSpeakerphoneOn("speaker".equals(activeRoute));
                }
            } else {
                stopLegacyBluetoothScoLocked(audioManager);
                try {
                    audioManager.setSpeakerphoneOn("speaker".equals(desired));
                } catch (Throwable ignored) {
                }
                activeRoute = desired;
            }
        }

        updateProximityWakeLockLocked(ctx);
    }

    private static AudioDeviceInfo findCommunicationDeviceLocked(String desired) {
        if (audioManager == null || Build.VERSION.SDK_INT < 31) return null;
        try {
            List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
            AudioDeviceInfo fallbackSpeaker = null;
            AudioDeviceInfo fallbackEarpiece = null;
            for (AudioDeviceInfo d : devices) {
                int t = d.getType();
                if ("bluetooth".equals(desired) && isBluetoothCommType(t)) return d;
                if ("wired".equals(desired) && isWiredType(t)) return d;
                if ("speaker".equals(desired) && t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return d;
                if ("earpiece".equals(desired) && t == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) return d;
                if (t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) fallbackSpeaker = d;
                if (t == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) fallbackEarpiece = d;
            }
            if ("speaker".equals(desired)) return fallbackSpeaker != null ? fallbackSpeaker : fallbackEarpiece;
            return fallbackEarpiece != null ? fallbackEarpiece : fallbackSpeaker;
        } catch (Throwable ignored) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private static void startLegacyBluetoothScoLocked(AudioManager am) {
        try {
            am.startBluetoothSco();
            am.setBluetoothScoOn(true);
        } catch (Throwable ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private static void stopLegacyBluetoothScoLocked(AudioManager am) {
        try {
            if (am.isBluetoothScoOn()) {
                am.setBluetoothScoOn(false);
            }
            am.stopBluetoothSco();
        } catch (Throwable ignored) {
        }
    }

    private static void updateProximityWakeLockLocked(Context ctx) {
        boolean shouldLock = active && !videoCall && !interrupted && "earpiece".equals(activeRoute);
        if (!shouldLock) {
            releaseProximityWakeLockLocked();
            return;
        }
        try {
            if (proximityWakeLock != null && proximityWakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm == null || Build.VERSION.SDK_INT < 21) return;
            if (!pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return;
            proximityWakeLock = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "gchautari:call_proximity");
            proximityWakeLock.acquire(3 * 60 * 60 * 1000L);
        } catch (Throwable ignored) {
        }
    }

    private static void releaseProximityWakeLockLocked() {
        try {
            if (proximityWakeLock != null && proximityWakeLock.isHeld()) {
                if (Build.VERSION.SDK_INT >= 21) {
                    proximityWakeLock.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY);
                } else {
                    proximityWakeLock.release();
                }
            }
        } catch (Throwable ignored) {
        }
        proximityWakeLock = null;
    }

    private static void notifyStateChanged() {
        Listener l;
        Context ctx;
        synchronized (LOCK) {
            l = listener;
            ctx = appContext;
        }
        if (l != null) {
            try {
                l.onAudioRouteChanged(getStateJson(ctx));
            } catch (Throwable ignored) {
            }
        }
    }

    private static void notifyInterruption(boolean nowInterrupted, String reason) {
        Listener l;
        synchronized (LOCK) {
            l = listener;
        }
        if (l != null) {
            try {
                l.onAudioInterruptionChanged(nowInterrupted, reason);
            } catch (Throwable ignored) {
            }
        }
    }
}
`;

const messagingServiceCode = `package ${pkgName};

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class GChautariMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        try {
            super.onMessageReceived(remoteMessage);
        } catch (Throwable ignored) {
        }

        try {
            Map<String, String> data = remoteMessage.getData();
            if (data == null || data.isEmpty()) return;

            String type = data.get("type");
            if ("incoming_call".equals(type)) {
                long sentAt = 0L;
                try {
                    String rawSent = data.get("sentAt");
                    if (rawSent != null && !rawSent.isEmpty()) sentAt = Long.parseLong(rawSent);
                } catch (Throwable ignored) {
                }
                if (sentAt > 0L && (System.currentTimeMillis() - sentAt) > 45000L) {
                    return;
                }
                String callId = data.get("callId");
                String chatId = data.get("chatId");
                String callerUid = data.get("callerUid");
                if (callerUid == null || callerUid.isEmpty()) callerUid = data.get("actorUid");
                String fromName = data.get("fromName");
                String mode = data.get("mode");
                IncomingCallHelper.showIncomingCall(getApplicationContext(), callId, chatId, callerUid, fromName, mode);
            } else if ("call_ended".equals(type)) {
                String callId = data.get("callId");
                IncomingCallHelper.dismissIncomingCall(getApplicationContext(), callId, true);
            } else if ("chat_message".equals(type)) {
                String chatId = data.get("chatId");
                String actorUid = data.get("actorUid");
                String senderName = data.get("senderName");
                if (senderName == null || senderName.isEmpty()) senderName = data.get("title");
                String preview = data.get("preview");
                if (preview == null || preview.isEmpty()) preview = data.get("body");
                int unreadCount = 1;
                try {
                    String rawCount = data.get("unreadCount");
                    if (rawCount != null && !rawCount.isEmpty()) unreadCount = Math.max(1, Integer.parseInt(rawCount));
                } catch (Throwable ignored) {
                }
                IncomingCallHelper.showChatSummaryNotification(getApplicationContext(), chatId, actorUid, senderName, preview, unreadCount);
            } else if ("dismiss_chat_push".equals(type)) {
                String chatId = data.get("chatId");
                IncomingCallHelper.dismissChatNotification(getApplicationContext(), chatId);
            }
        } catch (Throwable ignored) {
        }
    }
}
`;

const appUpdaterCode = `package ${pkgName};

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class AppUpdater {
    private static final String ALLOWED_START_PREFIX = "https://github.com/koiralagopalpd/khelghar/releases/download/";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean BUSY = new AtomicBoolean(false);
    private static volatile String lastApkFilename = "g-chautari-update.apk";
    private static volatile String statusState = "idle";
    private static volatile int progressPercent = 0;
    private static volatile String lastError = "";

    private AppUpdater() {}

    private static boolean isAllowedRedirectHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.US);
        return "github.com".equals(h) || h.endsWith(".githubusercontent.com");
    }

    @SuppressWarnings("deprecation")
    private static String extractSigningSha256(PackageInfo pInfo) {
        if (pInfo == null) return "";
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= 28 && pInfo.signingInfo != null) {
                sigs = pInfo.signingInfo.hasMultipleSigners()
                    ? pInfo.signingInfo.getApkContentsSigners()
                    : pInfo.signingInfo.getSigningCertificateHistory();
            }
            if ((sigs == null || sigs.length == 0) && pInfo.signatures != null) {
                sigs = pInfo.signatures;
            }
            if (sigs == null || sigs.length == 0 || sigs[0] == null) return "";
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray());
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format(Locale.US, "%02x", b));
            }
            return hex.toString();
        } catch (Throwable ignored) {
            return "";
        }
    }

    @SuppressWarnings("deprecation")
    private static boolean verifyDownloadedApkSignature(Context appCtx, File apkFile, String expectedPkg) {
        try {
            PackageManager pm = appCtx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28
                ? (PackageManager.GET_SIGNING_CERTIFICATES | PackageManager.GET_SIGNATURES)
                : PackageManager.GET_SIGNATURES;
            PackageInfo selfInfo = pm.getPackageInfo(appCtx.getPackageName(), flags);
            String selfSig = extractSigningSha256(selfInfo);
            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null || archiveInfo.packageName == null || !expectedPkg.equals(archiveInfo.packageName)) {
                return false;
            }
            String archiveSig = extractSigningSha256(archiveInfo);
            if (selfSig.isEmpty()) return !archiveSig.isEmpty();
            return selfSig.equalsIgnoreCase(archiveSig);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static String getStatusJson() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("state", statusState);
            obj.put("progress", progressPercent);
            obj.put("error", lastError);
            return obj.toString();
        } catch (Throwable ignored) {
            return "{\\"state\\":\\"idle\\",\\"progress\\":0,\\"error\\":\\"\\"}";
        }
    }

    public static void updateStatusFromReceiver(String state, String error) {
        statusState = state != null ? state : "idle";
        lastError = error != null ? error : "";
        if ("installed".equals(statusState)) {
            progressPercent = 100;
        }
    }

    public static void startSilentDownload(Context context, final String downloadUrl) {
        startInternal(context, downloadUrl, true);
    }

    public static void startDownloadAndInstall(Context context, final String downloadUrl) {
        startInternal(context, downloadUrl, false);
    }

    private static void startInternal(Context context, final String downloadUrl, final boolean silentAuto) {
        if (context == null || downloadUrl == null) return;
        final String cleanUrl = downloadUrl.trim();
        if (!cleanUrl.startsWith(ALLOWED_START_PREFIX)) {
            statusState = "error";
            lastError = "अवैध अपडेट स्रोत।";
            return;
        }
        if (!BUSY.compareAndSet(false, true)) {
            return;
        }
        final Context appCtx = context.getApplicationContext();
        final String targetFilename = cleanUrl.contains("helper") ? "g-chautari-helper.apk" : "g-chautari-update.apk";
        lastApkFilename = targetFilename;
        statusState = "downloading";
        progressPercent = 0;
        lastError = "";

        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            File tmpFile = new File(appCtx.getCacheDir(), targetFilename + ".tmp");
            File apkFile = new File(appCtx.getCacheDir(), targetFilename);
            try {
                String currentUrl = cleanUrl;
                int redirects = 0;
                while (true) {
                    URL url = new URL(currentUrl);
                    if (!"https".equalsIgnoreCase(url.getProtocol())) {
                        throw new SecurityException("HTTPS मात्र समर्थित छ।");
                    }
                    if (redirects == 0 && !currentUrl.startsWith(ALLOWED_START_PREFIX)) {
                        throw new SecurityException("अवैध डाउनलोड लिंक।");
                    }
                    if (!isAllowedRedirectHost(url.getHost())) {
                        throw new SecurityException("अविश्वसनीय होस्ट रोकियो।");
                    }
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(45000);
                    conn.setRequestProperty("User-Agent", "GChautari-Android-Updater");
                    int code = conn.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty() || redirects >= 6) {
                            throw new IllegalStateException("Redirect पूरा हुन सकेन।");
                        }
                        currentUrl = new URL(url, location).toString();
                        redirects++;
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException("डाउनलोड असफल (HTTP " + code + ")।");
                    }
                    break;
                }

                long totalBytes = conn.getContentLengthLong();
                long downloaded = 0;
                if (tmpFile.exists()) tmpFile.delete();

                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tmpFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        downloaded += read;
                        if (totalBytes > 0) {
                            int pct = (int) Math.min(99L, (downloaded * 100L) / totalBytes);
                            progressPercent = pct;
                        }
                    }
                    out.flush();
                }

                if (tmpFile.length() < 15000L) {
                    throw new IllegalStateException("APK फाइल अपुरो छ।");
                }
                try (FileInputStream checkIn = new FileInputStream(tmpFile)) {
                    int b0 = checkIn.read();
                    int b1 = checkIn.read();
                    if (b0 != 0x50 || b1 != 0x4B) {
                        throw new IllegalStateException("डाउनलोड गरिएको फाइल वैध APK होइन।");
                    }
                }
                String expectedPkg = "g-chautari-helper.apk".equals(targetFilename)
                    ? "com.gchautari.helper"
                    : appCtx.getPackageName();
                if (!verifyDownloadedApkSignature(appCtx, tmpFile, expectedPkg)) {
                    throw new SecurityException("APK डिजिटल हस्ताक्षर (Signature) प्रमाणित हुन सकेन।");
                }

                if (apkFile.exists()) apkFile.delete();
                if (!tmpFile.renameTo(apkFile)) {
                    throw new IllegalStateException("अपडेट फाइल सेभ गर्न सकिएन।");
                }

                progressPercent = 100;
                statusState = "ready";
                // Never interrupt an active voice/video call with an installer transition
                if (NativeCallActivity.isCallActive()) {
                    return;
                }
                if (silentAuto) {
                    // Attempt Android 12+ silent PackageInstaller self-update for matching package
                    if (Build.VERSION.SDK_INT >= 31 && !"g-chautari-helper.apk".equals(targetFilename)) {
                        try {
                            if (installViaPackageInstallerSession(appCtx, apkFile, true)) {
                                return;
                            }
                        } catch (Throwable ignored) {}
                    }
                    // Otherwise stay ready in background without popping a disruptive modal
                    return;
                }
                launchInstaller(appCtx);
            } catch (Throwable t) {
                try { if (tmpFile.exists()) tmpFile.delete(); } catch (Throwable ignored) {}
                statusState = "error";
                lastError = t.getMessage() != null ? t.getMessage() : "अपडेट डाउनलोड गर्न सकिएन।";
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
                BUSY.set(false);
            }
        });
    }

    private static boolean installViaPackageInstallerSession(Context appCtx, File apkFile, boolean silentMode) {
        if (appCtx == null || apkFile == null || !apkFile.exists() || apkFile.length() < 15000L) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= 26 && !appCtx.getPackageManager().canRequestPackageInstalls()) {
            return false;
        }
        PackageInstaller installer = appCtx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(appCtx.getPackageName());
        if (Build.VERSION.SDK_INT >= 31 && silentMode) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int sessionId = -1;
        PackageInstaller.Session session = null;
        try {
            sessionId = installer.createSession(params);
            session = installer.openSession(sessionId);
            try (InputStream in = new FileInputStream(apkFile);
                 OutputStream out = session.openWrite("g-chautari-update", 0, apkFile.length())) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
                session.fsync(out);
            }
            Intent statusIntent = new Intent(appCtx, AppUpdateReceiver.class);
            statusIntent.setPackage(appCtx.getPackageName());
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) {
                piFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pending = PendingIntent.getBroadcast(appCtx, sessionId, statusIntent, piFlags);
            statusState = "installing";
            session.commit(pending.getIntentSender());
            return true;
        } catch (Throwable ignored) {
            if (session != null) {
                try { session.abandon(); } catch (Throwable ignored2) {}
            }
            return false;
        } finally {
            if (session != null) {
                try { session.close(); } catch (Throwable ignored) {}
            }
        }
    }

    public static boolean launchInstaller(Context context) {
        if (context == null) return false;
        try {
            Context appCtx = context.getApplicationContext();
            File apkFile = new File(appCtx.getCacheDir(), lastApkFilename);
            if (!apkFile.exists() || apkFile.length() < 15000L) return false;
            if (Build.VERSION.SDK_INT >= 31 && !"g-chautari-helper.apk".equals(lastApkFilename)) {
                if (installViaPackageInstallerSession(appCtx, apkFile, true)) {
                    return true;
                }
            }
            Uri apkUri = FileProvider.getUriForFile(appCtx, appCtx.getPackageName() + ".fileprovider", apkFile);
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            appCtx.startActivity(installIntent);
            statusState = "installing";
            return true;
        } catch (Throwable t) {
            statusState = "error";
            lastError = "इन्स्टल विन्डो खोल्न सकिएन।";
            return false;
        }
    }
}
`;

const appUpdateReceiverCode = `package ${pkgName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

public class AppUpdateReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            // Never pop installer confirmation over an active voice/video call
            if (NativeCallActivity.isCallActive()) {
                AppUpdater.updateStatusFromReceiver("ready", "");
                return;
            }
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirm);
                    AppUpdater.updateStatusFromReceiver("installing", "");
                } catch (Throwable ignored) {
                    AppUpdater.updateStatusFromReceiver("ready", "");
                }
            }
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            AppUpdater.updateStatusFromReceiver("installed", "");
        } else {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            AppUpdater.updateStatusFromReceiver("ready", msg != null ? msg : "");
        }
    }
}
`;

const screenCaptureServiceCode = `package ${pkgName};

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenCaptureService extends Service {
    public interface FrameListener {
        void onStarted(int width, int height);
        void onFrame(String base64Jpeg, int width, int height);
        void onError(String message);
        void onStopped();
    }

    private static final String CHANNEL_ID = "screen_share_channel";
    private static final int NOTIFICATION_ID = 4401;
    public static final String ACTION_STOP = "${pkgName}.ACTION_STOP_SCREEN_SHARE";
    public static final String ACTION_START_PROJECTION_ONLY = "${pkgName}.ACTION_START_PROJECTION_ONLY";
    public static final String EXTRA_RESULT_CODE = "resultCode";
    public static final String EXTRA_RESULT_DATA = "resultData";

    private static volatile boolean running = false;
    private static volatile boolean projectionOnlyMode = false;
    private static volatile boolean projectionForegroundReady = false;
    private static volatile FrameListener frameListener;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private long lastEmitAt = 0L;
    private int targetWidth = 360;
    private int targetHeight = 640;
    private int densityDpi = 240;
    private int consecutiveFrameErrors = 0;
    private volatile String lastFrameB64 = null;
    private volatile int lastFrameW = 360;
    private volatile int lastFrameH = 640;
    private boolean notifiedError = false;
    private Runnable keepaliveRunnable;

    public static void setFrameListener(FrameListener listener) {
        frameListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    public static boolean isProjectionForegroundReady() {
        return projectionForegroundReady;
    }

    public static void startProjectionForegroundOnly(Context context) {
        if (context == null) return;
        projectionForegroundReady = false;
        projectionOnlyMode = true;
        Intent intent = new Intent(context, ScreenCaptureService.class);
        intent.setAction(ACTION_START_PROJECTION_ONLY);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Throwable ignored) {
            projectionOnlyMode = false;
            projectionForegroundReady = false;
        }
    }

    public static void stopProjectionForegroundOnly(Context context) {
        projectionForegroundReady = false;
        projectionOnlyMode = false;
        running = false;
        if (context == null) return;
        try {
            context.stopService(new Intent(context, ScreenCaptureService.class));
        } catch (Throwable ignored) {
        }
    }

    public static void startCapture(Context context, int resultCode, Intent resultData) {
        if (context == null || resultData == null) return;
        projectionOnlyMode = false;
        projectionForegroundReady = false;
        Intent intent = new Intent(context, ScreenCaptureService.class);
        intent.putExtra(EXTRA_RESULT_CODE, resultCode);
        intent.putExtra(EXTRA_RESULT_DATA, resultData);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    public static void stopCapture(Context context) {
        running = false;
        projectionForegroundReady = false;
        projectionOnlyMode = false;
        if (context == null) return;
        try {
            context.stopService(new Intent(context, ScreenCaptureService.class));
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Screen Share", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Active screen sharing session notification");
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private void failAndStop(String message) {
        notifiedError = true;
        cleanupProjection();
        FrameListener listener = frameListener;
        if (listener != null) {
            final String safeMsg = (message != null && !message.trim().isEmpty())
                ? message.trim()
                : "Screen share सुरु गर्न सकिएन।";
            mainHandler.post(() -> listener.onError(safeMsg));
        }
        stopSelf();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            cleanupProjection();
            stopSelf();
            return START_NOT_STICKY;
        }
        notifiedError = false;

        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Throwable t) {
            String reason = t.getClass().getSimpleName();
            String msg = t.getMessage();
            String extra = (msg != null && !msg.trim().isEmpty()) ? ": " + msg.trim().substring(0, Math.min(80, msg.trim().length())) : "";
            failAndStop("Screen share सेवा सुरु गर्न सकिएन (" + reason + extra + ")। कृपया फेरि प्रयास गर्नुहोस्।");
            return START_NOT_STICKY;
        }

        if (intent != null && ACTION_START_PROJECTION_ONLY.equals(intent.getAction())) {
            projectionOnlyMode = true;
            running = true;
            projectionForegroundReady = true;
            return START_NOT_STICKY;
        }

        if (intent == null) {
            failAndStop("Screen share डेटा प्राप्त भएन।");
            return START_NOT_STICKY;
        }
        int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
        Intent resultData;
        if (Build.VERSION.SDK_INT >= 33) {
            resultData = intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class);
        } else {
            @SuppressWarnings("deprecation")
            Intent legacy = intent.getParcelableExtra(EXTRA_RESULT_DATA);
            resultData = legacy;
        }
        if (resultCode != Activity.RESULT_OK || resultData == null) {
            failAndStop("Screen share अनुमति अस्वीकृत गरियो।");
            return START_NOT_STICKY;
        }

        beginProjection(resultCode, resultData);
        return START_NOT_STICKY;
    }

    private Notification buildNotification() {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 102, openIntent, piFlags);

        Intent stopIntent = new Intent(this, ScreenCaptureService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 103, stopIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_chautari)
            .setContentTitle("G CHAUTARI · Screen Share")
            .setContentText("तपाईंको स्क्रिन साथीलाई देखाइँदैछ।")
            .setOngoing(true)
            .setContentIntent(pi)
            .addAction(0, "रोक्नुहोस्", stopPi)
            .build();
    }

    private void computeCaptureDimensions() {
        DisplayMetrics dm = new DisplayMetrics();
        WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (wm != null && wm.getDefaultDisplay() != null) {
            wm.getDefaultDisplay().getRealMetrics(dm);
        }
        int rawW = dm.widthPixels > 0 ? dm.widthPixels : 1080;
        int rawH = dm.heightPixels > 0 ? dm.heightPixels : 1920;
        densityDpi = dm.densityDpi > 0 ? dm.densityDpi : 320;
        int maxEdge = Math.max(rawW, rawH);
        float scale = Math.min(1f, 640f / (float) Math.max(1, maxEdge));
        targetWidth = Math.max(240, Math.round(rawW * scale));
        targetHeight = Math.max(240, Math.round(rawH * scale));
        if ((targetWidth & 1) != 0) targetWidth -= 1;
        if ((targetHeight & 1) != 0) targetHeight -= 1;
    }

    private void attachReaderAndVirtualDisplay() {
        final int readerW = targetWidth;
        final int readerH = targetHeight;
        imageReader = ImageReader.newInstance(readerW, readerH, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(reader -> {
            if (!running) return;
            Image image = null;
            try {
                image = reader.acquireLatestImage();
                if (image == null) return;
                long now = System.currentTimeMillis();
                if (now - lastEmitAt < 110L) return;
                lastEmitAt = now;

                int imgW = image.getWidth() > 0 ? image.getWidth() : readerW;
                int imgH = image.getHeight() > 0 ? image.getHeight() : readerH;
                Image.Plane[] planes = image.getPlanes();
                if (planes == null || planes.length == 0) return;
                ByteBuffer buffer = planes[0].getBuffer();
                if (buffer == null) return;
                buffer.rewind();
                int pixelStride = Math.max(1, planes[0].getPixelStride());
                int rowStride = Math.max(imgW * pixelStride, planes[0].getRowStride());
                int rowPadding = rowStride - pixelStride * imgW;

                Bitmap cropped;
                if (pixelStride == 4 && rowPadding >= 0 && buffer.remaining() >= rowStride * (imgH - 1) + imgW * 4) {
                    int strideWidth = imgW + Math.max(0, rowPadding / 4);
                    if (strideWidth == imgW || buffer.remaining() >= strideWidth * imgH * 4) {
                        Bitmap fullBitmap = Bitmap.createBitmap(strideWidth, imgH, Bitmap.Config.ARGB_8888);
                        fullBitmap.copyPixelsFromBuffer(buffer);
                        if (strideWidth == imgW) {
                            cropped = fullBitmap;
                        } else {
                            cropped = Bitmap.createBitmap(fullBitmap, 0, 0, imgW, imgH);
                            fullBitmap.recycle();
                        }
                    } else {
                        byte[] packed = new byte[imgW * imgH * 4];
                        byte[] rowBuf = new byte[rowStride];
                        int tightRowBytes = imgW * 4;
                        for (int y = 0; y < imgH; y++) {
                            int rowStart = y * rowStride;
                            if (rowStart >= buffer.limit()) break;
                            buffer.position(rowStart);
                            int avail = Math.min(rowStride, buffer.remaining());
                            buffer.get(rowBuf, 0, avail);
                            System.arraycopy(rowBuf, 0, packed, y * tightRowBytes, Math.min(avail, tightRowBytes));
                        }
                        cropped = Bitmap.createBitmap(imgW, imgH, Bitmap.Config.ARGB_8888);
                        cropped.copyPixelsFromBuffer(ByteBuffer.wrap(packed));
                    }
                } else {
                    byte[] packed = new byte[imgW * imgH * 4];
                    byte[] rowBuf = new byte[rowStride];
                    int tightRowBytes = imgW * 4;
                    for (int y = 0; y < imgH; y++) {
                        int rowStart = y * rowStride;
                        if (rowStart >= buffer.limit()) break;
                        buffer.position(rowStart);
                        int avail = Math.min(rowStride, buffer.remaining());
                        buffer.get(rowBuf, 0, avail);
                        int dstOff = y * tightRowBytes;
                        if (pixelStride == 4) {
                            System.arraycopy(rowBuf, 0, packed, dstOff, Math.min(avail, tightRowBytes));
                        } else {
                            for (int x = 0; x < imgW; x++) {
                                int s = x * pixelStride;
                                int d = dstOff + x * 4;
                                if (s + 3 < avail) {
                                    packed[d] = rowBuf[s];
                                    packed[d + 1] = rowBuf[s + 1];
                                    packed[d + 2] = rowBuf[s + 2];
                                    packed[d + 3] = rowBuf[s + 3];
                                }
                            }
                        }
                    }
                    cropped = Bitmap.createBitmap(imgW, imgH, Bitmap.Config.ARGB_8888);
                    cropped.copyPixelsFromBuffer(ByteBuffer.wrap(packed));
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                cropped.compress(Bitmap.CompressFormat.JPEG, 55, baos);
                cropped.recycle();
                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                consecutiveFrameErrors = 0;
                lastFrameB64 = b64;
                lastFrameW = imgW;
                lastFrameH = imgH;
                FrameListener listener = frameListener;
                if (listener != null) {
                    final int outW = imgW;
                    final int outH = imgH;
                    mainHandler.post(() -> listener.onFrame(b64, outW, outH));
                }
            } catch (Throwable frameErr) {
                consecutiveFrameErrors += 1;
                if (consecutiveFrameErrors >= 20 && !notifiedError) {
                    final String errName = frameErr.getClass().getSimpleName();
                    mainHandler.post(() -> failAndStop("Screen फ्रेम तयार गर्न सकिएन (" + errName + ")। कृपया 'Entire screen' छान्नुहोस्।"));
                }
            } finally {
                if (image != null) {
                    try { image.close(); } catch (Throwable ignored) {}
                }
            }
        }, captureHandler);

        if (virtualDisplay == null) {
            virtualDisplay = mediaProjection.createVirtualDisplay(
                "GChautariScreenShare",
                readerW,
                readerH,
                densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                new VirtualDisplay.Callback() {
                    @Override
                    public void onStopped() {
                        mainHandler.post(() -> stopSelf());
                    }
                },
                captureHandler
            );
        } else {
            virtualDisplay.setSurface(imageReader.getSurface());
            virtualDisplay.resize(readerW, readerH, densityDpi);
        }
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (!running || mediaProjection == null || captureHandler == null) return;
        final int oldW = targetWidth;
        final int oldH = targetHeight;
        computeCaptureDimensions();
        if (targetWidth != oldW || targetHeight != oldH) {
            captureHandler.post(() -> {
                if (!running || mediaProjection == null) return;
                try {
                    if (virtualDisplay != null) virtualDisplay.setSurface(null);
                    if (imageReader != null) imageReader.close();
                    imageReader = null;
                    attachReaderAndVirtualDisplay();
                } catch (Throwable ignored) {
                }
            });
        }
    }

    private void beginProjection(int resultCode, Intent resultData) {
        cleanupProjection();
        try {
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                failAndStop("यो डिभाइसमा Screen Share उपलब्ध छैन।");
                return;
            }
            mediaProjection = mpm.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) {
                failAndStop("Screen Share अनुमति सत्र सुरु हुन सकेन। फेरि प्रयास गर्नुहोस्।");
                return;
            }

            computeCaptureDimensions();

            captureThread = new HandlerThread("GChautariScreenCap");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());

            mediaProjection.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    mainHandler.post(() -> stopSelf());
                }
            }, captureHandler);

            running = true;
            attachReaderAndVirtualDisplay();

            FrameListener startedListener = frameListener;
            if (startedListener != null) {
                final int sw = targetWidth;
                final int sh = targetHeight;
                mainHandler.post(() -> startedListener.onStarted(sw, sh));
            }

            keepaliveRunnable = new Runnable() {
                @Override
                public void run() {
                    if (!running) return;
                    long now = System.currentTimeMillis();
                    String cached = lastFrameB64;
                    if (cached != null && now - lastEmitAt >= 650L) {
                        lastEmitAt = now;
                        FrameListener listener = frameListener;
                        final int cw = lastFrameW;
                        final int ch = lastFrameH;
                        if (listener != null) {
                            mainHandler.post(() -> listener.onFrame(cached, cw, ch));
                        }
                    }
                    if (captureHandler != null && running) {
                        captureHandler.postDelayed(this, 650L);
                    }
                }
            };
            captureHandler.postDelayed(keepaliveRunnable, 650L);
        } catch (Throwable t) {
            running = false;
            String reason = t.getClass().getSimpleName();
            String msg = t.getMessage();
            String extra = (msg != null && !msg.trim().isEmpty()) ? ": " + msg.trim().substring(0, Math.min(80, msg.trim().length())) : "";
            failAndStop("Screen share सुरु गर्न सकिएन (" + reason + extra + ")। कृपया 'Entire screen' छानेर फेरि प्रयास गर्नुहोस्।");
        }
    }

    private void cleanupProjection() {
        running = false;
        projectionForegroundReady = false;
        lastFrameB64 = null;
        try { if (captureHandler != null && keepaliveRunnable != null) captureHandler.removeCallbacks(keepaliveRunnable); } catch (Throwable ignored) {}
        keepaliveRunnable = null;
        try { if (virtualDisplay != null) virtualDisplay.release(); } catch (Throwable ignored) {}
        virtualDisplay = null;
        try { if (imageReader != null) imageReader.close(); } catch (Throwable ignored) {}
        imageReader = null;
        try { if (mediaProjection != null) mediaProjection.stop(); } catch (Throwable ignored) {}
        mediaProjection = null;
        try { if (captureThread != null) captureThread.quitSafely(); } catch (Throwable ignored) {}
        captureThread = null;
        captureHandler = null;
    }

    @Override
    public void onDestroy() {
        boolean wasProjectionOnly = projectionOnlyMode;
        projectionOnlyMode = false;
        cleanupProjection();
        try {
            if (Build.VERSION.SDK_INT >= 24) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {
        }
        if (!wasProjectionOnly) {
            FrameListener listener = frameListener;
            if (listener != null && !notifiedError) {
                mainHandler.post(listener::onStopped);
            }
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

const remoteHelpOverlayServiceCode = `package ${pkgName};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import java.lang.ref.WeakReference;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public class RemoteHelpOverlayService extends Service {
    public interface StopListener {
        void onRemoteHelpStopped();
    }

    public static final AtomicBoolean ACTIVE = new AtomicBoolean(false);
    public static volatile String currentPeerName = "";
    private static volatile StopListener stopListener;
    private static WeakReference<RemoteHelpOverlayService> instanceRef = new WeakReference<>(null);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private static final String CHANNEL_ID = "remote_help_channel";
    private static final int NOTIFICATION_ID = 4402;
    public static final String ACTION_STOP = "${pkgName}.ACTION_STOP_REMOTE_HELP";

    private WindowManager windowManager;
    private View overlayView;
    private WindowManager.LayoutParams overlayParams;
    private View pointerOverlayView;
    private Runnable pointerRemoveTask;

    public static void setStopListener(StopListener listener) {
        stopListener = listener;
    }

    public static void startSession(Context context, String peerName) {
        ACTIVE.set(true);
        currentPeerName = peerName != null ? peerName : "";
        if (context == null) return;
        try {
            Intent intent = new Intent(context, RemoteHelpOverlayService.class);
            intent.putExtra("peerName", currentPeerName);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Throwable ignored) {
        }
    }

    public static void stopSession(Context context, boolean notifyWeb) {
        ACTIVE.set(false);
        currentPeerName = "";
        if (notifyWeb && stopListener != null) {
            MAIN.post(() -> {
                try {
                    if (stopListener != null) stopListener.onRemoteHelpStopped();
                } catch (Throwable ignored) {
                }
            });
        }
        if (context != null) {
            try {
                context.stopService(new Intent(context, RemoteHelpOverlayService.class));
            } catch (Throwable ignored) {
            }
        }
    }

    public static void showPointerHint(Context context, final String jsonStr) {
        if (!ACTIVE.get() || context == null || jsonStr == null) return;
        MAIN.post(() -> {
            RemoteHelpOverlayService svc = instanceRef.get();
            if (svc != null) {
                svc.renderPointerHintInternal(jsonStr);
            }
        });
    }

    private int dp(float val) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, val, getResources().getDisplayMetrics()));
    }

    private int[] getScreenSize() {
        try {
            WindowManager wm = windowManager != null ? windowManager : (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                if (Build.VERSION.SDK_INT >= 30) {
                    Rect b = wm.getMaximumWindowMetrics().getBounds();
                    if (b.width() > 0 && b.height() > 0) return new int[]{ b.width(), b.height() };
                } else if (wm.getDefaultDisplay() != null) {
                    DisplayMetrics dm = new DisplayMetrics();
                    wm.getDefaultDisplay().getRealMetrics(dm);
                    if (dm.widthPixels > 0 && dm.heightPixels > 0) return new int[]{ dm.widthPixels, dm.heightPixels };
                }
            }
        } catch (Throwable ignored) {
        }
        return new int[]{ 1080, 1920 };
    }

    private void removePointerOverlay() {
        try {
            if (pointerRemoveTask != null) MAIN.removeCallbacks(pointerRemoveTask);
        } catch (Throwable ignored) {}
        pointerRemoveTask = null;
        try {
            if (windowManager != null && pointerOverlayView != null) {
                windowManager.removeView(pointerOverlayView);
            }
        } catch (Throwable ignored) {}
        pointerOverlayView = null;
    }

    private void renderPointerHintInternal(String jsonStr) {
        try {
            if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return;
            if (windowManager == null) windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (windowManager == null) return;

            JSONObject obj = new JSONObject(jsonStr);
            String action = obj.optString("action", "tap");
            int[] screen = getScreenSize();
            float nx = (float) obj.optDouble("x", obj.optDouble("x1", 0.5));
            float ny = (float) obj.optDouble("y", obj.optDouble("y1", 0.5));
            nx = Math.max(0.03f, Math.min(0.97f, nx));
            ny = Math.max(0.05f, Math.min(0.95f, ny));

            String label = "👆 यहाँ थिच्नुहोस्";
            if ("swipe".equals(action)) {
                double dx = obj.optDouble("x2", nx) - obj.optDouble("x1", nx);
                double dy = obj.optDouble("y2", ny) - obj.optDouble("y1", ny);
                if (Math.abs(dy) >= Math.abs(dx)) {
                    label = dy < 0 ? "👆 माथि सार्नुहोस्" : "👇 तल सार्नुहोस्";
                } else {
                    label = dx < 0 ? "👈 बायाँ सार्नुहोस्" : "👉 दायाँ सार्नुहोस्";
                }
            } else if ("back".equals(action)) {
                nx = 0.25f;
                ny = 0.88f;
                label = "◀ Back थिच्नुहोस्";
            } else if ("home".equals(action)) {
                nx = 0.5f;
                ny = 0.88f;
                label = "🏠 Home जानुहोस्";
            } else if ("recents".equals(action)) {
                nx = 0.75f;
                ny = 0.88f;
                label = "▢ Recent खोल्नुहोस्";
            }

            removePointerOverlay();

            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setGravity(Gravity.CENTER_HORIZONTAL);

            View ring = new View(this);
            GradientDrawable ringBg = new GradientDrawable();
            ringBg.setShape(GradientDrawable.OVAL);
            ringBg.setColor(Color.parseColor("#5510B981"));
            ringBg.setStroke(dp(3), Color.parseColor("#34D399"));
            ring.setBackground(ringBg);
            box.addView(ring, new LinearLayout.LayoutParams(dp(44), dp(44)));

            TextView badge = new TextView(this);
            badge.setText(label);
            badge.setTextColor(Color.WHITE);
            badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            badge.setPadding(dp(10), dp(4), dp(10), dp(4));
            GradientDrawable badgeBg = new GradientDrawable();
            badgeBg.setColor(Color.parseColor("#E60F172A"));
            badgeBg.setCornerRadius(dp(16));
            badgeBg.setStroke(dp(1), Color.parseColor("#34D399"));
            badge.setBackground(badgeBg);
            LinearLayout.LayoutParams bParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            bParams.topMargin = dp(4);
            box.addView(badge, bParams);

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams p = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            p.gravity = Gravity.TOP | Gravity.START;
            p.x = Math.max(0, Math.round(nx * screen[0]) - dp(55));
            p.y = Math.max(0, Math.round(ny * screen[1]) - dp(22));

            windowManager.addView(box, p);
            pointerOverlayView = box;
            pointerRemoveTask = this::removePointerOverlay;
            MAIN.postDelayed(pointerRemoveTask, 1800L);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instanceRef = new WeakReference<>(this);
        ensureChannel();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Remote Help Control", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Emergency Stop for active Remote Help session");
        nm.createNotificationChannel(ch);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        instanceRef = new WeakReference<>(this);
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSession(getApplicationContext(), true);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && intent.hasExtra("peerName")) {
            currentPeerName = intent.getStringExtra("peerName");
        }
        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Throwable t) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, notification);
            } catch (Throwable ignored) {
            }
        }
        showFloatingStopPill();
        return START_NOT_STICKY;
    }

    private Notification buildNotification() {
        Intent stopIntent = new Intent(this, RemoteHelpOverlayService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 201, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, 202, openIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String who = (currentPeerName != null && !currentPeerName.isEmpty()) ? currentPeerName : "साथी";
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_chautari)
            .setContentTitle("Remote Help सक्रिय छ")
            .setContentText(who + " ले मद्दत गर्दै हुनुहुन्छ — रोक्न ट्याप गर्नुहोस्।")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(openPi)
            .addAction(0, "रोक्नुहोस् / Stop", stopPi)
            .build();
    }

    private void showFloatingStopPill() {
        if (overlayView != null) return;
        try {
            if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return;
            windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (windowManager == null) return;

            TextView pill = new TextView(this);
            pill.setText("🛑 Remote रोक्नुहोस्");
            pill.setTextColor(Color.WHITE);
            pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            int padH = dp(12);
            int padV = dp(7);
            pill.setPadding(padH, padV, padH, padV);

            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#E11D48"));
            bg.setCornerRadius(dp(24));
            bg.setStroke(dp(1.5f), Color.parseColor("#FDA4AF"));
            pill.setBackground(bg);
            pill.setElevation(12f);

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            overlayParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            overlayParams.gravity = Gravity.TOP | Gravity.END;
            overlayParams.x = 24;
            overlayParams.y = 140;

            pill.setOnTouchListener(new View.OnTouchListener() {
                private int startX, startY;
                private float touchX, touchY;
                private boolean moved;

                @Override
                public boolean onTouch(View v, MotionEvent event) {
                    switch (event.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            startX = overlayParams.x;
                            startY = overlayParams.y;
                            touchX = event.getRawX();
                            touchY = event.getRawY();
                            moved = false;
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            int dx = (int) (touchX - event.getRawX());
                            int dy = (int) (event.getRawY() - touchY);
                            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) moved = true;
                            overlayParams.x = Math.max(0, startX + dx);
                            overlayParams.y = Math.max(0, startY + dy);
                            try { windowManager.updateViewLayout(v, overlayParams); } catch (Throwable ignored) {}
                            return true;
                        case MotionEvent.ACTION_UP:
                            if (!moved) {
                                stopSession(getApplicationContext(), true);
                                stopSelf();
                            }
                            return true;
                    }
                    return false;
                }
            });

            windowManager.addView(pill, overlayParams);
            overlayView = pill;
        } catch (Throwable ignored) {
            overlayView = null;
        }
    }

    @Override
    public void onDestroy() {
        removePointerOverlay();
        instanceRef.clear();
        try {
            if (windowManager != null && overlayView != null) {
                windowManager.removeView(overlayView);
            }
        } catch (Throwable ignored) {
        }
        overlayView = null;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID);
        } catch (Throwable ignored) {
        }
        try {
            if (Build.VERSION.SDK_INT >= 24) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

const telecomCallManagerCode = `package ${pkgName};

import android.annotation.SuppressLint;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.telecom.PhoneAccount;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.telecom.VideoProfile;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public final class TelecomCallManager {
    public interface Listener {
        void onTelecomAnswer(String callId, String chatId, String peerUid, String callerName, String mode);
        void onTelecomDisconnect(String callId, String chatId, String peerUid, boolean isReject);
        void onTelecomHoldChanged(String callId, boolean held);
        void onTelecomAudioRoute(String route);
    }

    private static final String ACCOUNT_ID = "gchautari_self_managed_voip";
    private static final Map<String, GChautariCallConnection> ACTIVE_CONNECTIONS = new ConcurrentHashMap<>();
    private static volatile Listener listener = null;

    private TelecomCallManager() {}

    public static boolean isSupported() {
        return Build.VERSION.SDK_INT >= 26;
    }

    public static void setListener(Listener nextListener) {
        listener = nextListener;
    }

    public static PhoneAccountHandle getAccountHandle(Context context) {
        return new PhoneAccountHandle(
            new ComponentName(context.getApplicationContext(), GChautariConnectionService.class),
            ACCOUNT_ID
        );
    }

    public static void registerPhoneAccount(Context context) {
        if (context == null || Build.VERSION.SDK_INT < 26) return;
        try {
            Context appCtx = context.getApplicationContext();
            TelecomManager tm = (TelecomManager) appCtx.getSystemService(Context.TELECOM_SERVICE);
            if (tm == null) return;
            PhoneAccountHandle handle = getAccountHandle(appCtx);
            int caps = PhoneAccount.CAPABILITY_SELF_MANAGED | PhoneAccount.CAPABILITY_SUPPORTS_VIDEO_CALLING;
            PhoneAccount account = PhoneAccount.builder(handle, "G CHAUTARI")
                .setCapabilities(caps)
                .setSupportedUriSchemes(Arrays.asList("sip", "tel"))
                .setShortDescription("G CHAUTARI सुरक्षित कल")
                .build();
            tm.registerPhoneAccount(account);
        } catch (Throwable ignored) {
        }
    }

    public static boolean reportIncomingCall(
        Context context,
        String callId,
        String chatId,
        String peerUid,
        String callerName,
        String mode
    ) {
        if (context == null || Build.VERSION.SDK_INT < 26) return false;
        String cleanId = callId != null ? callId.trim() : "";
        if (cleanId.isEmpty() || ACTIVE_CONNECTIONS.containsKey(cleanId)) return false;
        try {
            Context appCtx = context.getApplicationContext();
            TelecomManager tm = (TelecomManager) appCtx.getSystemService(Context.TELECOM_SERVICE);
            if (tm == null) return false;
            registerPhoneAccount(appCtx);
            PhoneAccountHandle handle = getAccountHandle(appCtx);
            Bundle extras = new Bundle();
            extras.putString("callId", cleanId);
            extras.putString("chatId", chatId != null ? chatId.trim() : "");
            extras.putString("peerUid", peerUid != null ? peerUid.trim() : "");
            extras.putString("callerName", callerName != null ? callerName.trim() : "साथी");
            boolean isVideo = "video".equalsIgnoreCase(mode);
            extras.putString("mode", isVideo ? "video" : "audio");
            extras.putInt(
                TelecomManager.EXTRA_INCOMING_VIDEO_STATE,
                isVideo ? VideoProfile.STATE_BIDIRECTIONAL : VideoProfile.STATE_AUDIO_ONLY
            );
            String addrId = (peerUid != null && !peerUid.trim().isEmpty()) ? peerUid.trim() : cleanId;
            extras.putParcelable(TelecomManager.EXTRA_INCOMING_CALL_ADDRESS, Uri.fromParts("sip", addrId, null));
            tm.addNewIncomingCall(handle, extras);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @SuppressLint("MissingPermission")
    public static boolean reportOutgoingCall(
        Context context,
        String callId,
        String chatId,
        String peerUid,
        String peerName,
        String mode
    ) {
        if (context == null || Build.VERSION.SDK_INT < 26) return false;
        String cleanId = callId != null ? callId.trim() : "";
        if (cleanId.isEmpty() || ACTIVE_CONNECTIONS.containsKey(cleanId)) return false;
        try {
            Context appCtx = context.getApplicationContext();
            TelecomManager tm = (TelecomManager) appCtx.getSystemService(Context.TELECOM_SERVICE);
            if (tm == null) return false;
            registerPhoneAccount(appCtx);
            PhoneAccountHandle handle = getAccountHandle(appCtx);
            Bundle callExtras = new Bundle();
            callExtras.putString("callId", cleanId);
            callExtras.putString("chatId", chatId != null ? chatId.trim() : "");
            callExtras.putString("peerUid", peerUid != null ? peerUid.trim() : "");
            callExtras.putString("callerName", peerName != null ? peerName.trim() : "साथी");
            boolean isVideo = "video".equalsIgnoreCase(mode);
            callExtras.putString("mode", isVideo ? "video" : "audio");

            Bundle extras = new Bundle();
            extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle);
            extras.putBundle(TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS, callExtras);
            extras.putInt(
                TelecomManager.EXTRA_START_CALL_WITH_VIDEO_STATE,
                isVideo ? VideoProfile.STATE_BIDIRECTIONAL : VideoProfile.STATE_AUDIO_ONLY
            );
            String addrId = (peerUid != null && !peerUid.trim().isEmpty()) ? peerUid.trim() : cleanId;
            tm.placeCall(Uri.fromParts("sip", addrId, null), extras);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    static void registerConnection(String callId, GChautariCallConnection conn) {
        if (callId != null && !callId.trim().isEmpty() && conn != null) {
            ACTIVE_CONNECTIONS.put(callId.trim(), conn);
        }
    }

    static void unregisterConnection(String callId) {
        if (callId != null && !callId.trim().isEmpty()) {
            ACTIVE_CONNECTIONS.remove(callId.trim());
        }
    }

    public static void markAnswered(String callId) {
        setCallActive(callId);
    }

    public static void setCallActive(String callId) {
        if (callId == null || callId.trim().isEmpty() || Build.VERSION.SDK_INT < 26) return;
        GChautariCallConnection conn = ACTIVE_CONNECTIONS.get(callId.trim());
        if (conn != null) {
            try {
                conn.markActiveSafe();
            } catch (Throwable ignored) {
            }
        }
    }

    public static void endCall(String callId) {
        if (callId == null || callId.trim().isEmpty() || Build.VERSION.SDK_INT < 26) return;
        GChautariCallConnection conn = ACTIVE_CONNECTIONS.remove(callId.trim());
        if (conn != null) {
            try {
                conn.disconnectLocallySafe();
            } catch (Throwable ignored) {
            }
        }
    }

    public static void requestAudioRoute(String route) {
        if (route == null || route.trim().isEmpty() || Build.VERSION.SDK_INT < 26) return;
        for (GChautariCallConnection conn : new ArrayList<>(ACTIVE_CONNECTIONS.values())) {
            if (conn != null) {
                try {
                    conn.applyRequestedAudioRoute(route.trim().toLowerCase());
                } catch (Throwable ignored) {
                }
            }
        }
    }

    public static void endAllActiveCalls() {
        if (Build.VERSION.SDK_INT < 26) return;
        for (GChautariCallConnection conn : new ArrayList<>(ACTIVE_CONNECTIONS.values())) {
            if (conn != null) {
                try {
                    conn.disconnectLocallySafe();
                } catch (Throwable ignored) {
                }
            }
        }
        ACTIVE_CONNECTIONS.clear();
    }

    static void notifyAnswer(String callId, String chatId, String peerUid, String callerName, String mode) {
        Listener current = listener;
        if (current != null) {
            try {
                current.onTelecomAnswer(callId, chatId, peerUid, callerName, mode);
            } catch (Throwable ignored) {
            }
        }
    }

    static void notifyDisconnect(String callId, String chatId, String peerUid, boolean isReject) {
        Listener current = listener;
        if (current != null) {
            try {
                current.onTelecomDisconnect(callId, chatId, peerUid, isReject);
            } catch (Throwable ignored) {
            }
        }
    }

    static void notifyHoldChanged(String callId, boolean held) {
        Listener current = listener;
        if (current != null) {
            try {
                current.onTelecomHoldChanged(callId, held);
            } catch (Throwable ignored) {
            }
        }
    }

    static void notifyAudioRoute(String route) {
        Listener current = listener;
        if (current != null) {
            try {
                current.onTelecomAudioRoute(route);
            } catch (Throwable ignored) {
            }
        }
    }
}
`;

const gchautariCallConnectionCode = `package ${pkgName};

import android.annotation.TargetApi;
import android.content.Context;
import android.os.Build;
import android.telecom.CallAudioState;
import android.telecom.Connection;
import android.telecom.DisconnectCause;
import android.telecom.VideoProfile;
import java.util.concurrent.atomic.AtomicBoolean;

@TargetApi(Build.VERSION_CODES.O)
public class GChautariCallConnection extends Connection {
    private final Context appContext;
    private final String callId;
    private final String chatId;
    private final String peerUid;
    private final String callerName;
    private final String mode;
    private final AtomicBoolean cleanedUp = new AtomicBoolean(false);

    public GChautariCallConnection(
        Context context,
        String callId,
        String chatId,
        String peerUid,
        String callerName,
        String mode
    ) {
        this.appContext = context.getApplicationContext();
        this.callId = callId != null ? callId.trim() : "";
        this.chatId = chatId != null ? chatId.trim() : "";
        this.peerUid = peerUid != null ? peerUid.trim() : "";
        this.callerName = (callerName != null && !callerName.trim().isEmpty()) ? callerName.trim() : "साथी";
        this.mode = "video".equalsIgnoreCase(mode) ? "video" : "audio";
        setConnectionProperties(PROPERTY_SELF_MANAGED);
        setConnectionCapabilities(CAPABILITY_HOLD | CAPABILITY_SUPPORT_HOLD | CAPABILITY_MUTE);
        setAudioModeIsVoip(true);
        setVideoState("video".equals(this.mode) ? VideoProfile.STATE_BIDIRECTIONAL : VideoProfile.STATE_AUDIO_ONLY);
        setCallerDisplayName(this.callerName, android.telecom.TelecomManager.PRESENTATION_ALLOWED);
    }

    public void markActiveSafe() {
        if (!cleanedUp.get()) {
            setActive();
        }
    }

    public void disconnectLocallySafe() {
        if (cleanedUp.compareAndSet(false, true)) {
            TelecomCallManager.unregisterConnection(callId);
            setDisconnected(new DisconnectCause(DisconnectCause.LOCAL));
            destroy();
        }
    }

    @SuppressWarnings("deprecation")
    public void applyRequestedAudioRoute(String route) {
        if (cleanedUp.get() || route == null) return;
        try {
            int targetRoute = CallAudioState.ROUTE_EARPIECE;
            if ("speaker".equals(route)) targetRoute = CallAudioState.ROUTE_SPEAKER;
            else if ("bluetooth".equals(route)) targetRoute = CallAudioState.ROUTE_BLUETOOTH;
            else if ("wired".equals(route)) targetRoute = CallAudioState.ROUTE_WIRED_HEADSET;
            setAudioRoute(targetRoute);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onShowIncomingCallUi() {
        IncomingCallHelper.markTelecomUiPresented(callId);
        IncomingCallHelper.presentIncomingCallUi(appContext, callId, chatId, peerUid, callerName, mode);
    }

    @Override
    public void onAnswer() {
        onAnswer(0);
    }

    @Override
    public void onAnswer(int videoState) {
        if (cleanedUp.get()) return;
        IncomingCallHelper.dismissIncomingCall(appContext, callId, false);
        setActive();
        TelecomCallManager.notifyAnswer(callId, chatId, peerUid, callerName, mode);
    }

    @Override
    public void onReject() {
        if (cleanedUp.compareAndSet(false, true)) {
            TelecomCallManager.unregisterConnection(callId);
            setDisconnected(new DisconnectCause(DisconnectCause.REJECTED));
            destroy();
            CallActionReceiver.handleDecline(appContext, callId, chatId, peerUid);
            TelecomCallManager.notifyDisconnect(callId, chatId, peerUid, true);
        }
    }

    @Override
    public void onDisconnect() {
        if (cleanedUp.compareAndSet(false, true)) {
            TelecomCallManager.unregisterConnection(callId);
            setDisconnected(new DisconnectCause(DisconnectCause.LOCAL));
            destroy();
            IncomingCallHelper.dismissIncomingCall(appContext, callId, true);
            TelecomCallManager.notifyDisconnect(callId, chatId, peerUid, false);
        }
    }

    @Override
    public void onAbort() {
        if (cleanedUp.compareAndSet(false, true)) {
            TelecomCallManager.unregisterConnection(callId);
            setDisconnected(new DisconnectCause(DisconnectCause.CANCELED));
            destroy();
            IncomingCallHelper.dismissIncomingCall(appContext, callId, true);
            TelecomCallManager.notifyDisconnect(callId, chatId, peerUid, false);
        }
    }

    @Override
    public void onSilence() {
        IncomingCallHelper.stopRingingOnly();
    }

    @Override
    public void onHold() {
        setOnHold();
        TelecomCallManager.notifyHoldChanged(callId, true);
    }

    @Override
    public void onUnhold() {
        setActive();
        TelecomCallManager.notifyHoldChanged(callId, false);
    }

    @Override
    public void onCallAudioStateChanged(CallAudioState state) {
        if (state == null) return;
        int route = state.getRoute();
        if (route == CallAudioState.ROUTE_BLUETOOTH) {
            TelecomCallManager.notifyAudioRoute("bluetooth");
        } else if (route == CallAudioState.ROUTE_SPEAKER) {
            TelecomCallManager.notifyAudioRoute("speaker");
        } else if (route == CallAudioState.ROUTE_WIRED_HEADSET) {
            TelecomCallManager.notifyAudioRoute("wired");
        } else if (route == CallAudioState.ROUTE_EARPIECE) {
            TelecomCallManager.notifyAudioRoute("earpiece");
        }
    }
}
`;

const gchautariConnectionServiceCode = `package ${pkgName};

import android.annotation.TargetApi;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.telecom.Connection;
import android.telecom.ConnectionRequest;
import android.telecom.ConnectionService;
import android.telecom.DisconnectCause;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;

@TargetApi(Build.VERSION_CODES.O)
public class GChautariConnectionService extends ConnectionService {
    private static String safeStr(Bundle bundle, String key) {
        if (bundle == null) return "";
        String value = bundle.getString(key, "");
        return value != null ? value.trim() : "";
    }

    @Override
    public Connection onCreateIncomingConnection(
        PhoneAccountHandle connectionManagerPhoneAccount,
        ConnectionRequest request
    ) {
        Bundle extras = request != null ? request.getExtras() : null;
        String callId = safeStr(extras, "callId");
        String chatId = safeStr(extras, "chatId");
        String peerUid = safeStr(extras, "peerUid");
        String callerName = safeStr(extras, "callerName");
        String mode = safeStr(extras, "mode");
        GChautariCallConnection conn = new GChautariCallConnection(
            getApplicationContext(),
            callId,
            chatId,
            peerUid,
            callerName,
            mode
        );
        if (request != null && request.getAddress() != null) {
            conn.setAddress(request.getAddress(), TelecomManager.PRESENTATION_ALLOWED);
        } else if (!peerUid.isEmpty()) {
            conn.setAddress(Uri.fromParts("sip", peerUid, null), TelecomManager.PRESENTATION_ALLOWED);
        }
        conn.setRinging();
        TelecomCallManager.registerConnection(callId, conn);
        return conn;
    }

    @Override
    public void onCreateIncomingConnectionFailed(
        PhoneAccountHandle connectionManagerPhoneAccount,
        ConnectionRequest request
    ) {
        Bundle extras = request != null ? request.getExtras() : null;
        String callId = safeStr(extras, "callId");
        String chatId = safeStr(extras, "chatId");
        String peerUid = safeStr(extras, "peerUid");
        String callerName = safeStr(extras, "callerName");
        String mode = safeStr(extras, "mode");
        IncomingCallHelper.markTelecomUiPresented(callId);
        if (!callId.isEmpty() && !IncomingCallHelper.isCallEnded(getApplicationContext(), callId)) {
            IncomingCallHelper.presentIncomingCallUi(getApplicationContext(), callId, chatId, peerUid, callerName, mode);
        }
    }

    @Override
    public Connection onCreateOutgoingConnection(
        PhoneAccountHandle connectionManagerPhoneAccount,
        ConnectionRequest request
    ) {
        Bundle extras = request != null ? request.getExtras() : null;
        Bundle callExtras = extras != null ? extras.getBundle(TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS) : null;
        if (callExtras == null) callExtras = extras;
        String callId = safeStr(callExtras, "callId");
        String chatId = safeStr(callExtras, "chatId");
        String peerUid = safeStr(callExtras, "peerUid");
        String callerName = safeStr(callExtras, "callerName");
        String mode = safeStr(callExtras, "mode");
        GChautariCallConnection conn = new GChautariCallConnection(
            getApplicationContext(),
            callId,
            chatId,
            peerUid,
            callerName,
            mode
        );
        if (request != null && request.getAddress() != null) {
            conn.setAddress(request.getAddress(), TelecomManager.PRESENTATION_ALLOWED);
        }
        conn.setDialing();
        TelecomCallManager.registerConnection(callId, conn);
        return conn;
    }

    @Override
    public void onCreateOutgoingConnectionFailed(
        PhoneAccountHandle connectionManagerPhoneAccount,
        ConnectionRequest request
    ) {
        // Fallback WebRTC/CallAudioController session continues seamlessly
    }
}
`;

fs.writeFileSync(path.join(mainActivityDir, 'SafePushNotificationsPlugin.java'), safePushPluginCode);
fs.writeFileSync(path.join(mainActivityDir, 'TelecomCallManager.java'), telecomCallManagerCode);
fs.writeFileSync(path.join(mainActivityDir, 'GChautariCallConnection.java'), gchautariCallConnectionCode);
fs.writeFileSync(path.join(mainActivityDir, 'GChautariConnectionService.java'), gchautariConnectionServiceCode);
fs.writeFileSync(path.join(mainActivityDir, 'IncomingCallHelper.java'), incomingCallHelperCode);
fs.writeFileSync(path.join(mainActivityDir, 'IncomingCallActivity.java'), incomingCallActivityCode);
fs.writeFileSync(path.join(mainActivityDir, 'CallActionReceiver.java'), callActionReceiverCode);
fs.writeFileSync(path.join(mainActivityDir, 'CallForegroundService.java'), callForegroundServiceCode);
fs.writeFileSync(path.join(mainActivityDir, 'CallAudioController.java'), callAudioControllerCode);
fs.writeFileSync(path.join(mainActivityDir, 'GChautariMessagingService.java'), messagingServiceCode);
fs.writeFileSync(path.join(mainActivityDir, 'AppUpdater.java'), appUpdaterCode);
fs.writeFileSync(path.join(mainActivityDir, 'AppUpdateReceiver.java'), appUpdateReceiverCode);
fs.writeFileSync(path.join(mainActivityDir, 'ScreenCaptureService.java'), screenCaptureServiceCode);
fs.writeFileSync(path.join(mainActivityDir, 'RemoteHelpOverlayService.java'), remoteHelpOverlayServiceCode);

const nativeCallActivityCode = `package ${pkgName};

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.Rational;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;
import org.webrtc.AudioSource;
import org.webrtc.AudioTrack;
import org.webrtc.Camera1Enumerator;
import org.webrtc.Camera2Enumerator;
import org.webrtc.CameraVideoCapturer;
import org.webrtc.DataChannel;
import org.webrtc.DefaultVideoDecoderFactory;
import org.webrtc.DefaultVideoEncoderFactory;
import org.webrtc.EglBase;
import org.webrtc.IceCandidate;
import org.webrtc.MediaConstraints;
import org.webrtc.MediaStream;
import org.webrtc.MediaStreamTrack;
import org.webrtc.PeerConnection;
import org.webrtc.PeerConnectionFactory;
import org.webrtc.RendererCommon;
import org.webrtc.RTCStats;
import org.webrtc.RTCStatsCollectorCallback;
import org.webrtc.RTCStatsReport;
import org.webrtc.RtpParameters;
import org.webrtc.RtpReceiver;
import org.webrtc.RtpSender;
import org.webrtc.RtpTransceiver;
import org.webrtc.ScreenCapturerAndroid;
import org.webrtc.SdpObserver;
import org.webrtc.SessionDescription;
import org.webrtc.SurfaceTextureHelper;
import org.webrtc.SurfaceViewRenderer;
import org.webrtc.VideoCapturer;
import org.webrtc.VideoSource;
import org.webrtc.VideoTrack;
import org.webrtc.audio.AudioDeviceModule;
import org.webrtc.audio.JavaAudioDeviceModule;

public class NativeCallActivity extends AppCompatActivity {
    public static final String EXTRA_CONFIG_JSON = "configJson";
    private static final int PERM_REQUEST_CODE = 5101;
    private static final int CAM_PERM_REQUEST_CODE = 5102;
    private static final int BT_PERM_REQUEST_CODE = 5103;
    private static final String STREAM_ID = "gchautari-native-stream";
    private static final int VIDEO_INIT_BITRATE_BPS = 280_000;
    private static final int VIDEO_GOOD_BITRATE_BPS = 1_100_000;
    private static final int VIDEO_FAIR_BITRATE_BPS = 450_000;
    private static final int VIDEO_POOR_BITRATE_BPS = 180_000;
    private static final int AUDIO_BITRATE_BPS = 32_000;
    private static final int AUDIO_FAIR_BITRATE_BPS = 22_000;
    private static final int AUDIO_POOR_BITRATE_BPS = 16_000;
    private static final int AUDIO_MIN_BITRATE_BPS = 10_000;
    private static final int SCREEN_MAX_EDGE_PX = 960;
    private static final int SCREEN_FPS = 18;

    private static volatile NativeCallActivity activeInstance = null;
    private static volatile String activeCallIdStatic = "";
    private static final ConcurrentLinkedQueue<String> pendingSignals = new ConcurrentLinkedQueue<>();
    private static volatile boolean webRtcInitialized = false;

    public static boolean isCallActive() {
        return activeInstance != null && !activeCallIdStatic.isEmpty() && !activeInstance.isFinishing();
    }

    public static void bringToFront(Context ctx) {
        if (ctx == null) return;
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            try {
                Intent i = new Intent(ctx, NativeCallActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                ctx.startActivity(i);
            } catch (Throwable ignored) {}
        }
    }

    public static void setMutedFromJs(boolean nextMuted) {
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            inst.runOnUiThread(() -> {
                inst.muted = nextMuted;
                if (inst.localAudioTrack != null) inst.localAudioTrack.setEnabled(!nextMuted && !inst.localHeld);
                inst.updateControlsUi();
            });
        }
    }

    public static void setHeldFromTelecom(String targetCallId, boolean held) {
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            if (targetCallId != null && !targetCallId.isEmpty() && !targetCallId.equals(inst.callId)) return;
            inst.runOnUiThread(() -> inst.applyLocalHold(held, true));
        }
    }

    public static void deliverCallWaiting(String wCallId, String wChatId, String wPeerUid, String wCallerName, String wMode) {
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            inst.runOnUiThread(() -> inst.showCallWaitingUi(wCallId, wChatId, wPeerUid, wCallerName, wMode));
        }
    }

    public static void clearCallWaiting(String wCallId) {
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            inst.runOnUiThread(() -> inst.hideCallWaitingUi(wCallId));
        }
    }

    public static void deliverSignal(String signalJson) {
        if (signalJson == null || signalJson.trim().isEmpty()) return;
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            inst.runOnUiThread(() -> inst.handleIncomingSignal(signalJson));
        } else {
            if (pendingSignals.size() > 80) pendingSignals.poll();
            pendingSignals.offer(signalJson);
        }
    }

    private interface SfuCallback {
        void onResult(int status, JSONObject data);
    }

    private static final ConcurrentHashMap<String, SfuCallback> pendingSfuCallbacks = new ConcurrentHashMap<>();
    private static final AtomicInteger sfuReqCounter = new AtomicInteger(1);

    public static void deliverSfuResponse(String reqId, int status, String bodyJson) {
        if (reqId == null || reqId.isEmpty()) return;
        SfuCallback cb = pendingSfuCallbacks.remove(reqId);
        if (cb == null) return;
        NativeCallActivity inst = activeInstance;
        JSONObject parsed;
        try {
            parsed = (bodyJson != null && !bodyJson.trim().isEmpty()) ? new JSONObject(bodyJson) : new JSONObject();
        } catch (Throwable ignored) {
            parsed = new JSONObject();
        }
        final JSONObject finalData = parsed;
        if (inst != null && !inst.isFinishing()) {
            inst.runOnUiThread(() -> cb.onResult(status, finalData));
        } else {
            cb.onResult(status, finalData);
        }
    }

    public static void endCallFromJs(String callId) {
        NativeCallActivity inst = activeInstance;
        if (inst != null && !inst.isFinishing()) {
            if (callId == null || callId.isEmpty() || callId.equals(inst.callId)) {
                inst.runOnUiThread(() -> inst.finishCallInternal(false, "js_end"));
            }
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private String myUid = "";
    private String callId = "";
    private String chatId = "";
    private String peerUid = "";
    private String peerName = "साथी";
    private String role = "caller";
    private String mode = "audio";
    private String initialOfferSdp = "";
    private String initialOfferType = "offer";
    private List<PeerConnection.IceServer> iceServers = new ArrayList<>();

    private boolean muted = false;
    private boolean localHeld = false;
    private boolean peerHeld = false;
    private boolean speakerOn = false;
    private boolean cameraOff = false;
    private boolean peerCameraOff = false;
    private boolean frontCamera = true;
    private boolean screenSharing = false;
    private boolean peerScreenSharing = false;
    private boolean connected = false;
    private boolean ending = false;
    private boolean launchingScreenShare = false;
    private boolean peerRinging = false;
    private long connectedAtMs = 0L;
    private int iceRestartAttempts = 0;
    private long lastRecoveryAtMs = 0L;
    private ToneGenerator ringbackTone = null;
    private Runnable ringbackRunnable = null;
    private boolean ringbackRunning = false;
    private ConnectivityManager connectivityManager = null;
    private ConnectivityManager.NetworkCallback networkCallback = null;
    private boolean networkInitialSeen = false;

    private final List<IceCandidate> pendingIceQueue = new ArrayList<>();
    private final List<IceCandidate> outgoingIceBatch = new ArrayList<>();
    private Runnable outgoingIceFlushRunnable = null;
    private Runnable timerRunnable = null;
    private Runnable timeoutRunnable = null;
    private Runnable recoveryRunnable = null;
    private boolean hasRemoteDescription = false;

    private EglBase eglBase;
    private PeerConnectionFactory factory;
    private PeerConnection peerConnection;
    private AudioDeviceModule audioDeviceModule;
    private AudioSource localAudioSource;
    private AudioTrack localAudioTrack;
    private VideoSource localVideoSource;
    private VideoTrack localVideoTrack;
    private VideoTrack remoteVideoTrack;
    private SurfaceTextureHelper cameraTextureHelper;
    private SurfaceTextureHelper screenTextureHelper;
    private CameraVideoCapturer cameraCapturer;
    private VideoCapturer screenCapturer;
    private RtpSender localVideoSender;
    private RtpSender localAudioSender;
    private boolean webrtcStarted = false;
    private boolean offerApplied = false;
    private boolean inPiP = false;

    // Adaptive bitrate & stall watchdog state
    private Runnable statsRunnable = null;
    private String lastQualityLevel = "";
    private int goodQualityStreak = 0;
    private long lastFramesDecoded = -1L;
    private long lastBytesReceived = -1L;
    private long lastPacketsReceived = -1L;
    private long lastPacketsLost = -1L;
    private long lastAudioPacketsReceived = -1L;
    private long lastAudioPacketsLost = -1L;
    private String lastAudioQualityLevel = "";
    private int videoStalledTicks = 0;
    private String liveLatencyBadge = "";

    // Cloudflare Realtime SFU state (serialized mutations via sfuQueue)
    private boolean sfuEnabled = false;
    private boolean sfuActive = false;
    private boolean sfuInitializing = false;
    private String sfuSessionId = "";
    private final List<String> sfuPublishedMids = new ArrayList<>();
    private final List<String> sfuSubscribedKeys = new ArrayList<>();
    private JSONArray sfuPublishedTracksJson = new JSONArray();
    private JSONObject pendingRemoteSfuTracks = null;
    private final ConcurrentLinkedQueue<Runnable> sfuQueue = new ConcurrentLinkedQueue<>();
    private boolean sfuQueueBusy = false;
    private long lastSfuRestartAtMs = 0L;

    // UI elements
    private FrameLayout rootLayout;
    private SurfaceViewRenderer remoteRenderer;
    private FrameLayout localPipCard;
    private SurfaceViewRenderer localRenderer;
    private LinearLayout avatarCenter;
    private TextView avatarInitialText;
    private TextView avatarNameText;
    private TextView avatarStatusText;
    private LinearLayout topBar;
    private TextView topNameText;
    private TextView topStatusText;
    private TextView topBadgeText;
    private LinearLayout bottomBar;
    private View btnMute;
    private View btnSpeaker;
    private View btnCamera;
    private View btnFlip;
    private View btnScreen;
    private View btnHold;
    private View btnHangup;
    private TextView noticeBanner;
    private LinearLayout waitingBanner;
    private TextView waitingTitleText;
    private String waitingCallId = "";
    private String waitingChatId = "";
    private String waitingPeerUid = "";
    private String waitingCallerName = "";
    private String waitingMode = "audio";
    private Runnable hideNoticeRunnable = null;
    private Runnable controlsHideRunnable = null;
    private boolean controlsVisible = true;
    private float pipDragStartX = 0f;
    private float pipDragStartY = 0f;
    private float pipStartMarginX = 0f;
    private float pipStartMarginY = 0f;
    private boolean pipMoved = false;

    private ActivityResultLauncher<Intent> screenCaptureLauncher;
    private Intent pendingScreenIntent = null;
    private int pendingScreenRetries = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON |
            WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD |
            WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        );
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }

        screenCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                launchingScreenShare = false;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null && !ending) {
                    pendingScreenIntent = result.getData();
                    pendingScreenRetries = 0;
                    ScreenCaptureService.startProjectionForegroundOnly(getApplicationContext());
                    scheduleStartScreenCapturer(160L);
                } else {
                    showNotice("Screen share अनुमति रद्द गरियो।");
                }
            }
        );

        parseConfig(getIntent() != null ? getIntent().getStringExtra(EXTRA_CONFIG_JSON) : "");
        if (callId.isEmpty() || peerUid.isEmpty()) {
            finish();
            return;
        }
        activeInstance = this;
        activeCallIdStatic = callId;
        speakerOn = "video".equals(mode);
        cameraOff = !"video".equals(mode);

        buildUi();
        updateControlsUi();
        updatePipParams();

        emitState("starting", "native_ready");
        setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
        CallForegroundService.start(getApplicationContext(), peerName, "video".equals(mode));
        CallAudioController.activate(getApplicationContext(), "video".equals(mode), speakerOn ? "speaker" : "auto");
        registerNetworkChangeCallback();

        if (hasRequiredPermissions()) {
            startWebRtcCall();
            maybeRequestBluetoothPermissionOnce();
        } else {
            List<String> perms = new ArrayList<>();
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                perms.add(Manifest.permission.RECORD_AUDIO);
            }
            if ("video".equals(mode) && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                perms.add(Manifest.permission.CAMERA);
            }
            ActivityCompat.requestPermissions(this, perms.toArray(new String[0]), PERM_REQUEST_CODE);
        }

        // Drain any signals that arrived while Activity was starting
        String queued;
        while ((queued = pendingSignals.poll()) != null) {
            handleIncomingSignal(queued);
        }

        startClockLoop();
        if ("caller".equals(role)) {
            startOutgoingRingback();
            timeoutRunnable = () -> {
                if (!connected && !ending) {
                    emitSignal("end", null, "no_answer");
                    finishCallInternal(false, "no_answer");
                }
            };
            mainHandler.postDelayed(timeoutRunnable, 45000L);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    private void parseConfig(String raw) {
        iceServers.clear();
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONObject o = new JSONObject(raw);
                myUid = o.optString("myUid", "");
                callId = o.optString("callId", "");
                chatId = o.optString("chatId", "");
                peerUid = o.optString("peerUid", "");
                peerName = o.optString("peerName", "साथी");
                if (peerName.trim().isEmpty()) peerName = "साथी";
                role = o.optString("role", "caller");
                mode = "video".equals(o.optString("mode", "audio")) ? "video" : "audio";
                sfuEnabled = o.optBoolean("sfuEnabled", false);
                JSONObject offer = o.optJSONObject("offer");
                if (offer != null) {
                    initialOfferType = offer.optString("type", "offer");
                    initialOfferSdp = offer.optString("sdp", "");
                }
                JSONArray arr = o.optJSONArray("iceServers");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject s = arr.optJSONObject(i);
                        if (s == null) continue;
                        List<String> urls = new ArrayList<>();
                        Object rawUrls = s.opt("urls");
                        if (rawUrls instanceof String) {
                            urls.add((String) rawUrls);
                        } else if (rawUrls instanceof JSONArray) {
                            JSONArray uArr = (JSONArray) rawUrls;
                            for (int j = 0; j < uArr.length(); j++) {
                                String u = uArr.optString(j, "");
                                if (!u.isEmpty()) urls.add(u);
                            }
                        }
                        if (urls.isEmpty()) continue;
                        PeerConnection.IceServer.Builder b = PeerConnection.IceServer.builder(urls);
                        String user = s.optString("username", "");
                        String cred = s.optString("credential", "");
                        if (!user.isEmpty()) b.setUsername(user);
                        if (!cred.isEmpty()) b.setPassword(cred);
                        iceServers.add(b.createIceServer());
                    }
                }
            } catch (Throwable ignored) {
            }
        }
        if (iceServers.isEmpty()) {
            iceServers.add(PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer());
            iceServers.add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer());
        }
    }

    private void maybeRequestBluetoothPermissionOnce() {
        try {
            if (Build.VERSION.SDK_INT < 31) return;
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) return;
            SharedPreferences prefs = getSharedPreferences("gchautari_perm_prefs", Context.MODE_PRIVATE);
            if (prefs.getBoolean("asked_bt_call", false)) return;
            prefs.edit().putBoolean("asked_bt_call", true).apply();
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.BLUETOOTH_CONNECT}, BT_PERM_REQUEST_CODE);
        } catch (Throwable ignored) {}
    }

    private boolean hasRequiredPermissions() {
        boolean audioOk = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (!"video".equals(mode)) return audioOk;
        boolean camOk = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        return audioOk && camOk;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERM_REQUEST_CODE && !ending) {
            boolean audioOk = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (!audioOk) {
                showNotice("माइक्रोफोन अनुमति आवश्यक छ।");
                emitSignal("end", null, "permission_denied");
                mainHandler.postDelayed(() -> finishCallInternal(false, "permission_denied"), 600L);
                return;
            }
            if ("video".equals(mode) && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                mode = "audio";
                cameraOff = true;
                showNotice("क्यामेरा नखुलेकाले अडियो मोडमा जडान हुँदैछ।");
            }
            startWebRtcCall();
            maybeRequestBluetoothPermissionOnce();
        } else if (requestCode == CAM_PERM_REQUEST_CODE && !ending) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                enableCameraAfterPermission();
            } else {
                cameraOff = true;
                showNotice("भिडियो कलका लागि क्यामेरा अनुमति आवश्यक छ।");
                updateControlsUi();
            }
        } else if (requestCode == BT_PERM_REQUEST_CODE && !ending) {
            if (CallAudioController.hasBluetoothPermission(getApplicationContext())) {
                CallAudioController.reapply(getApplicationContext());
            }
        }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private GradientDrawable roundBg(String hex, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(hex));
        d.setCornerRadius(dp(radiusDp));
        return d;
    }

    private GradientDrawable roundBgStroke(String fillHex, String strokeHex, float strokeDp, float radiusDp) {
        GradientDrawable d = roundBg(fillHex, radiusDp);
        d.setStroke(dp(strokeDp), Color.parseColor(strokeHex));
        return d;
    }

    private void buildUi() {
        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#0E141B"));

        // Remote full-screen hardware video renderer
        remoteRenderer = new SurfaceViewRenderer(this);
        FrameLayout.LayoutParams remoteLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        );
        rootLayout.addView(remoteRenderer, remoteLp);
        remoteRenderer.setVisibility(View.GONE);
        remoteRenderer.setOnClickListener(v -> toggleControlsVisibility());

        // Audio / waiting avatar stage
        avatarCenter = new LinearLayout(this);
        avatarCenter.setOrientation(LinearLayout.VERTICAL);
        avatarCenter.setGravity(Gravity.CENTER);
        avatarCenter.setOnClickListener(v -> toggleControlsVisibility());

        FrameLayout avatarCircle = new FrameLayout(this);
        avatarCircle.setBackground(roundBgStroke("#132A24", "#10B981", 2.5f, 64f));
        avatarInitialText = new TextView(this);
        String initial = peerName.trim().isEmpty() ? "G" : peerName.trim().substring(0, 1).toUpperCase(Locale.ROOT);
        avatarInitialText.setText(initial);
        avatarInitialText.setTextColor(Color.parseColor("#ECFDF5"));
        avatarInitialText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 44);
        avatarInitialText.setTypeface(Typeface.DEFAULT_BOLD);
        avatarInitialText.setGravity(Gravity.CENTER);
        avatarCircle.addView(avatarInitialText, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout.LayoutParams circleLp = new LinearLayout.LayoutParams(dp(120), dp(120));
        circleLp.bottomMargin = dp(20);
        avatarCenter.addView(avatarCircle, circleLp);

        avatarNameText = new TextView(this);
        avatarNameText.setText(peerName);
        avatarNameText.setTextColor(Color.WHITE);
        avatarNameText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        avatarNameText.setTypeface(Typeface.DEFAULT_BOLD);
        avatarNameText.setGravity(Gravity.CENTER);
        avatarCenter.addView(avatarNameText);

        avatarStatusText = new TextView(this);
        avatarStatusText.setText("caller".equals(role) ? "कल लाग्दैछ…" : "जडान हुँदैछ…");
        avatarStatusText.setTextColor(Color.parseColor("#94A3B8"));
        avatarStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        avatarStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        stLp.topMargin = dp(8);
        avatarCenter.addView(avatarStatusText, stLp);

        rootLayout.addView(avatarCenter, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Top overlay bar
        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(14), dp(40), dp(14), dp(14));
        GradientDrawable topGrad = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { Color.parseColor("#B8070B10"), Color.parseColor("#00070B10") }
        );
        topBar.setBackground(topGrad);

        View btnMin = createCircleIconButton("minimize", 42, "#330F172A", "#FFFFFF");
        btnMin.setOnClickListener(v -> minimizeNativeCall());
        topBar.addView(btnMin, new LinearLayout.LayoutParams(dp(42), dp(42)));

        LinearLayout nameCol = new LinearLayout(this);
        nameCol.setOrientation(LinearLayout.VERTICAL);
        nameCol.setPadding(dp(12), 0, dp(12), 0);
        topNameText = new TextView(this);
        topNameText.setText(peerName);
        topNameText.setTextColor(Color.WHITE);
        topNameText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        topNameText.setTypeface(Typeface.DEFAULT_BOLD);
        topNameText.setSingleLine(true);
        topNameText.setEllipsize(TextUtils.TruncateAt.END);
        nameCol.addView(topNameText);

        topStatusText = new TextView(this);
        topStatusText.setText("caller".equals(role) ? "कल लाग्दैछ…" : "जडान हुँदैछ…");
        topStatusText.setTextColor(Color.parseColor("#CBD5E1"));
        topStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        nameCol.addView(topStatusText);
        topBar.addView(nameCol, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        btnHold = createCircleIconButton("hold", 38, "#33FFFFFF", "#FFFFFF");
        btnHold.setOnClickListener(v -> toggleHold());
        LinearLayout.LayoutParams holdLp = new LinearLayout.LayoutParams(dp(38), dp(38));
        holdLp.rightMargin = dp(8);
        topBar.addView(btnHold, holdLp);

        topBadgeText = new TextView(this);
        topBadgeText.setText("HD Native");
        topBadgeText.setTextColor(Color.parseColor("#A7F3D0"));
        topBadgeText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        topBadgeText.setTypeface(Typeface.DEFAULT_BOLD);
        topBadgeText.setPadding(dp(10), dp(5), dp(10), dp(5));
        topBadgeText.setBackground(roundBgStroke("#3310B981", "#6610B981", 1f, 99f));
        topBar.addView(topBadgeText);

        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        rootLayout.addView(topBar, topLp);

        // Call Waiting overlay banner
        waitingBanner = new LinearLayout(this);
        waitingBanner.setOrientation(LinearLayout.VERTICAL);
        waitingBanner.setPadding(dp(14), dp(12), dp(14), dp(12));
        waitingBanner.setBackground(roundBgStroke("#F00F172A", "#9910B981", 1.2f, 16f));
        waitingBanner.setElevation(dp(12));
        waitingBanner.setVisibility(View.GONE);
        waitingTitleText = new TextView(this);
        waitingTitleText.setTextColor(Color.WHITE);
        waitingTitleText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        waitingTitleText.setTypeface(Typeface.DEFAULT_BOLD);
        waitingBanner.addView(waitingTitleText);

        LinearLayout waitBtns = new LinearLayout(this);
        waitBtns.setOrientation(LinearLayout.HORIZONTAL);
        waitBtns.setPadding(0, dp(10), 0, 0);
        TextView btnDeclineWait = new TextView(this);
        btnDeclineWait.setText("काट्नुहोस्");
        btnDeclineWait.setTextColor(Color.WHITE);
        btnDeclineWait.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnDeclineWait.setTypeface(Typeface.DEFAULT_BOLD);
        btnDeclineWait.setGravity(Gravity.CENTER);
        btnDeclineWait.setPadding(dp(12), dp(8), dp(12), dp(8));
        btnDeclineWait.setBackground(roundBg("#DC2626", 10f));
        btnDeclineWait.setOnClickListener(v -> handleWaitingDecision("decline"));

        TextView btnSwitchWait = new TextView(this);
        btnSwitchWait.setText("यो काटेर उठाउनुहोस्");
        btnSwitchWait.setTextColor(Color.parseColor("#052E16"));
        btnSwitchWait.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnSwitchWait.setTypeface(Typeface.DEFAULT_BOLD);
        btnSwitchWait.setGravity(Gravity.CENTER);
        btnSwitchWait.setPadding(dp(12), dp(8), dp(12), dp(8));
        btnSwitchWait.setBackground(roundBg("#10B981", 10f));
        btnSwitchWait.setOnClickListener(v -> handleWaitingDecision("switch"));

        LinearLayout.LayoutParams wb1 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        wb1.rightMargin = dp(8);
        LinearLayout.LayoutParams wb2 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.4f);
        waitBtns.addView(btnDeclineWait, wb1);
        waitBtns.addView(btnSwitchWait, wb2);
        waitingBanner.addView(waitBtns);

        FrameLayout.LayoutParams waitLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        waitLp.topMargin = dp(96);
        waitLp.leftMargin = dp(16);
        waitLp.rightMargin = dp(16);
        rootLayout.addView(waitingBanner, waitLp);

        // Notice banner
        noticeBanner = new TextView(this);
        noticeBanner.setTextColor(Color.WHITE);
        noticeBanner.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        noticeBanner.setGravity(Gravity.CENTER);
        noticeBanner.setPadding(dp(14), dp(8), dp(14), dp(8));
        noticeBanner.setBackground(roundBgStroke("#E60F172A", "#4410B981", 1f, 12f));
        noticeBanner.setVisibility(View.GONE);
        FrameLayout.LayoutParams noticeLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        noticeLp.topMargin = dp(102);
        noticeLp.leftMargin = dp(20);
        noticeLp.rightMargin = dp(20);
        rootLayout.addView(noticeBanner, noticeLp);

        // Draggable local video preview card
        localPipCard = new FrameLayout(this);
        localPipCard.setBackground(roundBgStroke("#111827", "#44FFFFFF", 1f, 14f));
        localPipCard.setClipToOutline(true);
        localPipCard.setElevation(dp(8));
        localRenderer = new SurfaceViewRenderer(this);
        localRenderer.setZOrderMediaOverlay(true);
        localPipCard.addView(localRenderer, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        FrameLayout.LayoutParams pipLp = new FrameLayout.LayoutParams(dp(112), dp(156), Gravity.BOTTOM | Gravity.END);
        pipLp.bottomMargin = dp(116);
        pipLp.rightMargin = dp(16);
        rootLayout.addView(localPipCard, pipLp);
        localPipCard.setVisibility("video".equals(mode) ? View.VISIBLE : View.GONE);
        attachPipDrag(localPipCard);

        // Bottom control dock
        bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER);
        bottomBar.setPadding(dp(12), dp(12), dp(12), dp(28));
        GradientDrawable botGrad = new GradientDrawable(
            GradientDrawable.Orientation.BOTTOM_TOP,
            new int[] { Color.parseColor("#CC070B10"), Color.parseColor("#00070B10") }
        );
        bottomBar.setBackground(botGrad);

        btnMute = createCircleIconButton("mic", 52, "#33FFFFFF", "#FFFFFF");
        btnMute.setOnClickListener(v -> toggleMute());

        btnSpeaker = createCircleIconButton("speaker", 52, "#33FFFFFF", "#FFFFFF");
        btnSpeaker.setOnClickListener(v -> toggleSpeaker());

        btnCamera = createCircleIconButton("cam", 52, "#33FFFFFF", "#FFFFFF");
        btnCamera.setOnClickListener(v -> toggleCamera());

        btnFlip = createCircleIconButton("flip", 48, "#33FFFFFF", "#FFFFFF");
        btnFlip.setOnClickListener(v -> flipCamera());

        btnScreen = createCircleIconButton("screen", 52, "#33FFFFFF", "#FFFFFF");
        btnScreen.setOnClickListener(v -> toggleScreenShare());

        btnHangup = createCircleIconButton("hangup", 58, "#EF4444", "#FFFFFF");
        btnHangup.setOnClickListener(v -> {
            emitSignal("end", null, connected ? "hangup" : "cancelled");
            finishCallInternal(false, "hangup");
        });

        addControlBtn(btnMute, 52, 6);
        addControlBtn(btnSpeaker, 52, 6);
        addControlBtn(btnCamera, 52, 6);
        addControlBtn(btnFlip, 48, 6);
        addControlBtn(btnScreen, 52, 6);
        addControlBtn(btnHangup, 58, 6);

        FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        rootLayout.addView(bottomBar, botLp);

        setContentView(rootLayout);
    }

    private void addControlBtn(View v, int sizeDp, int marginDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.leftMargin = dp(marginDp);
        lp.rightMargin = dp(marginDp);
        bottomBar.addView(v, lp);
    }

    private void attachPipDrag(View pip) {
        pip.setOnTouchListener((v, ev) -> {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) v.getLayoutParams();
            int action = ev.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                pipDragStartX = ev.getRawX();
                pipDragStartY = ev.getRawY();
                pipStartMarginX = lp.rightMargin;
                pipStartMarginY = lp.bottomMargin;
                pipMoved = false;
                return true;
            } else if (action == MotionEvent.ACTION_MOVE) {
                float dx = ev.getRawX() - pipDragStartX;
                float dy = ev.getRawY() - pipDragStartY;
                if (Math.hypot(dx, dy) > dp(6)) pipMoved = true;
                int maxRight = Math.max(dp(10), rootLayout.getWidth() - v.getWidth() - dp(10));
                int maxBottom = Math.max(dp(96), rootLayout.getHeight() - v.getHeight() - dp(96));
                int nextRight = Math.max(dp(8), Math.min(maxRight, Math.round(pipStartMarginX - dx)));
                int nextBottom = Math.max(dp(96), Math.min(maxBottom, Math.round(pipStartMarginY - dy)));
                lp.rightMargin = nextRight;
                lp.bottomMargin = nextBottom;
                v.setLayoutParams(lp);
                return true;
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                if (!pipMoved) {
                    flipCamera();
                } else {
                    int maxRight = Math.max(dp(16), rootLayout.getWidth() - v.getWidth() - dp(16));
                    int snapRight = (lp.rightMargin > maxRight / 2) ? maxRight : dp(16);
                    lp.rightMargin = snapRight;
                    v.setLayoutParams(lp);
                }
                return true;
            }
            return false;
        });
    }

    private void toggleControlsVisibility() {
        if (inPiP) return;
        controlsVisible = !controlsVisible;
        topBar.setVisibility(controlsVisible ? View.VISIBLE : View.GONE);
        bottomBar.setVisibility(controlsVisible ? View.VISIBLE : View.GONE);
        if (controlsVisible && "video".equals(mode) && connected) {
            scheduleControlsAutoHide();
        }
    }

    private void scheduleControlsAutoHide() {
        if (controlsHideRunnable != null) mainHandler.removeCallbacks(controlsHideRunnable);
        controlsHideRunnable = () -> {
            if (!ending && !inPiP && connected && "video".equals(mode)) {
                controlsVisible = false;
                topBar.setVisibility(View.GONE);
                bottomBar.setVisibility(View.GONE);
            }
        };
        mainHandler.postDelayed(controlsHideRunnable, 4500L);
    }

    private View createCircleIconButton(final String icon, int sizeDp, String bgHex, String fgHex) {
        final CallIconView iv = new CallIconView(this, icon, Color.parseColor(fgHex));
        iv.setBackground(roundBg(bgHex, sizeDp));
        iv.setClickable(true);
        iv.setFocusable(true);
        iv.setHapticFeedbackEnabled(true);
        return iv;
    }

    private void updateIconBtn(View view, String icon, String bgHex, String fgHex) {
        if (!(view instanceof CallIconView)) return;
        CallIconView iv = (CallIconView) view;
        iv.setIcon(icon, Color.parseColor(fgHex));
        iv.setBackground(roundBg(bgHex, 60f));
    }

    private void updateControlsUi() {
        updateIconBtn(btnMute, muted ? "mic_off" : "mic", muted ? "#FFFFFF" : "#33FFFFFF", muted ? "#0F172A" : "#FFFFFF");
        updateIconBtn(btnSpeaker, speakerOn ? "speaker" : "earpiece", speakerOn ? "#10B981" : "#33FFFFFF", "#FFFFFF");
        updateIconBtn(btnCamera, cameraOff ? "cam_off" : "cam", cameraOff ? "#FFFFFF" : "#33FFFFFF", cameraOff ? "#0F172A" : "#FFFFFF");
        updateIconBtn(btnScreen, screenSharing ? "screen_off" : "screen", screenSharing ? "#10B981" : "#33FFFFFF", "#FFFFFF");
        if (btnHold != null) {
            updateIconBtn(btnHold, localHeld ? "resume" : "hold", localHeld ? "#F59E0B" : "#33FFFFFF", localHeld ? "#0F172A" : "#FFFFFF");
        }

        boolean showVideoBtns = "video".equals(mode) || screenSharing;
        btnFlip.setVisibility("video".equals(mode) && !cameraOff && !screenSharing ? View.VISIBLE : View.GONE);
        localPipCard.setVisibility(!inPiP && "video".equals(mode) && !cameraOff && !screenSharing ? View.VISIBLE : View.GONE);
        boolean hasRemoteVideo = remoteVideoTrack != null && (("video".equals(mode) && !peerCameraOff) || peerScreenSharing);
        remoteRenderer.setVisibility(hasRemoteVideo ? View.VISIBLE : View.GONE);
        remoteRenderer.setScalingType(peerScreenSharing ? RendererCommon.ScalingType.SCALE_ASPECT_FIT : RendererCommon.ScalingType.SCALE_ASPECT_FILL);
        avatarCenter.setVisibility(hasRemoteVideo ? View.GONE : View.VISIBLE);
        if (topBadgeText != null) {
            if (!liveLatencyBadge.isEmpty()) {
                topBadgeText.setText(liveLatencyBadge);
            } else if (peerScreenSharing) {
                topBadgeText.setText("Screen");
            } else if (screenSharing) {
                topBadgeText.setText("Sharing");
            } else {
                topBadgeText.setText(showVideoBtns ? "HD Native" : "Voice HD");
            }
        }
    }

    private void showNotice(String msg) {
        if (msg == null || msg.trim().isEmpty()) return;
        mainHandler.post(() -> {
            if (noticeBanner == null || inPiP) return;
            noticeBanner.setText(msg);
            noticeBanner.setVisibility(View.VISIBLE);
            if (hideNoticeRunnable != null) mainHandler.removeCallbacks(hideNoticeRunnable);
            hideNoticeRunnable = () -> {
                if (noticeBanner != null) noticeBanner.setVisibility(View.GONE);
            };
            mainHandler.postDelayed(hideNoticeRunnable, 3500L);
        });
    }

    private void startClockLoop() {
        timerRunnable = new Runnable() {
            @Override
            public void run() {
                if (ending) return;
                String status;
                if (connected && connectedAtMs > 0L) {
                    long sec = Math.max(0L, (System.currentTimeMillis() - connectedAtMs) / 1000L);
                    String elapsed = String.format(Locale.US, "%02d:%02d", sec / 60L, sec % 60L);
                    if (localHeld) {
                        status = "होल्डमा · " + elapsed;
                    } else if (peerHeld) {
                        status = "साथी होल्डमा · " + elapsed;
                    } else {
                        status = elapsed;
                    }
                } else {
                    status = "caller".equals(role) ? (peerRinging ? "घण्टी बज्दैछ…" : "कल लाग्दैछ…") : "जडान हुँदैछ…";
                }
                if (topStatusText != null) topStatusText.setText(status);
                if (avatarStatusText != null) avatarStatusText.setText(status);
                mainHandler.postDelayed(this, 1000L);
            }
        };
        mainHandler.post(timerRunnable);
    }

    private void startWebRtcCall() {
        if (webrtcStarted || ending) return;
        webrtcStarted = true;
        try {
            if (!webRtcInitialized) {
                PeerConnectionFactory.initialize(
                    PeerConnectionFactory.InitializationOptions.builder(getApplicationContext())
                        .setEnableInternalTracer(false)
                        .createInitializationOptions()
                );
                webRtcInitialized = true;
            }
            eglBase = EglBase.create();
            remoteRenderer.init(eglBase.getEglBaseContext(), null);
            remoteRenderer.setEnableHardwareScaler(true);
            remoteRenderer.setMirror(false);
            localRenderer.init(eglBase.getEglBaseContext(), null);
            localRenderer.setEnableHardwareScaler(true);
            localRenderer.setMirror(true);

            audioDeviceModule = JavaAudioDeviceModule.builder(getApplicationContext())
                .setUseHardwareAcousticEchoCanceler(true)
                .setUseHardwareNoiseSuppressor(true)
                .createAudioDeviceModule();

            DefaultVideoEncoderFactory encoderFactory = new DefaultVideoEncoderFactory(eglBase.getEglBaseContext(), true, true);
            DefaultVideoDecoderFactory decoderFactory = new DefaultVideoDecoderFactory(eglBase.getEglBaseContext());

            factory = PeerConnectionFactory.builder()
                .setAudioDeviceModule(audioDeviceModule)
                .setVideoEncoderFactory(encoderFactory)
                .setVideoDecoderFactory(decoderFactory)
                .createPeerConnectionFactory();

            MediaConstraints audioConstraints = new MediaConstraints();
            audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googEchoCancellation", "true"));
            audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googAutoGainControl", "true"));
            audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googHighpassFilter", "true"));
            audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googNoiseSuppression", "true"));
            localAudioSource = factory.createAudioSource(audioConstraints);
            localAudioTrack = factory.createAudioTrack("gchautari-audio-0", localAudioSource);
            localAudioTrack.setEnabled(!muted);

            localVideoSource = factory.createVideoSource(false);
            localVideoTrack = factory.createVideoTrack("gchautari-video-0", localVideoSource);
            localVideoTrack.setEnabled("video".equals(mode) && !cameraOff);
            localVideoTrack.addSink(localRenderer);

            if ("video".equals(mode)) {
                startCameraCaptureInternal(frontCamera);
            }

            createPeerConnection();

            if ("caller".equals(role)) {
                createAndSendOffer(false);
            } else if (!initialOfferSdp.isEmpty() && !offerApplied) {
                applyRemoteOfferAndAnswer(initialOfferType, initialOfferSdp);
            }
        } catch (Throwable t) {
            showNotice("कल इन्जिन सुरु गर्न सकिएन (" + t.getClass().getSimpleName() + ")।");
            emitSignal("end", null, "webrtc_error");
            mainHandler.postDelayed(() -> finishCallInternal(false, "webrtc_error"), 900L);
        }
    }

    private void createPeerConnection() {
        PeerConnection.RTCConfiguration config = new PeerConnection.RTCConfiguration(iceServers);
        config.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN;
        config.continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY;
        config.bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE;
        config.rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE;
        config.tcpCandidatePolicy = PeerConnection.TcpCandidatePolicy.ENABLED;
        config.iceTransportsType = PeerConnection.IceTransportsType.ALL;
        config.iceCandidatePoolSize = 2;

        peerConnection = factory.createPeerConnection(config, new PeerConnection.Observer() {
            @Override
            public void onSignalingChange(PeerConnection.SignalingState state) {}

            @Override
            public void onIceConnectionChange(PeerConnection.IceConnectionState state) {
                mainHandler.post(() -> handleIceConnectionState(state));
            }

            @Override
            public void onConnectionChange(PeerConnection.PeerConnectionState state) {
                mainHandler.post(() -> {
                    if (state == PeerConnection.PeerConnectionState.CONNECTED) {
                        markConnected();
                    } else if (state == PeerConnection.PeerConnectionState.FAILED) {
                        scheduleIceRecovery(true);
                    }
                });
            }

            @Override
            public void onIceConnectionReceivingChange(boolean receiving) {}

            @Override
            public void onIceGatheringChange(PeerConnection.IceGatheringState state) {
                if (state == PeerConnection.IceGatheringState.COMPLETE) {
                    mainHandler.post(NativeCallActivity.this::flushOutgoingIceBatch);
                }
            }

            @Override
            public void onIceCandidate(IceCandidate candidate) {
                if (candidate == null || ending) return;
                mainHandler.post(() -> queueOutgoingIce(candidate));
            }

            @Override
            public void onIceCandidatesRemoved(IceCandidate[] candidates) {}

            @Override
            public void onAddStream(MediaStream stream) {}

            @Override
            public void onRemoveStream(MediaStream stream) {}

            @Override
            public void onDataChannel(DataChannel dc) {}

            @Override
            public void onRenegotiationNeeded() {}

            @Override
            public void onAddTrack(RtpReceiver receiver, MediaStream[] mediaStreams) {
                if (receiver != null && receiver.track() instanceof VideoTrack) {
                    final VideoTrack vt = (VideoTrack) receiver.track();
                    mainHandler.post(() -> attachRemoteVideoTrack(vt));
                }
            }

            @Override
            public void onTrack(RtpTransceiver transceiver) {
                if (transceiver != null && transceiver.getReceiver() != null && transceiver.getReceiver().track() instanceof VideoTrack) {
                    final VideoTrack vt = (VideoTrack) transceiver.getReceiver().track();
                    mainHandler.post(() -> attachRemoteVideoTrack(vt));
                }
            }
        });

        if (peerConnection == null) {
            throw new IllegalStateException("PeerConnection creation failed");
        }
        List<String> streams = Collections.singletonList(STREAM_ID);
        localAudioSender = peerConnection.addTrack(localAudioTrack, streams);
        if ("video".equals(mode) || peerScreenSharing || screenSharing) {
            localVideoSender = peerConnection.addTrack(localVideoTrack, streams);
            tuneVideoBitrate(VIDEO_INIT_BITRATE_BPS, 24);
        } else {
            // Prepare recvonly/sendrecv transceiver so mid-call screen share upgrades smoothly
            localVideoSender = peerConnection.addTrack(localVideoTrack, streams);
            tuneVideoBitrate(VIDEO_INIT_BITRATE_BPS, 20);
        }
        tuneAudioBitrate(AUDIO_BITRATE_BPS);
    }

    private void attachRemoteVideoTrack(VideoTrack vt) {
        if (ending || vt == null) return;
        if (remoteVideoTrack == vt) return;
        if (remoteVideoTrack != null) {
            try { remoteVideoTrack.removeSink(remoteRenderer); } catch (Throwable ignored) {}
        }
        remoteVideoTrack = vt;
        remoteVideoTrack.setEnabled(true);
        remoteVideoTrack.addSink(remoteRenderer);
        updateControlsUi();
    }

    private boolean isHdVideoCapable() {
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return false;
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return mi.totalMem >= 3_200_000_000L;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void startCameraCaptureInternal(boolean useFront) {
        try {
            stopCameraCaptureInternal();
            CameraVideoCapturer capturer = createCameraCapturer(useFront);
            if (capturer == null) {
                cameraOff = true;
                showNotice("क्यामेरा उपलब्ध छैन — अडियो मोडमा कल हुँदैछ।");
                return;
            }
            cameraCapturer = capturer;
            cameraTextureHelper = SurfaceTextureHelper.create("GChautariCamThread", eglBase.getEglBaseContext());
            cameraCapturer.initialize(cameraTextureHelper, getApplicationContext(), localVideoSource.getCapturerObserver());
            boolean startedHd = false;
            if (isHdVideoCapable()) {
                try {
                    cameraCapturer.startCapture(1280, 720, 24);
                    startedHd = true;
                } catch (Throwable ignored) {}
            }
            if (!startedHd) {
                cameraCapturer.startCapture(640, 480, 24);
            }
            localRenderer.setMirror(useFront);
            localVideoTrack.setEnabled(!cameraOff && !localHeld);
        } catch (Throwable ignored) {
            cameraOff = true;
            showNotice("क्यामेरा सुरु गर्न सकिएन।");
        }
    }

    private CameraVideoCapturer createCameraCapturer(boolean preferFront) {
        org.webrtc.CameraEnumerator enumerator = Camera2Enumerator.isSupported(this)
            ? new Camera2Enumerator(this)
            : new Camera1Enumerator(true);
        String[] names = enumerator.getDeviceNames();
        for (String n : names) {
            if (preferFront && enumerator.isFrontFacing(n)) {
                CameraVideoCapturer c = enumerator.createCapturer(n, null);
                if (c != null) return c;
            }
            if (!preferFront && enumerator.isBackFacing(n)) {
                CameraVideoCapturer c = enumerator.createCapturer(n, null);
                if (c != null) return c;
            }
        }
        for (String n : names) {
            CameraVideoCapturer c = enumerator.createCapturer(n, null);
            if (c != null) return c;
        }
        return null;
    }

    private void stopCameraCaptureInternal() {
        if (cameraCapturer != null) {
            try { cameraCapturer.stopCapture(); } catch (Throwable ignored) {}
            try { cameraCapturer.dispose(); } catch (Throwable ignored) {}
            cameraCapturer = null;
        }
        if (cameraTextureHelper != null) {
            try { cameraTextureHelper.dispose(); } catch (Throwable ignored) {}
            cameraTextureHelper = null;
        }
    }

    private void toggleMute() {
        muted = !muted;
        if (localAudioTrack != null) localAudioTrack.setEnabled(!muted && !localHeld);
        if (btnMute != null) btnMute.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        emitState("mute", muted ? "muted" : "unmuted");
        updateControlsUi();
    }

    private void toggleHold() {
        if (btnHold != null) btnHold.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        applyLocalHold(!localHeld, true);
    }

    private void applyLocalHold(boolean held, boolean notifyPeer) {
        if (ending || localHeld == held) return;
        localHeld = held;
        if (localAudioTrack != null) localAudioTrack.setEnabled(!muted && !localHeld);
        if (localVideoTrack != null) {
            localVideoTrack.setEnabled(!localHeld && (("video".equals(mode) && !cameraOff) || screenSharing));
        }
        if (notifyPeer) {
            try {
                JSONObject payload = new JSONObject();
                payload.put("held", held);
                emitSignal("call_hold", payload, "");
            } catch (Throwable ignored) {}
        }
        showNotice(held ? "कल होल्डमा राखियो।" : "कल पुनः सुरु भयो।");
        emitState("hold", held ? "held" : "resumed");
        updateControlsUi();
    }

    private void toggleSpeaker() {
        if (btnSpeaker != null) btnSpeaker.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        try {
            JSONObject st = new JSONObject(CallAudioController.getStateJson(getApplicationContext()));
            boolean btAvail = st.optBoolean("bluetoothAvailable", false);
            String activeRoute = st.optString("activeRoute", speakerOn ? "speaker" : "earpiece");
            String nextRoute;
            if (btAvail) {
                if ("bluetooth".equals(activeRoute)) {
                    nextRoute = "speaker";
                } else if ("speaker".equals(activeRoute)) {
                    nextRoute = "earpiece";
                } else {
                    nextRoute = "bluetooth";
                }
            } else {
                nextRoute = "speaker".equals(activeRoute) ? "earpiece" : "speaker";
            }
            speakerOn = "speaker".equals(nextRoute);
            CallAudioController.setRoute(getApplicationContext(), nextRoute);
            String label = "bluetooth".equals(nextRoute) ? "Bluetooth" : ("speaker".equals(nextRoute) ? "Speaker" : "Earpiece");
            showNotice("अडियो: " + label);
        } catch (Throwable ignored) {
            speakerOn = !speakerOn;
            CallAudioController.setRoute(getApplicationContext(), speakerOn ? "speaker" : "earpiece");
        }
        updateControlsUi();
    }

    private void enableCameraAfterPermission() {
        cameraOff = false;
        if (!"video".equals(mode)) {
            mode = "video";
            if (!speakerOn) {
                speakerOn = true;
                CallAudioController.setRoute(getApplicationContext(), "speaker");
            }
        }
        if (cameraCapturer == null && eglBase != null && localVideoSource != null) {
            startCameraCaptureInternal(frontCamera);
        }
        if (localVideoTrack != null) localVideoTrack.setEnabled(!localHeld);
        try {
            JSONObject payload = new JSONObject();
            payload.put("cameraOff", false);
            payload.put("mode", mode);
            emitSignal("cam_state", payload, "");
        } catch (Throwable ignored) {}
        emitState("mode", mode);
        updateControlsUi();
        updatePipParams();
    }

    private void toggleCamera() {
        if (screenSharing) {
            showNotice("पहिले Screen Share बन्द गर्नुहोस्।");
            return;
        }
        if (btnCamera != null) btnCamera.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        if (cameraOff) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, CAM_PERM_REQUEST_CODE);
                return;
            }
            enableCameraAfterPermission();
            return;
        }
        cameraOff = true;
        if (localVideoTrack != null) localVideoTrack.setEnabled(false);
        stopCameraCaptureInternal();
        try {
            JSONObject payload = new JSONObject();
            payload.put("cameraOff", true);
            payload.put("mode", mode);
            emitSignal("cam_state", payload, "");
        } catch (Throwable ignored) {}
        updateControlsUi();
        updatePipParams();
    }

    private void flipCamera() {
        if (cameraCapturer == null || screenSharing) return;
        frontCamera = !frontCamera;
        try {
            cameraCapturer.switchCamera(null);
            localRenderer.setMirror(frontCamera);
        } catch (Throwable ignored) {}
    }

    private void toggleScreenShare() {
        if (screenSharing) {
            stopScreenShareInternal(true);
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
            showNotice("यो Android संस्करणमा Screen Share उपलब्ध छैन।");
            return;
        }
        try {
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                showNotice("यो डिभाइसमा Screen Share उपलब्ध छैन।");
                return;
            }
            launchingScreenShare = true;
            screenCaptureLauncher.launch(mpm.createScreenCaptureIntent());
        } catch (Throwable t) {
            launchingScreenShare = false;
            showNotice("Screen Share संवाद खोल्न सकिएन।");
        }
    }

    private void scheduleStartScreenCapturer(long delayMs) {
        mainHandler.postDelayed(() -> {
            if (ending || pendingScreenIntent == null) return;
            if (!ScreenCaptureService.isProjectionForegroundReady()) {
                if (pendingScreenRetries < 20) {
                    pendingScreenRetries += 1;
                    scheduleStartScreenCapturer(120L);
                } else {
                    pendingScreenIntent = null;
                    ScreenCaptureService.stopProjectionForegroundOnly(getApplicationContext());
                    showNotice("Screen Share सेवा तयार हुन सकेन। फेरि प्रयास गर्नुहोस्।");
                }
                return;
            }
            Intent data = pendingScreenIntent;
            pendingScreenIntent = null;
            startScreenCapturerInternal(data);
        }, delayMs);
    }

    private void startScreenCapturerInternal(Intent mediaProjectionData) {
        try {
            stopCameraCaptureInternal();
            stopScreenCapturerOnly();
            DisplayMetrics dm = new DisplayMetrics();
            getWindowManager().getDefaultDisplay().getRealMetrics(dm);
            int rawW = dm.widthPixels > 0 ? dm.widthPixels : 1080;
            int rawH = dm.heightPixels > 0 ? dm.heightPixels : 1920;
            int maxEdge = Math.max(rawW, rawH);
            float scale = Math.min(1f, (float) SCREEN_MAX_EDGE_PX / (float) Math.max(1, maxEdge));
            int capW = Math.max(360, (Math.round(rawW * scale) / 2) * 2);
            int capH = Math.max(360, (Math.round(rawH * scale) / 2) * 2);

            screenTextureHelper = SurfaceTextureHelper.create("GChautariScreenThread", eglBase.getEglBaseContext());
            screenCapturer = new ScreenCapturerAndroid(mediaProjectionData, new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    mainHandler.post(() -> {
                        if (screenSharing && !ending) {
                            stopScreenShareInternal(true);
                        }
                    });
                }
            });
            screenCapturer.initialize(screenTextureHelper, getApplicationContext(), localVideoSource.getCapturerObserver());
            screenCapturer.startCapture(capW, capH, SCREEN_FPS);
            screenSharing = true;
            if (localRenderer != null) localRenderer.setMirror(false);
            if (localVideoTrack != null) localVideoTrack.setEnabled(true);
            tuneVideoBitrate(VIDEO_GOOD_BITRATE_BPS, SCREEN_FPS);
            JSONObject payload = new JSONObject();
            payload.put("sharing", true);
            emitSignal("screen_state", payload, "");
            updateControlsUi();
            updatePipParams();
            showNotice("Screen Share सुरु भयो (Hardware HD)।");
        } catch (Throwable t) {
            screenSharing = false;
            ScreenCaptureService.stopProjectionForegroundOnly(getApplicationContext());
            showNotice("Screen Share सुरु गर्न सकिएन (" + t.getClass().getSimpleName() + ")।");
            if ("video".equals(mode) && !cameraOff) {
                startCameraCaptureInternal(frontCamera);
            }
            updateControlsUi();
        }
    }

    private void stopScreenCapturerOnly() {
        if (screenCapturer != null) {
            try { screenCapturer.stopCapture(); } catch (Throwable ignored) {}
            try { screenCapturer.dispose(); } catch (Throwable ignored) {}
            screenCapturer = null;
        }
        if (screenTextureHelper != null) {
            try { screenTextureHelper.dispose(); } catch (Throwable ignored) {}
            screenTextureHelper = null;
        }
    }

    private void stopScreenShareInternal(boolean notifyPeer) {
        if (!screenSharing && screenCapturer == null) return;
        screenSharing = false;
        stopScreenCapturerOnly();
        ScreenCaptureService.stopProjectionForegroundOnly(getApplicationContext());
        if ("video".equals(mode) && !cameraOff && eglBase != null && localVideoSource != null && !ending) {
            startCameraCaptureInternal(frontCamera);
        } else if (localVideoTrack != null) {
            localVideoTrack.setEnabled(false);
        }
        tuneVideoBitrate(VIDEO_INIT_BITRATE_BPS, 24);
        if (notifyPeer && !ending) {
            try {
                JSONObject payload = new JSONObject();
                payload.put("sharing", false);
                emitSignal("screen_state", payload, "");
            } catch (Throwable ignored) {}
        }
        updateControlsUi();
        updatePipParams();
    }

    private void handleIceConnectionState(PeerConnection.IceConnectionState state) {
        if (ending) return;
        if (state == PeerConnection.IceConnectionState.CONNECTED || state == PeerConnection.IceConnectionState.COMPLETED) {
            markConnected();
        } else if (state == PeerConnection.IceConnectionState.DISCONNECTED) {
            showNotice("नेटवर्क कमजोर भयो — पुनः जडान हुँदैछ…");
            scheduleIceRecovery(false);
        } else if (state == PeerConnection.IceConnectionState.FAILED) {
            scheduleIceRecovery(true);
        }
    }

    private void markConnected() {
        if (connected) return;
        connected = true;
        connectedAtMs = System.currentTimeMillis();
        iceRestartAttempts = 0;
        stopOutgoingRingback();
        if (timeoutRunnable != null) mainHandler.removeCallbacks(timeoutRunnable);
        if (recoveryRunnable != null) mainHandler.removeCallbacks(recoveryRunnable);
        TelecomCallManager.setCallActive(callId);
        emitState("connected", "");
        updateControlsUi();
        startStatsWatchdog();
        if ("video".equals(mode)) {
            scheduleControlsAutoHide();
        }
        if (sfuEnabled && "callee".equals(role) && !sfuActive && !sfuInitializing) {
            startSfuUpgrade(null);
        }
    }

    private void startStatsWatchdog() {
        if (statsRunnable != null) mainHandler.removeCallbacks(statsRunnable);
        statsRunnable = new Runnable() {
            @Override
            public void run() {
                if (ending || peerConnection == null) return;
                final PeerConnection pc = peerConnection;
                try {
                    pc.getStats(report -> mainHandler.post(() -> handleStatsReport(pc, report)));
                } catch (Throwable ignored) {}
                mainHandler.postDelayed(this, 2500L);
            }
        };
        mainHandler.postDelayed(statsRunnable, 2000L);
    }

    private double asDouble(Object v) {
        if (v instanceof Number) return ((Number) v).doubleValue();
        try {
            return v != null ? Double.parseDouble(String.valueOf(v)) : 0.0;
        } catch (Throwable ignored) {
            return 0.0;
        }
    }

    private long asLong(Object v) {
        if (v instanceof Number) return ((Number) v).longValue();
        try {
            return v != null ? Long.parseLong(String.valueOf(v)) : -1L;
        } catch (Throwable ignored) {
            return -1L;
        }
    }

    private void handleStatsReport(PeerConnection pc, RTCStatsReport report) {
        if (ending || peerConnection != pc || report == null) return;
        double rttSec = 0.0;
        double videoLoss = 0.0;
        double audioLoss = 0.0;
        long framesDecoded = -1L;
        long bytesReceived = -1L;
        long packetsReceived = -1L;
        long packetsLost = -1L;
        long audioPacketsReceived = -1L;
        long audioPacketsLost = -1L;

        for (RTCStats s : report.getStatsMap().values()) {
            String type = s.getType();
            Map<String, Object> m = s.getMembers();
            if (m == null) continue;
            if ("candidate-pair".equals(type)) {
                Object state = m.get("state");
                Object nom = m.get("nominated");
                if ("succeeded".equals(String.valueOf(state)) && Boolean.TRUE.equals(nom)) {
                    rttSec = Math.max(rttSec, asDouble(m.get("currentRoundTripTime")));
                }
            } else if ("inbound-rtp".equals(type)) {
                String kind = String.valueOf(m.get("kind"));
                if ("video".equals(kind)) {
                    long f = asLong(m.get("framesDecoded"));
                    long b = asLong(m.get("bytesReceived"));
                    long pr = asLong(m.get("packetsReceived"));
                    long pl = asLong(m.get("packetsLost"));
                    if (f >= 0) framesDecoded = Math.max(framesDecoded, f);
                    if (b >= 0) bytesReceived = Math.max(bytesReceived, b);
                    if (pr >= 0) packetsReceived = Math.max(packetsReceived, pr);
                    if (pl >= 0) packetsLost = Math.max(packetsLost, pl);
                } else if ("audio".equals(kind)) {
                    long apr = asLong(m.get("packetsReceived"));
                    long apl = asLong(m.get("packetsLost"));
                    if (apr >= 0) audioPacketsReceived = Math.max(audioPacketsReceived, apr);
                    if (apl >= 0) audioPacketsLost = Math.max(audioPacketsLost, apl);
                }
            } else if ("remote-inbound-rtp".equals(type)) {
                String kind = String.valueOf(m.get("kind"));
                if ("video".equals(kind)) {
                    videoLoss = Math.max(videoLoss, asDouble(m.get("fractionLost")));
                } else if ("audio".equals(kind)) {
                    audioLoss = Math.max(audioLoss, asDouble(m.get("fractionLost")));
                }
            }
        }

        if (lastPacketsReceived >= 0 && lastPacketsLost >= 0 && packetsReceived >= lastPacketsReceived) {
            long dRec = packetsReceived - lastPacketsReceived;
            long dLost = Math.max(0L, packetsLost - lastPacketsLost);
            if (dRec + dLost >= 8) {
                videoLoss = Math.max(videoLoss, (double) dLost / (double) (dRec + dLost));
            }
        }
        if (packetsReceived >= 0) lastPacketsReceived = packetsReceived;
        if (packetsLost >= 0) lastPacketsLost = packetsLost;

        if (lastAudioPacketsReceived >= 0 && lastAudioPacketsLost >= 0 && audioPacketsReceived >= lastAudioPacketsReceived) {
            long dRecA = audioPacketsReceived - lastAudioPacketsReceived;
            long dLostA = Math.max(0L, audioPacketsLost - lastAudioPacketsLost);
            if (dRecA + dLostA >= 12) {
                audioLoss = Math.max(audioLoss, (double) dLostA / (double) (dRecA + dLostA));
            }
        }
        if (audioPacketsReceived >= 0) lastAudioPacketsReceived = audioPacketsReceived;
        if (audioPacketsLost >= 0) lastAudioPacketsLost = audioPacketsLost;

        double effectiveLoss = Math.max(videoLoss, audioLoss);

        // Adaptive audio bitrate for crisp voice on congested 3G/4G/Wi-Fi
        if (localAudioSender != null) {
            String nextAudioLevel;
            if (rttSec > 0.48 || audioLoss > 0.08) {
                nextAudioLevel = "poor";
            } else if (rttSec > 0.25 || audioLoss > 0.035) {
                nextAudioLevel = "fair";
            } else {
                nextAudioLevel = "good";
            }
            if (!nextAudioLevel.equals(lastAudioQualityLevel)) {
                lastAudioQualityLevel = nextAudioLevel;
                int targetAudioBps = "poor".equals(nextAudioLevel)
                    ? AUDIO_POOR_BITRATE_BPS
                    : ("fair".equals(nextAudioLevel) ? AUDIO_FAIR_BITRATE_BPS : AUDIO_BITRATE_BPS);
                tuneAudioBitrate(targetAudioBps);
            }
        }

        // Adaptive video bitrate with 2-tick hysteresis and measured-RTT guard on step-up
        boolean videoActive = "video".equals(mode) || screenSharing || peerScreenSharing;
        if (videoActive && localVideoSender != null) {
            String nextLevel;
            if (rttSec > 0.42 || effectiveLoss > 0.08) {
                nextLevel = "poor";
                goodQualityStreak = 0;
            } else if (rttSec <= 0.0 || rttSec > 0.22 || effectiveLoss > 0.03) {
                nextLevel = "fair";
                goodQualityStreak = 0;
            } else {
                goodQualityStreak += 1;
                if ("".equals(lastQualityLevel) || "poor".equals(lastQualityLevel) || "fair".equals(lastQualityLevel)) {
                    nextLevel = goodQualityStreak >= 2 ? "good" : "fair";
                } else {
                    nextLevel = "good";
                }
            }
            if (!nextLevel.equals(lastQualityLevel)) {
                lastQualityLevel = nextLevel;
                int targetBps = "poor".equals(nextLevel) ? VIDEO_POOR_BITRATE_BPS : ("fair".equals(nextLevel) ? VIDEO_FAIR_BITRATE_BPS : VIDEO_GOOD_BITRATE_BPS);
                int targetFps = "poor".equals(nextLevel) ? 14 : ("fair".equals(nextLevel) ? 18 : 24);
                tuneVideoBitrate(targetBps, screenSharing ? SCREEN_FPS : targetFps);
            }
        } else {
            lastQualityLevel = lastAudioQualityLevel;
        }

        // Video stall watchdog (runs on both P2P and SFU calls; paused during hold)
        if (!localHeld && !peerHeld && remoteVideoTrack != null && (("video".equals(mode) && !peerCameraOff) || peerScreenSharing)) {
            boolean framesStalled = framesDecoded >= 0 && framesDecoded == lastFramesDecoded;
            boolean bytesStalled = bytesReceived >= 0 && bytesReceived == lastBytesReceived;
            if (framesStalled) {
                videoStalledTicks += 1;
                int triggerTicks = bytesStalled ? 3 : 4;
                if (videoStalledTicks >= triggerTicks) {
                    videoStalledTicks = 0;
                    if (sfuActive) {
                        scheduleSfuIceRestart();
                    } else {
                        scheduleIceRecovery(true);
                    }
                }
            } else {
                videoStalledTicks = 0;
            }
        }
        if (framesDecoded >= 0) lastFramesDecoded = framesDecoded;
        if (bytesReceived >= 0) lastBytesReceived = bytesReceived;

        // Live compact quality badge in top-right
        int rttMs = (int) Math.round(rttSec * 1000.0);
        String prefix = sfuActive ? "SFU" : (peerScreenSharing ? "Screen" : (screenSharing ? "Sharing" : ("video".equals(mode) ? "HD" : "Voice")));
        if (rttMs > 0) {
            liveLatencyBadge = "poor".equals(lastQualityLevel)
                ? (prefix + " · कमजोर")
                : (prefix + " · " + rttMs + "ms");
        } else {
            liveLatencyBadge = prefix + " HD";
        }
        if (topBadgeText != null && !inPiP) {
            topBadgeText.setText(liveLatencyBadge);
        }
    }

    private void enqueueSfuTask(Runnable task) {
        sfuQueue.offer(task);
        drainSfuQueue();
    }

    private void drainSfuQueue() {
        if (sfuQueueBusy || ending) return;
        Runnable next = sfuQueue.poll();
        if (next == null) return;
        sfuQueueBusy = true;
        try {
            next.run();
        } catch (Throwable ignored) {
            finishSfuTask();
        }
    }

    private void finishSfuTask() {
        sfuQueueBusy = false;
        mainHandler.post(this::drainSfuQueue);
    }

    private void sfuProxyRequest(String method, String subPath, JSONObject body, SfuCallback callback) {
        String reqId = "sfu_" + sfuReqCounter.getAndIncrement() + "_" + System.currentTimeMillis();
        pendingSfuCallbacks.put(reqId, callback);
        mainHandler.postDelayed(() -> {
            SfuCallback stale = pendingSfuCallbacks.remove(reqId);
            if (stale != null) stale.onResult(0, new JSONObject());
        }, 12000L);
        try {
            JSONObject ev = new JSONObject();
            ev.put("reqId", reqId);
            ev.put("callId", callId);
            ev.put("method", method);
            ev.put("path", subPath);
            if (body != null) ev.put("body", body);
            MainActivity.emitFromNativeCall("khelghar:native-sfu-request", ev.toString());
        } catch (Throwable ignored) {
            SfuCallback failed = pendingSfuCallbacks.remove(reqId);
            if (failed != null) failed.onResult(0, new JSONObject());
        }
    }

    private void startSfuUpgrade(final JSONObject remoteTracksMsg) {
        if (!sfuEnabled || sfuActive || sfuInitializing || ending || factory == null) return;
        sfuInitializing = true;
        if (remoteTracksMsg != null) {
            pendingRemoteSfuTracks = remoteTracksMsg;
        }
        sfuProxyRequest("POST", "/sessions/new", new JSONObject(), (status, data) -> {
            String sid = data != null ? data.optString("sessionId", "") : "";
            if (ending || status < 200 || status >= 300 || sid.isEmpty()) {
                sfuInitializing = false;
                return;
            }
            sfuSessionId = sid;
            publishLocalTracksToSfu();
        });
    }

    private void publishLocalTracksToSfu() {
        if (ending || factory == null || sfuSessionId.isEmpty()) {
            sfuInitializing = false;
            return;
        }
        enqueueSfuTask(() -> {
            final PeerConnection oldPc = peerConnection;
            PeerConnection.RTCConfiguration config = new PeerConnection.RTCConfiguration(iceServers);
            config.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN;
            config.bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE;
            config.rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE;
            final PeerConnection sfuPc = factory.createPeerConnection(config, new PeerConnection.Observer() {
                @Override public void onSignalingChange(PeerConnection.SignalingState s) {}
                @Override public void onIceConnectionChange(PeerConnection.IceConnectionState s) {
                    mainHandler.post(() -> {
                        if (ending) return;
                        if (s == PeerConnection.IceConnectionState.CONNECTED || s == PeerConnection.IceConnectionState.COMPLETED) {
                            markConnected();
                        } else if (s == PeerConnection.IceConnectionState.DISCONNECTED) {
                            showNotice("SFU नेटवर्क कमजोर भयो — पुनः जडान हुँदैछ…");
                        } else if (s == PeerConnection.IceConnectionState.FAILED) {
                            showNotice("SFU जडान टुट्यो — पुनः जडान प्रयास हुँदैछ…");
                            scheduleSfuIceRestart();
                        }
                    });
                }
                @Override public void onIceConnectionReceivingChange(boolean b) {}
                @Override public void onIceGatheringChange(PeerConnection.IceGatheringState s) {}
                @Override public void onIceCandidate(IceCandidate c) {}
                @Override public void onIceCandidatesRemoved(IceCandidate[] c) {}
                @Override public void onAddStream(MediaStream s) {}
                @Override public void onRemoveStream(MediaStream s) {}
                @Override public void onDataChannel(DataChannel d) {}
                @Override public void onRenegotiationNeeded() {}
                @Override public void onAddTrack(RtpReceiver receiver, MediaStream[] streams) {
                    if (receiver == null || receiver.track() == null) return;
                    if (receiver.track() instanceof VideoTrack) {
                        final VideoTrack vt = (VideoTrack) receiver.track();
                        mainHandler.post(() -> attachRemoteVideoTrack(vt));
                    } else if (receiver.track() instanceof org.webrtc.AudioTrack) {
                        try { receiver.track().setEnabled(true); } catch (Throwable ignored) {}
                    }
                }
                @Override public void onTrack(RtpTransceiver transceiver) {
                    if (transceiver == null || transceiver.getReceiver() == null || transceiver.getReceiver().track() == null) return;
                    if (transceiver.getReceiver().track() instanceof VideoTrack) {
                        final VideoTrack vt = (VideoTrack) transceiver.getReceiver().track();
                        mainHandler.post(() -> attachRemoteVideoTrack(vt));
                    } else if (transceiver.getReceiver().track() instanceof org.webrtc.AudioTrack) {
                        try { transceiver.getReceiver().track().setEnabled(true); } catch (Throwable ignored) {}
                    }
                }
            });
            if (sfuPc == null) {
                sfuInitializing = false;
                finishSfuTask();
                return;
            }
            RtpTransceiver.RtpTransceiverInit sendOnly = new RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY);
            final RtpTransceiver aTx = localAudioTrack != null ? sfuPc.addTransceiver(localAudioTrack, sendOnly) : null;
            final RtpTransceiver vTx = localVideoTrack != null ? sfuPc.addTransceiver(localVideoTrack, sendOnly) : null;
            if (aTx == null && vTx == null) {
                try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                sfuInitializing = false;
                finishSfuTask();
                return;
            }

            sfuPc.createOffer(new SimpleSdpObserver() {
                @Override
                public void onCreateSuccess(final SessionDescription offer) {
                    final SessionDescription tuned = new SessionDescription(offer.type, preferVp8AndCapBitrate(offer.description, 1200));
                    final SimpleSdpObserver sfuSetObserver = new SimpleSdpObserver() {
                        @Override
                        public void onSetSuccess() {
                            try {
                                String idPrefix = callId.substring(0, Math.min(8, callId.length()));
                                final String aMid = aTx != null && aTx.getMid() != null ? aTx.getMid() : "";
                                final String vMid = vTx != null && vTx.getMid() != null ? vTx.getMid() : "";
                                final String aName = "audio-" + idPrefix + "-" + role;
                                final String vName = "video-" + idPrefix + "-" + role;

                                JSONObject sd = new JSONObject();
                                sd.put("type", "offer");
                                final SessionDescription activeLocal = sfuPc.getLocalDescription() != null ? sfuPc.getLocalDescription() : tuned;
                                sd.put("sdp", activeLocal.description);
                                JSONArray tracks = new JSONArray();
                                if (aTx != null && !aMid.isEmpty()) {
                                    JSONObject tA = new JSONObject();
                                    tA.put("location", "local");
                                    tA.put("mid", aMid);
                                    tA.put("trackName", aName);
                                    tracks.put(tA);
                                }
                                if (vTx != null && !vMid.isEmpty()) {
                                    JSONObject tV = new JSONObject();
                                    tV.put("location", "local");
                                    tV.put("mid", vMid);
                                    tV.put("trackName", vName);
                                    tracks.put(tV);
                                }
                                if (tracks.length() == 0) {
                                    mainHandler.post(() -> {
                                        try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                                        sfuInitializing = false;
                                        finishSfuTask();
                                    });
                                    return;
                                }

                                JSONObject body = new JSONObject();
                                body.put("sessionDescription", sd);
                                body.put("tracks", tracks);

                                sfuProxyRequest("POST", "/sessions/" + sfuSessionId + "/tracks/new", body, (st, resp) -> {
                                    JSONObject ans = resp != null ? resp.optJSONObject("sessionDescription") : null;
                                    if (ending || st < 200 || st >= 300 || ans == null || ans.optString("sdp", "").isEmpty()) {
                                        mainHandler.post(() -> {
                                            try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                                            sfuInitializing = false;
                                            finishSfuTask();
                                        });
                                        return;
                                    }
                                    SessionDescription remoteAns = new SessionDescription(SessionDescription.Type.ANSWER, ans.optString("sdp"));
                                    sfuPc.setRemoteDescription(new SimpleSdpObserver() {
                                        @Override
                                        public void onSetSuccess() {
                                            mainHandler.post(() -> {
                                                if (ending) {
                                                    try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                                                    sfuInitializing = false;
                                                    finishSfuTask();
                                                    return;
                                                }
                                                sfuActive = true;
                                                sfuInitializing = false;
                                                peerConnection = sfuPc;
                                                localAudioSender = aTx != null ? aTx.getSender() : null;
                                                localVideoSender = vTx != null ? vTx.getSender() : null;
                                                tuneAudioBitrate(AUDIO_BITRATE_BPS);
                                                if (localVideoSender != null) {
                                                    lastQualityLevel = "";
                                                    goodQualityStreak = 0;
                                                    tuneVideoBitrate(VIDEO_INIT_BITRATE_BPS, 18);
                                                }
                                                if (oldPc != null && oldPc != sfuPc) {
                                                    try { oldPc.close(); oldPc.dispose(); } catch (Throwable ignored) {}
                                                }
                                                try {
                                                    sfuPublishedMids.clear();
                                                    sfuPublishedTracksJson = new JSONArray();
                                                    if (aTx != null && !aMid.isEmpty()) {
                                                        sfuPublishedMids.add(aMid);
                                                        JSONObject mA = new JSONObject();
                                                        mA.put("trackName", aName); mA.put("mid", aMid); mA.put("kind", "audio");
                                                        sfuPublishedTracksJson.put(mA);
                                                    }
                                                    if (vTx != null && !vMid.isEmpty()) {
                                                        sfuPublishedMids.add(vMid);
                                                        JSONObject mV = new JSONObject();
                                                        mV.put("trackName", vName); mV.put("mid", vMid); mV.put("kind", "video");
                                                        sfuPublishedTracksJson.put(mV);
                                                    }
                                                    JSONObject sig = new JSONObject();
                                                    sig.put("sessionId", sfuSessionId);
                                                    sig.put("tracks", sfuPublishedTracksJson);
                                                    emitSignal("sfu_tracks", sig, "");
                                                } catch (Throwable ignored) {}
                                                if (topBadgeText != null && !inPiP) topBadgeText.setText("SFU HD");
                                                showNotice("Cloudflare SFU मोड सक्रिय भयो।");
                                                finishSfuTask();
                                                if (pendingRemoteSfuTracks != null) {
                                                    JSONObject rem = pendingRemoteSfuTracks;
                                                    pendingRemoteSfuTracks = null;
                                                    subscribeToRemoteSfuTracks(rem);
                                                }
                                            });
                                        }
                                        @Override
                                        public void onSetFailure(String e) {
                                            mainHandler.post(() -> {
                                                try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                                                sfuInitializing = false;
                                                finishSfuTask();
                                            });
                                        }
                                    }, remoteAns);
                                });
                            } catch (Throwable ignored) {
                                mainHandler.post(() -> {
                                    try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable closeErr) {}
                                    sfuInitializing = false;
                                    finishSfuTask();
                                });
                            }
                        }
                        @Override
                        public void onSetFailure(String e) {
                            mainHandler.post(() -> {
                                try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                                sfuInitializing = false;
                                finishSfuTask();
                            });
                        }
                    };
                    sfuPc.setLocalDescription(new SimpleSdpObserver() {
                        @Override
                        public void onSetSuccess() {
                            sfuSetObserver.onSetSuccess();
                        }
                        @Override
                        public void onSetFailure(String e) {
                            if (ending) {
                                sfuSetObserver.onSetFailure(e);
                                return;
                            }
                            sfuPc.setLocalDescription(sfuSetObserver, offer);
                        }
                    }, tuned);
                }
                @Override
                public void onCreateFailure(String e) {
                    mainHandler.post(() -> {
                        try { sfuPc.close(); sfuPc.dispose(); } catch (Throwable ignored) {}
                        sfuInitializing = false;
                        finishSfuTask();
                    });
                }
            }, new MediaConstraints());
        });
    }

    private void subscribeToRemoteSfuTracks(final JSONObject payload) {
        if (ending || payload == null) return;
        if (!sfuActive) {
            pendingRemoteSfuTracks = payload;
            if (!sfuInitializing && sfuEnabled) {
                startSfuUpgrade(payload);
            }
            return;
        }
        final String remoteSid = payload.optString("sessionId", "");
        final JSONArray remoteTracks = payload.optJSONArray("tracks");
        if (remoteSid.isEmpty() || remoteSid.equals(sfuSessionId) || remoteTracks == null || remoteTracks.length() == 0) return;

        enqueueSfuTask(() -> {
            try {
                JSONArray reqTracks = new JSONArray();
                final List<String> addedKeys = new ArrayList<>();
                for (int i = 0; i < remoteTracks.length(); i++) {
                    JSONObject t = remoteTracks.optJSONObject(i);
                    if (t == null) continue;
                    String tn = t.optString("trackName", "");
                    if (tn.isEmpty()) continue;
                    String key = remoteSid + ":" + tn;
                    if (sfuSubscribedKeys.contains(key)) continue;
                    JSONObject req = new JSONObject();
                    req.put("location", "remote");
                    req.put("sessionId", remoteSid);
                    req.put("trackName", tn);
                    reqTracks.put(req);
                    addedKeys.add(key);
                }
                if (reqTracks.length() == 0) {
                    finishSfuTask();
                    return;
                }
                JSONObject body = new JSONObject();
                body.put("tracks", reqTracks);
                sfuProxyRequest("POST", "/sessions/" + sfuSessionId + "/tracks/new", body, (st, resp) -> {
                    if (ending || st < 200 || st >= 300 || resp == null) {
                        finishSfuTask();
                        return;
                    }
                    boolean needsReneg = resp.optBoolean("requiresImmediateRenegotiation", false);
                    JSONObject offerSd = resp.optJSONObject("sessionDescription");
                    if (needsReneg && offerSd != null && peerConnection != null) {
                        SessionDescription remoteOffer = new SessionDescription(SessionDescription.Type.OFFER, offerSd.optString("sdp", ""));
                        peerConnection.setRemoteDescription(new SimpleSdpObserver() {
                            @Override
                            public void onSetSuccess() {
                                peerConnection.createAnswer(new SimpleSdpObserver() {
                                    @Override
                                    public void onCreateSuccess(SessionDescription ans) {
                                        peerConnection.setLocalDescription(new SimpleSdpObserver() {
                                            @Override
                                            public void onSetSuccess() {
                                                try {
                                                    JSONObject renegBody = new JSONObject();
                                                    JSONObject sd = new JSONObject();
                                                    sd.put("type", "answer");
                                                    sd.put("sdp", ans.description);
                                                    renegBody.put("sessionDescription", sd);
                                                    sfuProxyRequest("PUT", "/sessions/" + sfuSessionId + "/renegotiate", renegBody, (s2, r2) -> {
                                                        if (s2 >= 200 && s2 < 300) {
                                                            sfuSubscribedKeys.addAll(addedKeys);
                                                        }
                                                        finishSfuTask();
                                                    });
                                                } catch (Throwable ignored) {
                                                    finishSfuTask();
                                                }
                                            }
                                            @Override public void onSetFailure(String e) { finishSfuTask(); }
                                        }, ans);
                                    }
                                    @Override public void onCreateFailure(String e) { finishSfuTask(); }
                                }, new MediaConstraints());
                            }
                            @Override public void onSetFailure(String e) { finishSfuTask(); }
                        }, remoteOffer);
                    } else {
                        sfuSubscribedKeys.addAll(addedKeys);
                        finishSfuTask();
                    }
                });
            } catch (Throwable ignored) {
                finishSfuTask();
            }
        });
    }

    private void scheduleSfuIceRestart() {
        if (ending || !sfuActive || sfuSessionId.isEmpty() || peerConnection == null) return;
        long now = System.currentTimeMillis();
        if (now - lastSfuRestartAtMs < 5000L) return;
        lastSfuRestartAtMs = now;
        enqueueSfuTask(() -> {
            final PeerConnection pc = peerConnection;
            if (ending || !sfuActive || pc == null || sfuSessionId.isEmpty()) {
                finishSfuTask();
                return;
            }
            MediaConstraints constraints = new MediaConstraints();
            constraints.mandatory.add(new MediaConstraints.KeyValuePair("IceRestart", "true"));
            pc.createOffer(new SimpleSdpObserver() {
                @Override
                public void onCreateSuccess(SessionDescription offer) {
                    pc.setLocalDescription(new SimpleSdpObserver() {
                        @Override
                        public void onSetSuccess() {
                            try {
                                JSONObject body = new JSONObject();
                                JSONObject sd = new JSONObject();
                                sd.put("type", "offer");
                                sd.put("sdp", offer.description);
                                body.put("sessionDescription", sd);
                                sfuProxyRequest("PUT", "/sessions/" + sfuSessionId + "/renegotiate", body, (st, resp) -> {
                                    JSONObject ans = resp != null ? resp.optJSONObject("sessionDescription") : null;
                                    if (!ending && st >= 200 && st < 300 && ans != null && !ans.optString("sdp", "").isEmpty()) {
                                        SessionDescription remoteAns = new SessionDescription(SessionDescription.Type.ANSWER, ans.optString("sdp"));
                                        pc.setRemoteDescription(new SimpleSdpObserver() {
                                            @Override public void onSetSuccess() { finishSfuTask(); }
                                            @Override public void onSetFailure(String e) { finishSfuTask(); }
                                        }, remoteAns);
                                    } else {
                                        finishSfuTask();
                                    }
                                });
                            } catch (Throwable ignored) {
                                finishSfuTask();
                            }
                        }
                        @Override public void onSetFailure(String e) { finishSfuTask(); }
                    }, offer);
                }
                @Override public void onCreateFailure(String e) { finishSfuTask(); }
            }, constraints);
        });
    }

    private void scheduleIceRecovery(boolean immediate) {
        if (ending || peerConnection == null) return;
        if (sfuActive) {
            scheduleSfuIceRestart();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastRecoveryAtMs < 4000L || iceRestartAttempts >= 6) return;
        if (recoveryRunnable != null) mainHandler.removeCallbacks(recoveryRunnable);
        long delayMs = immediate ? 250L : ("callee".equals(role) && iceRestartAttempts == 0 ? 3200L : 1800L);
        recoveryRunnable = () -> {
            if (ending || peerConnection == null || sfuActive) return;
            iceRestartAttempts += 1;
            lastRecoveryAtMs = System.currentTimeMillis();
            createAndSendOffer(true);
        };
        mainHandler.postDelayed(recoveryRunnable, delayMs);
    }

    private void tuneVideoBitrate(int maxBps, int maxFps) {
        if (localVideoSender == null) return;
        try {
            RtpParameters params = localVideoSender.getParameters();
            if (params == null || params.encodings == null || params.encodings.isEmpty()) return;
            params.degradationPreference = screenSharing
                ? RtpParameters.DegradationPreference.MAINTAIN_RESOLUTION
                : RtpParameters.DegradationPreference.BALANCED;
            for (RtpParameters.Encoding enc : params.encodings) {
                enc.maxBitrateBps = maxBps;
                enc.maxFramerate = maxFps;
            }
            localVideoSender.setParameters(params);
        } catch (Throwable ignored) {}
    }

    private void tuneAudioBitrate(int maxBps) {
        if (localAudioSender == null) return;
        try {
            RtpParameters params = localAudioSender.getParameters();
            if (params == null || params.encodings == null || params.encodings.isEmpty()) return;
            for (RtpParameters.Encoding enc : params.encodings) {
                enc.maxBitrateBps = maxBps;
                enc.minBitrateBps = Math.min(AUDIO_MIN_BITRATE_BPS, maxBps);
            }
            localAudioSender.setParameters(params);
        } catch (Throwable ignored) {}
    }

    private String mergeOpusFmtp(String existingParams) {
        Map<String, String> map = new LinkedHashMap<>();
        if (existingParams != null && !existingParams.isEmpty()) {
            for (String part : existingParams.split(";")) {
                String trimmed = part.trim();
                if (trimmed.isEmpty()) continue;
                int eq = trimmed.indexOf('=');
                if (eq < 0) {
                    map.put(trimmed.toLowerCase(Locale.US), "");
                } else {
                    map.put(trimmed.substring(0, eq).trim().toLowerCase(Locale.US), trimmed.substring(eq + 1).trim());
                }
            }
        }
        map.put("minptime", "20");
        map.put("useinbandfec", "1");
        map.put("usedtx", "1");
        map.put("cbr", "0");
        map.put("maxaveragebitrate", String.valueOf(AUDIO_BITRATE_BPS));
        map.put("maxplaybackrate", "24000");
        map.put("sprop-maxcapturerate", "24000");
        map.put("stereo", "0");
        map.put("sprop-stereo", "0");
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : map.entrySet()) {
            if (sb.length() > 0) sb.append(';');
            sb.append(entry.getKey());
            if (!entry.getValue().isEmpty()) {
                sb.append('=').append(entry.getValue());
            }
        }
        return sb.toString();
    }

    private String preferVp8AndCapBitrate(String sdp, int maxVideoKbps) {
        if (sdp == null || sdp.isEmpty()) return sdp;
        String[] lines = sdp.split("\\\\r?\\\\n");
        String vp8Pt = null;
        int mVideoIdx = -1;
        Set<String> opusPts = new HashSet<>();
        Pattern vp8Pat = Pattern.compile("^a=rtpmap:(\\\\d+) VP8/90000", Pattern.CASE_INSENSITIVE);
        Pattern opusPat = Pattern.compile("^a=rtpmap:(\\\\d+) opus/\\\\d+", Pattern.CASE_INSENSITIVE);
        Pattern fmtpPat = Pattern.compile("^a=fmtp:(\\\\d+)\\\\s*(.*)$", Pattern.CASE_INSENSITIVE);
        for (int i = 0; i < lines.length; i++) {
            if (lines[i].startsWith("m=video ")) mVideoIdx = i;
            Matcher m = vp8Pat.matcher(lines[i]);
            if (m.find() && vp8Pt == null) vp8Pt = m.group(1);
            Matcher om = opusPat.matcher(lines[i]);
            if (om.find()) opusPts.add(om.group(1));
        }
        Set<String> handledOpusFmtp = new HashSet<>();
        StringBuilder out = new StringBuilder(sdp.length() + 256);
        boolean inAudio = false;
        boolean inVideo = false;
        boolean wroteAudioBw = false;
        boolean wroteVideoBw = false;
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            if (line.startsWith("m=")) {
                inAudio = line.startsWith("m=audio ");
                inVideo = line.startsWith("m=video ");
                wroteAudioBw = false;
                wroteVideoBw = false;
                if (i == mVideoIdx && vp8Pt != null) {
                    String[] parts = line.split(" ");
                    List<String> rebuilt = new ArrayList<>();
                    for (int j = 0; j < Math.min(3, parts.length); j++) rebuilt.add(parts[j]);
                    rebuilt.add(vp8Pt);
                    for (int j = 3; j < parts.length; j++) {
                        if (!parts[j].equals(vp8Pt)) rebuilt.add(parts[j]);
                    }
                    line = TextUtils.join(" ", rebuilt);
                }
                out.append(line).append("\\r\\n");
                continue;
            }
            if (inAudio && line.startsWith("b=AS:")) {
                if (wroteAudioBw) continue;
                out.append("b=AS:42\\r\\n");
                wroteAudioBw = true;
                continue;
            }
            if (inVideo && maxVideoKbps > 0 && line.startsWith("b=AS:")) {
                if (wroteVideoBw) continue;
                out.append("b=AS:").append(maxVideoKbps).append("\\r\\n");
                wroteVideoBw = true;
                continue;
            }
            if (inAudio && line.startsWith("a=ptime:")) {
                out.append("a=ptime:20\\r\\n");
                continue;
            }
            if (inAudio && line.startsWith("c=") && !wroteAudioBw) {
                out.append(line).append("\\r\\n");
                out.append("b=AS:42\\r\\n");
                wroteAudioBw = true;
                continue;
            }
            if (inVideo && maxVideoKbps > 0 && line.startsWith("c=") && !wroteVideoBw) {
                out.append(line).append("\\r\\n");
                out.append("b=AS:").append(maxVideoKbps).append("\\r\\n");
                wroteVideoBw = true;
                continue;
            }
            Matcher fm = fmtpPat.matcher(line);
            if (fm.matches() && opusPts.contains(fm.group(1))) {
                String pt = fm.group(1);
                handledOpusFmtp.add(pt);
                out.append("a=fmtp:").append(pt).append(" ").append(mergeOpusFmtp(fm.group(2))).append("\\r\\n");
                continue;
            }
            out.append(line).append("\\r\\n");
            Matcher om = opusPat.matcher(line);
            if (om.find() && opusPts.contains(om.group(1))) {
                String pt = om.group(1);
                boolean hasLater = false;
                for (int k = i + 1; k < lines.length; k++) {
                    if (lines[k].startsWith("m=")) break;
                    if (lines[k].startsWith("a=fmtp:" + pt + " ")) { hasLater = true; break; }
                }
                if (!hasLater && !handledOpusFmtp.contains(pt)) {
                    handledOpusFmtp.add(pt);
                    out.append("a=fmtp:").append(pt).append(" ").append(mergeOpusFmtp("")).append("\\r\\n");
                }
            }
        }
        return out.toString();
    }

    private void emitOfferSignal(boolean iceRestart, SessionDescription desc) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "offer");
            payload.put("sdp", desc.description);
            emitSignal(iceRestart ? "restart" : "offer", payload, "");
        } catch (Throwable ignored) {}
    }

    private void createAndSendOffer(final boolean iceRestart) {
        if (peerConnection == null || ending) return;
        final PeerConnection pc = peerConnection;
        MediaConstraints constraints = new MediaConstraints();
        constraints.mandatory.add(new MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"));
        constraints.mandatory.add(new MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"));
        if (iceRestart) {
            constraints.mandatory.add(new MediaConstraints.KeyValuePair("IceRestart", "true"));
        }
        pc.createOffer(new SimpleSdpObserver() {
            @Override
            public void onCreateSuccess(final SessionDescription sdp) {
                if (ending || peerConnection != pc) return;
                String tuned = preferVp8AndCapBitrate(sdp.description, 1150);
                final SessionDescription next = new SessionDescription(sdp.type, tuned);
                pc.setLocalDescription(new SimpleSdpObserver() {
                    @Override
                    public void onSetSuccess() {
                        emitOfferSignal(iceRestart, next);
                    }
                    @Override
                    public void onSetFailure(String e) {
                        if (ending || peerConnection != pc) return;
                        pc.setLocalDescription(new SimpleSdpObserver() {
                            @Override
                            public void onSetSuccess() {
                                emitOfferSignal(iceRestart, sdp);
                            }
                        }, sdp);
                    }
                }, next);
            }
        }, constraints);
    }

    private void applyRemoteOfferAndAnswer(String type, String sdp) {
        if (peerConnection == null || ending || sdp == null || sdp.isEmpty()) return;
        PeerConnection.SignalingState sigState = peerConnection.signalingState();
        if (sigState == PeerConnection.SignalingState.HAVE_LOCAL_OFFER) {
            boolean polite = (!myUid.isEmpty() && !peerUid.isEmpty()) ? (myUid.compareTo(peerUid) < 0) : "callee".equals(role);
            if (!polite) {
                return;
            }
            SessionDescription rollbackDesc = new SessionDescription(SessionDescription.Type.ROLLBACK, "");
            peerConnection.setLocalDescription(new SimpleSdpObserver() {
                @Override
                public void onSetSuccess() {
                    mainHandler.post(() -> applyRemoteOfferInternal(type, sdp));
                }
                @Override
                public void onSetFailure(String e) {
                    mainHandler.post(() -> {
                        if (peerConnection != null && !ending && peerConnection.signalingState() != PeerConnection.SignalingState.HAVE_LOCAL_OFFER) {
                            applyRemoteOfferInternal(type, sdp);
                        }
                    });
                }
            }, rollbackDesc);
            return;
        }
        applyRemoteOfferInternal(type, sdp);
    }

    private void emitAnswerSignal(SessionDescription desc) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "answer");
            payload.put("sdp", desc.description);
            emitSignal("answer", payload, "");
        } catch (Throwable ignored) {}
    }

    private void applyRemoteOfferInternal(String type, String sdp) {
        if (peerConnection == null || ending || sdp == null || sdp.isEmpty()) return;
        final PeerConnection pc = peerConnection;
        offerApplied = true;
        SessionDescription remoteDesc = new SessionDescription(
            "offer".equalsIgnoreCase(type) ? SessionDescription.Type.OFFER : SessionDescription.Type.PRANSWER,
            sdp
        );
        pc.setRemoteDescription(new SimpleSdpObserver() {
            @Override
            public void onSetSuccess() {
                if (ending || peerConnection != pc) return;
                hasRemoteDescription = true;
                flushPendingRemoteIce();
                MediaConstraints constraints = new MediaConstraints();
                constraints.mandatory.add(new MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"));
                constraints.mandatory.add(new MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"));
                pc.createAnswer(new SimpleSdpObserver() {
                    @Override
                    public void onCreateSuccess(final SessionDescription answer) {
                        if (ending || peerConnection != pc) return;
                        String tuned = preferVp8AndCapBitrate(answer.description, 1150);
                        final SessionDescription next = new SessionDescription(answer.type, tuned);
                        pc.setLocalDescription(new SimpleSdpObserver() {
                            @Override
                            public void onSetSuccess() {
                                emitAnswerSignal(next);
                            }
                            @Override
                            public void onSetFailure(String e) {
                                if (ending || peerConnection != pc) return;
                                pc.setLocalDescription(new SimpleSdpObserver() {
                                    @Override
                                    public void onSetSuccess() {
                                        emitAnswerSignal(answer);
                                    }
                                }, answer);
                            }
                        }, next);
                    }
                }, constraints);
            }
        }, remoteDesc);
    }

    private void handleIncomingSignal(String rawJson) {
        if (ending || rawJson == null || rawJson.isEmpty()) return;
        try {
            JSONObject msg = new JSONObject(rawJson);
            String sigCallId = msg.optString("callId", "");
            if (!sigCallId.isEmpty() && !sigCallId.equals(callId)) return;
            String type = msg.optString("type", "");
            if ("ringing".equals(type)) {
                peerRinging = true;
                if (!connected && topStatusText != null) {
                    topStatusText.setText("घण्टी बज्दैछ…");
                    avatarStatusText.setText("घण्टी बज्दैछ…");
                }
                return;
            }
            if ("end".equals(type) || "reject".equals(type)) {
                finishCallInternal(false, msg.optString("reason", type));
                return;
            }
            if ("screen_state".equals(type)) {
                JSONObject p = msg.optJSONObject("payload");
                peerScreenSharing = p != null && p.optBoolean("sharing", false);
                updateControlsUi();
                updatePipParams();
                return;
            }
            if ("cam_state".equals(type)) {
                JSONObject p = msg.optJSONObject("payload");
                if (p != null) {
                    peerCameraOff = p.optBoolean("cameraOff", false);
                    if (!peerCameraOff && "video".equals(p.optString("mode"))) {
                        mode = "video";
                    }
                    updateControlsUi();
                    updatePipParams();
                }
                return;
            }
            if ("call_hold".equals(type)) {
                JSONObject p = msg.optJSONObject("payload");
                boolean nextPeerHeld = p != null && p.optBoolean("held", false);
                if (peerHeld != nextPeerHeld) {
                    peerHeld = nextPeerHeld;
                    showNotice(peerHeld ? "साथीले कल होल्डमा राख्नुभएको छ।" : "साथीले कल पुनः सुरु गर्नुभयो।");
                    updateControlsUi();
                }
                return;
            }
            if ("sfu_tracks".equals(type)) {
                JSONObject p = msg.optJSONObject("payload");
                if (p != null && sfuEnabled) {
                    subscribeToRemoteSfuTracks(p);
                }
                return;
            }
            if (sfuActive) {
                // Already upgraded to Cloudflare Realtime SFU — ignore legacy P2P SDP/ICE
                return;
            }
            if ("offer".equals(type) || "restart".equals(type)) {
                JSONObject p = msg.optJSONObject("payload");
                if (p != null) {
                    applyRemoteOfferAndAnswer(p.optString("type", "offer"), p.optString("sdp", ""));
                }
                return;
            }
            if ("answer".equals(type) && peerConnection != null) {
                if (peerConnection.signalingState() != PeerConnection.SignalingState.HAVE_LOCAL_OFFER) {
                    return;
                }
                JSONObject p = msg.optJSONObject("payload");
                if (p != null) {
                    SessionDescription remote = new SessionDescription(SessionDescription.Type.ANSWER, p.optString("sdp", ""));
                    peerConnection.setRemoteDescription(new SimpleSdpObserver() {
                        @Override
                        public void onSetSuccess() {
                            hasRemoteDescription = true;
                            flushPendingRemoteIce();
                        }
                    }, remote);
                }
                return;
            }
            if ("ice".equals(type)) {
                JSONObject p = msg.optJSONObject("payload");
                if (p != null) addRemoteIceJson(p);
                return;
            }
            if ("ice_batch".equals(type)) {
                JSONArray arr = msg.optJSONArray("payload");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject item = arr.optJSONObject(i);
                        if (item != null) addRemoteIceJson(item);
                    }
                }
            }
        } catch (Throwable ignored) {}
    }

    private void addRemoteIceJson(JSONObject c) {
        String cand = c.optString("candidate", "");
        if (cand.isEmpty()) return;
        String sdpMid = c.optString("sdpMid", "");
        int sdpMLineIndex = c.optInt("sdpMLineIndex", 0);
        IceCandidate ice = new IceCandidate(sdpMid, sdpMLineIndex, cand);
        if (peerConnection != null && hasRemoteDescription) {
            try { peerConnection.addIceCandidate(ice); } catch (Throwable ignored) {}
        } else {
            pendingIceQueue.add(ice);
        }
    }

    private void flushPendingRemoteIce() {
        if (peerConnection == null || !hasRemoteDescription) return;
        for (IceCandidate c : pendingIceQueue) {
            try { peerConnection.addIceCandidate(c); } catch (Throwable ignored) {}
        }
        pendingIceQueue.clear();
    }

    private void queueOutgoingIce(IceCandidate c) {
        outgoingIceBatch.add(c);
        if (outgoingIceBatch.size() >= 12) {
            flushOutgoingIceBatch();
            return;
        }
        if (outgoingIceFlushRunnable == null) {
            outgoingIceFlushRunnable = this::flushOutgoingIceBatch;
            mainHandler.postDelayed(outgoingIceFlushRunnable, 120L);
        }
    }

    private void flushOutgoingIceBatch() {
        if (outgoingIceFlushRunnable != null) {
            mainHandler.removeCallbacks(outgoingIceFlushRunnable);
            outgoingIceFlushRunnable = null;
        }
        if (outgoingIceBatch.isEmpty()) return;
        List<IceCandidate> copy = new ArrayList<>(outgoingIceBatch);
        outgoingIceBatch.clear();
        try {
            if (copy.size() == 1) {
                IceCandidate c = copy.get(0);
                JSONObject o = new JSONObject();
                o.put("candidate", c.sdp);
                o.put("sdpMid", c.sdpMid);
                o.put("sdpMLineIndex", c.sdpMLineIndex);
                emitSignal("ice", o, "");
            } else {
                JSONArray arr = new JSONArray();
                for (IceCandidate c : copy) {
                    JSONObject o = new JSONObject();
                    o.put("candidate", c.sdp);
                    o.put("sdpMid", c.sdpMid);
                    o.put("sdpMLineIndex", c.sdpMLineIndex);
                    arr.put(o);
                }
                emitSignal("ice_batch", arr, "");
            }
        } catch (Throwable ignored) {}
    }

    private void emitSignal(String type, Object payload, String reason) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", type);
            ev.put("callId", callId);
            ev.put("toUid", peerUid);
            ev.put("mode", mode);
            if (payload != null) ev.put("payload", payload);
            if (reason != null && !reason.isEmpty()) ev.put("reason", reason);
            MainActivity.emitFromNativeCall("khelghar:native-call-signal", ev.toString());
        } catch (Throwable ignored) {}
    }

    private void emitState(String state, String reason) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("callId", callId);
            ev.put("peerUid", peerUid);
            ev.put("state", state);
            ev.put("mode", mode);
            ev.put("muted", muted);
            ev.put("connected", connected);
            ev.put("startedAt", connectedAtMs);
            if (reason != null && !reason.isEmpty()) ev.put("reason", reason);
            MainActivity.emitFromNativeCall("khelghar:native-call-state", ev.toString());
        } catch (Throwable ignored) {}
    }

    private void showCallWaitingUi(String wCallId, String wChatId, String wPeerUid, String wCallerName, String wMode) {
        if (ending || wCallId == null || wCallId.isEmpty() || wCallId.equals(callId)) return;
        waitingCallId = wCallId;
        waitingChatId = wChatId != null ? wChatId : "";
        waitingPeerUid = wPeerUid != null ? wPeerUid : "";
        waitingCallerName = (wCallerName != null && !wCallerName.trim().isEmpty()) ? wCallerName.trim() : "साथी";
        waitingMode = "video".equalsIgnoreCase(wMode) ? "video" : "audio";
        if (waitingTitleText != null) {
            waitingTitleText.setText(("video".equals(waitingMode) ? "📹 " : "📞 ") + "अर्को कल आउँदैछ: " + waitingCallerName);
        }
        if (waitingBanner != null) {
            waitingBanner.setVisibility(View.VISIBLE);
        }
    }

    private void hideCallWaitingUi(String wCallId) {
        if (wCallId != null && !wCallId.isEmpty() && !wCallId.equals(waitingCallId)) return;
        waitingCallId = "";
        waitingChatId = "";
        waitingPeerUid = "";
        waitingCallerName = "";
        if (waitingBanner != null) {
            waitingBanner.setVisibility(View.GONE);
        }
    }

    private void handleWaitingDecision(String decision) {
        String wId = waitingCallId;
        String wChat = waitingChatId;
        String wPeer = waitingPeerUid;
        String wName = waitingCallerName;
        String wMod = waitingMode;
        hideCallWaitingUi(wId);
        if (wId == null || wId.isEmpty()) return;
        try {
            JSONObject ev = new JSONObject();
            ev.put("action", decision);
            ev.put("callId", wId);
            ev.put("chatId", wChat);
            ev.put("peerUid", wPeer);
            ev.put("callerName", wName);
            ev.put("mode", wMod);
            MainActivity.emitFromNativeCall("khelghar:native-waiting-action", ev.toString());
        } catch (Throwable ignored) {}
        if ("decline".equals(decision)) {
            CallActionReceiver.handleDecline(getApplicationContext(), wId, wChat, wPeer);
        }
    }

    private void startOutgoingRingback() {
        if (ringbackRunning || ending || connected) return;
        ringbackRunning = true;
        try {
            ringbackTone = new ToneGenerator(AudioManager.STREAM_VOICE_CALL, 42);
        } catch (Throwable ignored) {
            ringbackTone = null;
        }
        ringbackRunnable = new Runnable() {
            @Override
            public void run() {
                if (!ringbackRunning || ending || connected) return;
                if (peerRinging && ringbackTone != null) {
                    try {
                        ringbackTone.startTone(ToneGenerator.TONE_SUP_RINGTONE, 1100);
                    } catch (Throwable ignored) {}
                    mainHandler.postDelayed(this, 3600L);
                } else {
                    mainHandler.postDelayed(this, 600L);
                }
            }
        };
        mainHandler.postDelayed(ringbackRunnable, 400L);
    }

    private void stopOutgoingRingback() {
        ringbackRunning = false;
        if (ringbackRunnable != null) {
            mainHandler.removeCallbacks(ringbackRunnable);
            ringbackRunnable = null;
        }
        if (ringbackTone != null) {
            try { ringbackTone.stopTone(); } catch (Throwable ignored) {}
            try { ringbackTone.release(); } catch (Throwable ignored) {}
            ringbackTone = null;
        }
    }

    private void registerNetworkChangeCallback() {
        if (Build.VERSION.SDK_INT < 21 || networkCallback != null) return;
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            NetworkRequest req = new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build();
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    if (!networkInitialSeen) {
                        networkInitialSeen = true;
                        return;
                    }
                    mainHandler.post(() -> {
                        if (!ending && webrtcStarted) {
                            showNotice("नेटवर्क परिवर्तन भयो — कल पुनः जडान हुँदैछ…");
                            if (sfuActive) {
                                scheduleSfuIceRestart();
                            } else {
                                scheduleIceRecovery(true);
                            }
                        }
                    });
                }

                @Override
                public void onLost(Network network) {
                    mainHandler.post(() -> {
                        if (!ending && webrtcStarted) {
                            showNotice("नेटवर्क कमजोर भयो — पुनः जडान खोज्दैछ…");
                        }
                    });
                }
            };
            connectivityManager.registerNetworkCallback(req, networkCallback);
        } catch (Throwable ignored) {}
    }

    private void unregisterNetworkChangeCallback() {
        try {
            if (connectivityManager != null && networkCallback != null) {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            }
        } catch (Throwable ignored) {}
        networkCallback = null;
        connectivityManager = null;
    }

    private void minimizeNativeCall() {
        if ("video".equals(mode) || peerScreenSharing) {
            enterNativePiP();
            return;
        }
        emitState("minimized", "");
        try {
            Intent openMain = new Intent(this, MainActivity.class);
            openMain.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(openMain);
        } catch (Throwable ignored) {
            moveTaskToBack(true);
        }
    }

    private void updatePipParams() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
            Rational ratio = peerScreenSharing ? new Rational(16, 9) : new Rational(9, 16);
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(ratio);
            if (Build.VERSION.SDK_INT >= 31) {
                b.setAutoEnterEnabled(!ending && !launchingScreenShare && ("video".equals(mode) || peerScreenSharing));
                b.setSeamlessResizeEnabled(true);
            }
            setPictureInPictureParams(b.build());
        } catch (Throwable ignored) {}
    }

    private void enterNativePiP() {
        if (Build.VERSION.SDK_INT >= 26 && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
            try {
                Rational ratio = peerScreenSharing ? new Rational(16, 9) : new Rational(9, 16);
                enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(ratio).build());
                return;
            } catch (Throwable ignored) {}
        }
        moveTaskToBack(true);
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!ending && !launchingScreenShare && ("video".equals(mode) || peerScreenSharing)) {
            enterNativePiP();
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        inPiP = isInPictureInPictureMode;
        topBar.setVisibility(inPiP ? View.GONE : (controlsVisible ? View.VISIBLE : View.GONE));
        bottomBar.setVisibility(inPiP ? View.GONE : (controlsVisible ? View.VISIBLE : View.GONE));
        localPipCard.setVisibility(!inPiP && "video".equals(mode) && !cameraOff && !screenSharing ? View.VISIBLE : View.GONE);
        noticeBanner.setVisibility(View.GONE);
    }

    private void finishCallInternal(boolean notifyPeer, String reason) {
        if (ending) return;
        ending = true;
        if (notifyPeer) emitSignal("end", null, reason);
        emitState("ended", reason);
        releaseAllResources();
        finish();
    }

    private void releaseAllResources() {
        if (activeInstance == this) activeInstance = null;
        if (callId.equals(activeCallIdStatic)) activeCallIdStatic = "";
        pendingSignals.clear();
        stopOutgoingRingback();
        unregisterNetworkChangeCallback();
        if (timerRunnable != null) mainHandler.removeCallbacks(timerRunnable);
        if (timeoutRunnable != null) mainHandler.removeCallbacks(timeoutRunnable);
        if (recoveryRunnable != null) mainHandler.removeCallbacks(recoveryRunnable);
        if (statsRunnable != null) mainHandler.removeCallbacks(statsRunnable);
        if (outgoingIceFlushRunnable != null) mainHandler.removeCallbacks(outgoingIceFlushRunnable);
        if (hideNoticeRunnable != null) mainHandler.removeCallbacks(hideNoticeRunnable);
        if (controlsHideRunnable != null) mainHandler.removeCallbacks(controlsHideRunnable);
        if (!sfuSessionId.isEmpty() && !sfuPublishedMids.isEmpty()) {
            try {
                JSONArray closeArr = new JSONArray();
                for (String mid : sfuPublishedMids) {
                    JSONObject mo = new JSONObject();
                    mo.put("mid", mid);
                    closeArr.put(mo);
                }
                JSONObject closeBody = new JSONObject();
                closeBody.put("tracks", closeArr);
                closeBody.put("force", true);
                sfuProxyRequest("PUT", "/sessions/" + sfuSessionId + "/tracks/close", closeBody, (s, r) -> {});
            } catch (Throwable ignored) {}
        }
        sfuPublishedMids.clear();
        sfuSubscribedKeys.clear();
        sfuQueue.clear();
        pendingSfuCallbacks.clear();

        try { stopScreenCapturerOnly(); } catch (Throwable ignored) {}
        try { stopCameraCaptureInternal(); } catch (Throwable ignored) {}
        try { ScreenCaptureService.stopProjectionForegroundOnly(getApplicationContext()); } catch (Throwable ignored) {}
        try { if (remoteVideoTrack != null) remoteVideoTrack.removeSink(remoteRenderer); } catch (Throwable ignored) {}
        try { if (localVideoTrack != null) localVideoTrack.removeSink(localRenderer); } catch (Throwable ignored) {}
        try { if (peerConnection != null) peerConnection.close(); } catch (Throwable ignored) {}
        try { if (peerConnection != null) peerConnection.dispose(); } catch (Throwable ignored) {}
        peerConnection = null;
        try { if (localVideoTrack != null) localVideoTrack.dispose(); } catch (Throwable ignored) {}
        try { if (localVideoSource != null) localVideoSource.dispose(); } catch (Throwable ignored) {}
        try { if (localAudioTrack != null) localAudioTrack.dispose(); } catch (Throwable ignored) {}
        try { if (localAudioSource != null) localAudioSource.dispose(); } catch (Throwable ignored) {}
        try { if (remoteRenderer != null) remoteRenderer.release(); } catch (Throwable ignored) {}
        try { if (localRenderer != null) localRenderer.release(); } catch (Throwable ignored) {}
        try { if (audioDeviceModule != null) audioDeviceModule.release(); } catch (Throwable ignored) {}
        try { if (factory != null) factory.dispose(); } catch (Throwable ignored) {}
        try { if (eglBase != null) eglBase.release(); } catch (Throwable ignored) {}
        localVideoTrack = null; localVideoSource = null;
        localAudioTrack = null; localAudioSource = null;
        remoteVideoTrack = null; audioDeviceModule = null;
        factory = null; eglBase = null;

        try { TelecomCallManager.endCall(callId); } catch (Throwable ignored) {}
        try { CallAudioController.deactivate(getApplicationContext()); } catch (Throwable ignored) {}
        try { CallForegroundService.stop(getApplicationContext()); } catch (Throwable ignored) {}
    }

    @Override
    protected void onDestroy() {
        if (!ending) {
            ending = true;
            emitState("ended", "destroyed");
            releaseAllResources();
        }
        super.onDestroy();
    }

    private static class SimpleSdpObserver implements SdpObserver {
        @Override public void onCreateSuccess(SessionDescription sdp) {}
        @Override public void onSetSuccess() {}
        @Override public void onCreateFailure(String error) {}
        @Override public void onSetFailure(String error) {}
    }

    private static class CallIconView extends View {
        private String icon;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final RectF rect = new RectF();

        CallIconView(Context ctx, String icon, int color) {
            super(ctx);
            this.icon = icon;
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        void setIcon(String nextIcon, int color) {
            this.icon = nextIcon;
            paint.setColor(color);
            invalidate();
        }

        @Override
        protected void onDraw(Canvas c) {
            super.onDraw(c);
            float w = getWidth();
            float h = getHeight();
            float cx = w * 0.5f;
            float cy = h * 0.5f;
            float u = Math.min(w, h) * 0.24f;
            paint.setStrokeWidth(Math.max(3f, u * 0.22f));
            paint.setStyle(Paint.Style.STROKE);
            path.reset();

            if ("mic".equals(icon) || "mic_off".equals(icon)) {
                rect.set(cx - u * 0.42f, cy - u * 0.9f, cx + u * 0.42f, cy + u * 0.2f);
                c.drawRoundRect(rect, u * 0.42f, u * 0.42f, paint);
                rect.set(cx - u * 0.72f, cy - u * 0.2f, cx + u * 0.72f, cy + u * 0.58f);
                c.drawArc(rect, 0f, 180f, false, paint);
                c.drawLine(cx, cy + u * 0.58f, cx, cy + u * 0.95f, paint);
                if ("mic_off".equals(icon)) c.drawLine(cx - u * 0.85f, cy - u * 0.85f, cx + u * 0.85f, cy + u * 0.85f, paint);
            } else if ("speaker".equals(icon) || "earpiece".equals(icon)) {
                path.moveTo(cx - u * 0.75f, cy - u * 0.32f);
                path.lineTo(cx - u * 0.35f, cy - u * 0.32f);
                path.lineTo(cx + u * 0.12f, cy - u * 0.72f);
                path.lineTo(cx + u * 0.12f, cy + u * 0.72f);
                path.lineTo(cx - u * 0.35f, cy + u * 0.32f);
                path.lineTo(cx - u * 0.75f, cy + u * 0.32f);
                path.close();
                c.drawPath(path, paint);
                if ("speaker".equals(icon)) {
                    rect.set(cx - u * 0.15f, cy - u * 0.42f, cx + u * 0.58f, cy + u * 0.42f);
                    c.drawArc(rect, -55f, 110f, false, paint);
                    rect.set(cx - u * 0.25f, cy - u * 0.72f, cx + u * 0.88f, cy + u * 0.72f);
                    c.drawArc(rect, -55f, 110f, false, paint);
                }
            } else if ("cam".equals(icon) || "cam_off".equals(icon)) {
                rect.set(cx - u * 0.88f, cy - u * 0.54f, cx + u * 0.34f, cy + u * 0.54f);
                c.drawRoundRect(rect, u * 0.18f, u * 0.18f, paint);
                path.moveTo(cx + u * 0.34f, cy - u * 0.2f);
                path.lineTo(cx + u * 0.9f, cy - u * 0.52f);
                path.lineTo(cx + u * 0.9f, cy + u * 0.52f);
                path.lineTo(cx + u * 0.34f, cy + u * 0.2f);
                c.drawPath(path, paint);
                if ("cam_off".equals(icon)) c.drawLine(cx - u * 0.9f, cy - u * 0.85f, cx + u * 0.9f, cy + u * 0.85f, paint);
            } else if ("flip".equals(icon)) {
                rect.set(cx - u * 0.72f, cy - u * 0.72f, cx + u * 0.72f, cy + u * 0.72f);
                c.drawArc(rect, 200f, 130f, false, paint);
                c.drawArc(rect, 20f, 130f, false, paint);
                c.drawLine(cx + u * 0.62f, cy - u * 0.24f, cx + u * 0.42f, cy - u * 0.62f, paint);
                c.drawLine(cx - u * 0.62f, cy + u * 0.24f, cx - u * 0.42f, cy + u * 0.62f, paint);
            } else if ("screen".equals(icon) || "screen_off".equals(icon)) {
                rect.set(cx - u * 0.86f, cy - u * 0.64f, cx + u * 0.86f, cy + u * 0.46f);
                c.drawRoundRect(rect, u * 0.16f, u * 0.16f, paint);
                c.drawLine(cx - u * 0.35f, cy + u * 0.78f, cx + u * 0.35f, cy + u * 0.78f, paint);
                if ("screen_off".equals(icon)) {
                    c.drawLine(cx - u * 0.65f, cy - u * 0.5f, cx + u * 0.65f, cy + u * 0.35f, paint);
                } else {
                    c.drawLine(cx, cy + u * 0.18f, cx, cy - u * 0.34f, paint);
                    c.drawLine(cx - u * 0.26f, cy - u * 0.08f, cx, cy - u * 0.34f, paint);
                    c.drawLine(cx + u * 0.26f, cy - u * 0.08f, cx, cy - u * 0.34f, paint);
                }
            } else if ("hold".equals(icon)) {
                paint.setStyle(Paint.Style.FILL);
                rect.set(cx - u * 0.56f, cy - u * 0.72f, cx - u * 0.16f, cy + u * 0.72f);
                c.drawRoundRect(rect, u * 0.14f, u * 0.14f, paint);
                rect.set(cx + u * 0.16f, cy - u * 0.72f, cx + u * 0.56f, cy + u * 0.72f);
                c.drawRoundRect(rect, u * 0.14f, u * 0.14f, paint);
            } else if ("resume".equals(icon)) {
                paint.setStyle(Paint.Style.FILL);
                path.moveTo(cx - u * 0.42f, cy - u * 0.72f);
                path.lineTo(cx + u * 0.68f, cy);
                path.lineTo(cx - u * 0.42f, cy + u * 0.72f);
                path.close();
                c.drawPath(path, paint);
            } else if ("minimize".equals(icon)) {
                c.drawLine(cx - u * 0.55f, cy - u * 0.12f, cx, cy + u * 0.44f, paint);
                c.drawLine(cx + u * 0.55f, cy - u * 0.12f, cx, cy + u * 0.44f, paint);
            } else if ("hangup".equals(icon)) {
                rect.set(cx - u * 0.96f, cy - u * 0.24f, cx + u * 0.96f, cy + u * 0.88f);
                c.drawArc(rect, 205f, 130f, false, paint);
            }
        }
    }
}
`;

fs.writeFileSync(path.join(mainActivityDir, 'NativeCallActivity.java'), nativeCallActivityCode);
const staleAccessibilityJava = path.join(mainActivityDir, 'RemoteControlAccessibilityService.java');
if (fs.existsSync(staleAccessibilityJava)) fs.unlinkSync(staleAccessibilityJava);

const patchedMainActivity = `package ${pkgName};

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.app.PictureInPictureParams;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Rational;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_CODE = 4201;
    private static final int LOCATION_PERMISSION_CODE = 4202;
    private static final int BLUETOOTH_PERMISSION_CODE = 4203;
    private static final String HELPER_PACKAGE = "com.gchautari.helper";
    private static final Uri HELPER_BRIDGE_URI = Uri.parse("content://com.gchautari.helper.bridge");
    private static final String PERM_PREFS_NAME = "gchautari_perm_prefs";
    private static final String KEY_FULLSCREEN_HANDLED = "fullscreen_intent_handled";
    private static volatile MainActivity activeInstance = null;
    private static volatile boolean foregroundVisible = false;
    private boolean webViewBridgeAttached = false;
    private volatile String pendingRouteJson = "";
    private volatile boolean activeVideoCall = false;
    private volatile boolean activeAudioCall = false;
    private volatile boolean edgeToEdgeVideoUi = false;
    private volatile boolean activeScreenShare = false;
    private volatile boolean suppressNextPiP = false;
    private volatile long suppressPiPUntilMs = 0L;
    private volatile boolean launchingScreenShare = false;
    private volatile long screenShareLaunchAtMs = 0L;
    private volatile Intent pendingProjectionData = null;
    private volatile int pendingProjectionCode = Activity.RESULT_CANCELED;
    private volatile int pendingProjectionRetries = 0;
    private volatile boolean pendingProjectionStarting = false;
    private Runnable pendingCaptureRunnable = null;
    private final java.util.concurrent.atomic.AtomicBoolean frameEvalInFlight = new java.util.concurrent.atomic.AtomicBoolean(false);
    private volatile long frameEvalStartedAtMs = 0L;
    private volatile boolean immersiveFullscreen = false;
    private ActivityResultLauncher<Intent> screenCaptureLauncher;
    private LocationManager locationManager;
    private LocationListener activeLocationListener;
    private Location bestFixLocation;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable locationTimeoutTask;
    private final ExecutorService remoteHelperExecutor = Executors.newSingleThreadExecutor();

    public static boolean isForegroundVisible() {
        MainActivity inst = activeInstance;
        return foregroundVisible && inst != null && !inst.isFinishing() && !inst.isDestroyed();
    }

    public static void notifyIncomingCallToForeground(
        String callId,
        String chatId,
        String peerUid,
        String callerName,
        String mode
    ) {
        MainActivity inst = activeInstance;
        if (inst == null || inst.isFinishing() || inst.isDestroyed()) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("callId", callId != null ? callId : "");
            obj.put("chatId", chatId != null ? chatId : "");
            obj.put("peerUid", peerUid != null ? peerUid : "");
            obj.put("callerName", callerName != null ? callerName : "");
            obj.put("mode", mode != null ? mode : "audio");
            inst.dispatchNativeEvent("khelghar:incoming-call-push", obj.toString());
        } catch (Throwable ignored) {
        }
    }

    public static void notifyCallActionToForeground(String action, String callId) {
        MainActivity inst = activeInstance;
        if (inst == null || inst.isFinishing() || inst.isDestroyed()) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("action", action != null ? action : "");
            obj.put("callId", callId != null ? callId : "");
            obj.put("at", System.currentTimeMillis());
            inst.dispatchNativeEvent("khelghar:native-call-action", obj.toString());
        } catch (Throwable ignored) {
        }
    }

    private boolean isInActiveCall() {
        return activeVideoCall || activeAudioCall || activeScreenShare || CallForegroundService.isRunning();
    }

    private void keepWebViewAliveIfInCall() {
        if (!isInActiveCall()) return;
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView wv = this.bridge.getWebView();
                wv.onResume();
                wv.resumeTimers();
            }
        } catch (Throwable ignored) {
        }
    }

    private void scheduleKeepWebViewAliveIfInCall() {
        if (!isInActiveCall()) return;
        keepWebViewAliveIfInCall();
        mainHandler.postDelayed(this::keepWebViewAliveIfInCall, 150L);
        mainHandler.postDelayed(this::keepWebViewAliveIfInCall, 500L);
    }

    private boolean isPiPSuppressed() {
        return suppressNextPiP || launchingScreenShare || System.currentTimeMillis() < suppressPiPUntilMs;
    }

    private void schedulePendingScreenCapture(long delayMs) {
        if (pendingCaptureRunnable != null) {
            mainHandler.removeCallbacks(pendingCaptureRunnable);
        }
        pendingCaptureRunnable = this::startPendingScreenCaptureIfReady;
        mainHandler.postDelayed(pendingCaptureRunnable, delayMs);
    }

    private void startPendingScreenCaptureIfReady() {
        pendingCaptureRunnable = null;
        final Intent data = pendingProjectionData;
        final int code = pendingProjectionCode;
        if (data == null || code != Activity.RESULT_OK || pendingProjectionStarting) return;
        if (!foregroundVisible) {
            if (pendingProjectionRetries < 20) {
                pendingProjectionRetries += 1;
                schedulePendingScreenCapture(180L);
                return;
            }
            pendingProjectionData = null;
            pendingProjectionCode = Activity.RESULT_CANCELED;
            pendingProjectionRetries = 0;
            activeScreenShare = false;
            suppressNextPiP = false;
            suppressPiPUntilMs = 0L;
            updatePictureInPictureParams();
            dispatchBooleanState("khelghar:native-screen-state", "sharing", false, "एप खुला नभएको कारण Screen share सुरु गर्न सकिएन। कृपया फेरि प्रयास गर्नुहोस्।");
            return;
        }
        pendingProjectionStarting = true;
        pendingProjectionData = null;
        pendingProjectionCode = Activity.RESULT_CANCELED;
        pendingProjectionRetries = 0;
        try {
            ScreenCaptureService.startCapture(getApplicationContext(), code, data);
        } catch (Throwable t) {
            activeScreenShare = false;
            suppressNextPiP = false;
            suppressPiPUntilMs = 0L;
            updatePictureInPictureParams();
            dispatchBooleanState("khelghar:native-screen-state", "sharing", false, "Screen share सुरु गर्न सकिएन (" + t.getClass().getSimpleName() + ")।");
        } finally {
            pendingProjectionStarting = false;
        }
    }

    private void updatePictureInPictureParams() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
            PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(9, 16));
            if (Build.VERSION.SDK_INT >= 31) {
                builder.setAutoEnterEnabled(activeVideoCall && !isPiPSuppressed() && !activeScreenShare);
                builder.setSeamlessResizeEnabled(true);
            }
            setPictureInPictureParams(builder.build());
        } catch (Throwable ignored) {
        }
    }

    private boolean isTrustedHelperInstalled() {
        try {
            PackageManager pm = getPackageManager();
            int match = pm.checkSignatures(getPackageName(), HELPER_PACKAGE);
            return match == PackageManager.SIGNATURE_MATCH;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean isHelperAccessibilityConnected() {
        if (!isTrustedHelperInstalled()) return false;
        try {
            Bundle res = getContentResolver().call(HELPER_BRIDGE_URI, "status", null, null);
            return res != null && res.getBoolean("accessibilityConnected", false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void updateVideoSafeAreaCss(final int topDp, final int bottomDp) {
        try {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            final WebView webView = this.bridge.getWebView();
            final String js = "try{var s=document.documentElement&&document.documentElement.style;if(s){s.setProperty('--gchautari-video-safe-top','"
                + Math.max(0, topDp) + "px');s.setProperty('--gchautari-video-safe-bottom','" + Math.max(0, bottomDp) + "px');}}catch(e){}";
            webView.post(() -> {
                try {
                    webView.evaluateJavascript(js, null);
                } catch (Throwable ignored) {
                }
            });
        } catch (Throwable ignored) {
        }
    }

    private void applyRootWindowInsets() {
        try {
            Window window = getWindow();
            boolean inPip = Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode();
            boolean videoFullScreen = edgeToEdgeVideoUi && !inPip;
            if (window != null) {
                WindowCompat.setDecorFitsSystemWindows(window, false);
                if (Build.VERSION.SDK_INT >= 28) {
                    WindowManager.LayoutParams attrs = window.getAttributes();
                    attrs.layoutInDisplayCutoutMode = (videoFullScreen || immersiveFullscreen)
                        ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                        : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                    window.setAttributes(attrs);
                }
                int barColor = (videoFullScreen || immersiveFullscreen || inPip)
                    ? Color.TRANSPARENT
                    : Color.parseColor("#0E141B");
                window.setStatusBarColor(barColor);
                window.setNavigationBarColor(barColor);
                View decor = window.getDecorView();
                decor.setBackgroundColor(Color.parseColor((videoFullScreen || inPip) ? "#000000" : "#0E141B"));
                WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, decor);
                if (insetsController != null) {
                    insetsController.setAppearanceLightStatusBars(false);
                    insetsController.setAppearanceLightNavigationBars(false);
                    if (immersiveFullscreen) {
                        insetsController.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        insetsController.hide(WindowInsetsCompat.Type.systemBars());
                    } else {
                        insetsController.show(WindowInsetsCompat.Type.systemBars());
                    }
                }
            }
            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(Color.parseColor((videoFullScreen || inPip) ? "#000000" : "#0E141B"));
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                    boolean pipNow = Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode();
                    if (immersiveFullscreen || pipNow) {
                        v.setPadding(0, 0, 0, 0);
                        updateVideoSafeAreaCss(0, 0);
                        return WindowInsetsCompat.CONSUMED;
                    }
                    Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    if (edgeToEdgeVideoUi) {
                        float density = getResources().getDisplayMetrics().density;
                        if (density <= 0f) density = 1f;
                        int topDp = Math.round(bars.top / density);
                        int bottomDp = Math.round(Math.max(bars.bottom, ime.bottom) / density);
                        v.setPadding(0, 0, 0, 0);
                        updateVideoSafeAreaCss(topDp, bottomDp);
                        return windowInsets;
                    }
                    updateVideoSafeAreaCss(0, 0);
                    int bottom = Math.max(bars.bottom, ime.bottom);
                    v.setPadding(bars.left, bars.top, bars.right, bottom);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(contentView);
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        try {
            registerPlugin(SafePushNotificationsPlugin.class);
        } catch (Throwable ignored) {
        }

        super.onCreate(savedInstanceState);
        applyRootWindowInsets();

        screenCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                long elapsedMs = System.currentTimeMillis() - screenShareLaunchAtMs;
                launchingScreenShare = false;
                suppressNextPiP = false;
                suppressPiPUntilMs = System.currentTimeMillis() + 3000L;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    activeScreenShare = true;
                    pendingProjectionCode = result.getResultCode();
                    pendingProjectionData = result.getData();
                    pendingProjectionRetries = 0;
                    updatePictureInPictureParams();
                    schedulePendingScreenCapture(180L);
                } else {
                    if (pendingCaptureRunnable != null) {
                        mainHandler.removeCallbacks(pendingCaptureRunnable);
                        pendingCaptureRunnable = null;
                    }
                    pendingProjectionData = null;
                    pendingProjectionCode = Activity.RESULT_CANCELED;
                    pendingProjectionRetries = 0;
                    pendingProjectionStarting = false;
                    activeScreenShare = false;
                    updatePictureInPictureParams();
                    String msg = (elapsedMs > 0 && elapsedMs < 350L)
                        ? "Screen share संवाद सिस्टमले तुरुन्त बन्द गर्यो। कृपया फेरि थिच्नुहोस् वा अर्को एप ओवरले बन्द गर्नुहोस्।"
                        : "Screen share अनुमति अस्वीकृत गरियो।";
                    dispatchBooleanState("khelghar:native-screen-state", "sharing", false, msg);
                }
            }
        );

        ScreenCaptureService.setFrameListener(new ScreenCaptureService.FrameListener() {
            @Override
            public void onStarted(int width, int height) {
                activeScreenShare = true;
                frameEvalInFlight.set(false);
                updatePictureInPictureParams();
                dispatchBooleanState("khelghar:native-screen-state", "sharing", true, null);
            }

            @Override
            public void onFrame(String base64Jpeg, int width, int height) {
                try {
                    if (MainActivity.this.bridge == null || MainActivity.this.bridge.getWebView() == null || isFinishing() || isDestroyed()) {
                        return;
                    }
                    long now = System.currentTimeMillis();
                    if (frameEvalInFlight.get() && now - frameEvalStartedAtMs < 400L) {
                        return;
                    }
                    frameEvalInFlight.set(true);
                    frameEvalStartedAtMs = now;
                    final String safeDataUrlLiteral = JSONObject.quote("data:image/jpeg;base64," + base64Jpeg);
                    final String js = "try{var u=" + safeDataUrlLiteral + ";if(window.__gchautariOnScreenFrame){window.__gchautariOnScreenFrame(u,"
                        + width + "," + height + ");}else{window.dispatchEvent(new CustomEvent('khelghar:native-screen-frame',{detail:{dataUrl:u,width:"
                        + width + ",height:" + height + "}}));}}catch(_e){}";
                    MainActivity.this.bridge.getWebView().post(() -> {
                        try {
                            if (!isFinishing() && !isDestroyed() && MainActivity.this.bridge != null && MainActivity.this.bridge.getWebView() != null) {
                                MainActivity.this.bridge.getWebView().evaluateJavascript(js, _ignored -> frameEvalInFlight.set(false));
                            } else {
                                frameEvalInFlight.set(false);
                            }
                        } catch (Throwable ignored) {
                            frameEvalInFlight.set(false);
                        }
                    });
                } catch (Throwable ignored) {
                    frameEvalInFlight.set(false);
                }
            }

            @Override
            public void onError(String message) {
                activeScreenShare = false;
                frameEvalInFlight.set(false);
                updatePictureInPictureParams();
                dispatchBooleanState("khelghar:native-screen-state", "sharing", false, message);
            }

            @Override
            public void onStopped() {
                activeScreenShare = false;
                frameEvalInFlight.set(false);
                updatePictureInPictureParams();
                dispatchBooleanState("khelghar:native-screen-state", "sharing", false, null);
            }
        });

        RemoteHelpOverlayService.setStopListener(() -> {
            try {
                JSONObject obj = new JSONObject();
                obj.put("reason", "local_stop");
                dispatchNativeEvent("khelghar:remote-help-stopped", obj.toString());
            } catch (Throwable ignored) {
            }
        });

        IncomingCallHelper.ensureNotificationChannels(this);
        TelecomCallManager.registerPhoneAccount(getApplicationContext());
        TelecomCallManager.setListener(new TelecomCallManager.Listener() {
            @Override
            public void onTelecomAnswer(String callId, String chatId, String peerUid, String callerName, String mode) {
                try {
                    JSONObject detail = new JSONObject();
                    detail.put("action", "accept_call");
                    detail.put("callId", callId != null ? callId : "");
                    detail.put("chatId", chatId != null ? chatId : "");
                    detail.put("peerUid", peerUid != null ? peerUid : "");
                    detail.put("callerName", callerName != null ? callerName : "");
                    detail.put("mode", mode != null ? mode : "audio");
                    detail.put("at", System.currentTimeMillis());
                    pendingRouteJson = detail.toString();
                    dispatchNativeEvent("khelghar:open-chat", pendingRouteJson);
                    dispatchNativeEvent("khelghar:native-call-action", pendingRouteJson);

                    Intent openUi = new Intent(getApplicationContext(), MainActivity.class);
                    openUi.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    openUi.putExtra("pendingAction", "accept_call");
                    openUi.putExtra("callId", callId != null ? callId : "");
                    openUi.putExtra("chatId", chatId != null ? chatId : "");
                    openUi.putExtra("peerUid", peerUid != null ? peerUid : "");
                    openUi.putExtra("callerName", callerName != null ? callerName : "");
                    openUi.putExtra("mode", mode != null ? mode : "audio");
                    startActivity(openUi);
                } catch (Throwable ignored) {
                }
            }

            @Override
            public void onTelecomDisconnect(String callId, String chatId, String peerUid, boolean isReject) {
                try {
                    CallForegroundService.stop(getApplicationContext());
                    JSONObject detail = new JSONObject();
                    detail.put("action", "hangup_call");
                    detail.put("callId", callId != null ? callId : "");
                    detail.put("chatId", chatId != null ? chatId : "");
                    detail.put("peerUid", peerUid != null ? peerUid : "");
                    detail.put("rejected", isReject);
                    detail.put("at", System.currentTimeMillis());
                    dispatchNativeEvent("khelghar:native-call-action", detail.toString());
                } catch (Throwable ignored) {
                }
            }

            @Override
            public void onTelecomHoldChanged(String callId, boolean held) {
                NativeCallActivity.setHeldFromTelecom(callId, held);
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("interrupted", held);
                    obj.put("reason", held ? "telecom_hold" : "telecom_resume");
                    dispatchNativeEvent("khelghar:audio-interruption", obj.toString());
                } catch (Throwable ignored) {
                }
            }

            @Override
            public void onTelecomAudioRoute(String route) {
                CallAudioController.setRouteFromTelecom(getApplicationContext(), route);
            }
        });
        CallAudioController.setListener(new CallAudioController.Listener() {
            @Override
            public void onAudioRouteChanged(String stateJson) {
                dispatchNativeEvent("khelghar:audio-route-changed", stateJson);
            }

            @Override
            public void onAudioInterruptionChanged(boolean nowInterrupted, String reason) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("interrupted", nowInterrupted);
                    obj.put("reason", reason != null ? reason : "");
                    dispatchNativeEvent("khelghar:audio-interruption", obj.toString());
                } catch (Throwable ignored) {
                }
            }
        });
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

        syncPersistedPermissionFlags();
        dispatchRouteIntent(getIntent());
    }

    private boolean checkRawFullScreenIntentAllowed() {
        try {
            if (Build.VERSION.SDK_INT < 34) return true;
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            return manager != null && manager.canUseFullScreenIntent();
        } catch (Throwable ignored) {
            return true;
        }
    }

    private boolean isFullScreenHandledStored() {
        try {
            SharedPreferences prefs = getSharedPreferences(PERM_PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getBoolean(KEY_FULLSCREEN_HANDLED, false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void setFullScreenHandledStored() {
        try {
            SharedPreferences prefs = getSharedPreferences(PERM_PREFS_NAME, Context.MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_FULLSCREEN_HANDLED, false)) {
                prefs.edit().putBoolean(KEY_FULLSCREEN_HANDLED, true).apply();
            }
        } catch (Throwable ignored) {
        }
    }

    private void syncPersistedPermissionFlags() {
        if (checkRawFullScreenIntentAllowed()) {
            setFullScreenHandledStored();
        }
    }

    private void dispatchBooleanState(String eventName, String key, boolean value, String errorMsg) {
        try {
            JSONObject obj = new JSONObject();
            obj.put(key, value);
            if (errorMsg != null && !errorMsg.isEmpty()) {
                obj.put("error", errorMsg);
            }
            dispatchNativeEvent(eventName, obj.toString());
        } catch (Throwable ignored) {
        }
    }

    private void dispatchNativeEvent(String eventName, String jsonDetail) {
        try {
            if (this.bridge == null || this.bridge.getWebView() == null || isFinishing() || isDestroyed()) return;
            final String safeEvent = JSONObject.quote(eventName);
            final String safeJson = JSONObject.quote(jsonDetail);
            final String js = "try{window.dispatchEvent(new CustomEvent(JSON.parse(" + safeEvent + "),{detail:JSON.parse(" + safeJson + ")}));}catch(_e){}";
            this.bridge.getWebView().post(() -> {
                try {
                    if (!isFinishing() && !isDestroyed() && this.bridge != null && this.bridge.getWebView() != null) {
                        this.bridge.getWebView().evaluateJavascript(js, null);
                    }
                } catch (Throwable ignored) {
                }
            });
        } catch (Throwable ignored) {
        }
    }

    private void stopLocationUpdates() {
        try {
            if (locationTimeoutTask != null) mainHandler.removeCallbacks(locationTimeoutTask);
        } catch (Throwable ignored) {}
        locationTimeoutTask = null;
        try {
            if (locationManager != null && activeLocationListener != null) {
                locationManager.removeUpdates(activeLocationListener);
            }
        } catch (Throwable ignored) {}
        activeLocationListener = null;
    }

    private void emitLocationResult(boolean ok, Location loc, String errMsg) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            if (ok && loc != null) {
                obj.put("lat", loc.getLatitude());
                obj.put("lng", loc.getLongitude());
                obj.put("accuracy", Math.round(loc.getAccuracy()));
                obj.put("provider", loc.getProvider() != null ? loc.getProvider() : "gps");
                obj.put("timestamp", System.currentTimeMillis());
            } else {
                obj.put("error", errMsg != null ? errMsg : "लोकेसन पाउन सकिएन।");
            }
            dispatchNativeEvent("khelghar:native-location", obj.toString());
        } catch (Throwable ignored) {
        }
    }

    @SuppressWarnings("MissingPermission")
    private void beginAccurateLocationFix() {
        stopLocationUpdates();
        bestFixLocation = null;
        try {
            locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (locationManager == null) {
                emitLocationResult(false, null, "Location सेवा उपलब्ध छैन।");
                return;
            }
            boolean gpsEnabled = locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER);
            boolean netEnabled = locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            if (!gpsEnabled && !netEnabled) {
                emitLocationResult(false, null, "मोबाइलको GPS / Location अन गर्नुहोस्।");
                return;
            }

            long now = System.currentTimeMillis();
            for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try {
                    Location last = locationManager.getLastKnownLocation(p);
                    if (last != null && (now - last.getTime()) < 45000L) {
                        if (bestFixLocation == null || last.getAccuracy() < bestFixLocation.getAccuracy()) {
                            bestFixLocation = last;
                        }
                    }
                } catch (Throwable ignored) {}
            }
            if (bestFixLocation != null && bestFixLocation.getAccuracy() <= 15f) {
                emitLocationResult(true, bestFixLocation, "");
                return;
            }

            activeLocationListener = new LocationListener() {
                @Override
                public void onLocationChanged(Location loc) {
                    if (loc == null) return;
                    if (bestFixLocation == null || loc.getAccuracy() <= bestFixLocation.getAccuracy() || !loc.hasAccuracy()) {
                        bestFixLocation = loc;
                    }
                    if (loc.hasAccuracy() && loc.getAccuracy() <= 18f) {
                        Location done = bestFixLocation;
                        stopLocationUpdates();
                        emitLocationResult(true, done, "");
                    }
                }

                @Override
                public void onProviderDisabled(String provider) {}

                @Override
                public void onProviderEnabled(String provider) {}
            };

            if (gpsEnabled) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 500L, 0f, activeLocationListener, Looper.getMainLooper());
            }
            if (netEnabled) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 500L, 0f, activeLocationListener, Looper.getMainLooper());
            }

            locationTimeoutTask = () -> {
                Location best = bestFixLocation;
                stopLocationUpdates();
                if (best != null) {
                    emitLocationResult(true, best, "");
                } else {
                    emitLocationResult(false, null, "GPS सिग्नल मिलेन। खुल्ला ठाउँमा फेरि प्रयास गर्नुहोस्।");
                }
            };
            mainHandler.postDelayed(locationTimeoutTask, 9000L);
        } catch (Throwable t) {
            stopLocationUpdates();
            emitLocationResult(false, null, "लोकेसन पढ्न सकिएन।");
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == LOCATION_PERMISSION_CODE) {
            boolean granted = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                beginAccurateLocationFix();
            } else {
                emitLocationResult(false, null, "Location अनुमति अस्वीकृत गरियो।");
            }
        } else if (requestCode == NOTIFICATION_PERMISSION_CODE) {
            dispatchBooleanState("khelghar:permission-updated", "notificationGranted", Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED, null);
        } else if (requestCode == BLUETOOTH_PERMISSION_CODE) {
            boolean granted = CallAudioController.hasBluetoothPermission(getApplicationContext());
            dispatchBooleanState("khelghar:permission-updated", "bluetoothGranted", granted, null);
            if (granted) {
                CallAudioController.setRoute(getApplicationContext(), "auto");
            }
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        activeInstance = this;
        foregroundVisible = true;
    }

    @Override
    public void onResume() {
        super.onResume();
        activeInstance = this;
        foregroundVisible = true;
        if (!launchingScreenShare && System.currentTimeMillis() >= suppressPiPUntilMs) {
            suppressNextPiP = false;
        }
        updatePictureInPictureParams();
        applyRootWindowInsets();
        syncPersistedPermissionFlags();
        if (pendingProjectionData != null && pendingProjectionCode == Activity.RESULT_OK && !pendingProjectionStarting) {
            schedulePendingScreenCapture(120L);
        }
    }

    @Override
    public void onPause() {
        foregroundVisible = false;
        super.onPause();
        scheduleKeepWebViewAliveIfInCall();
    }

    @Override
    public void onStop() {
        foregroundVisible = false;
        super.onStop();
        scheduleKeepWebViewAliveIfInCall();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyRootWindowInsets();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        applyRootWindowInsets();
        dispatchBooleanState("khelghar:pip-changed", "inPiP", isInPictureInPictureMode, null);
        scheduleKeepWebViewAliveIfInCall();
    }

    @Override
    public void onDestroy() {
        foregroundVisible = false;
        if (activeInstance == this) {
            activeInstance = null;
        }
        stopLocationUpdates();
        try { remoteHelperExecutor.shutdownNow(); } catch (Throwable ignored) {}
        if (isFinishing() && !NativeCallActivity.isCallActive()) {
            TelecomCallManager.setListener(null);
            CallAudioController.setListener(null);
            CallAudioController.deactivate(getApplicationContext());
            CallForegroundService.stop(getApplicationContext());
            ScreenCaptureService.setFrameListener(null);
            ScreenCaptureService.stopCapture(getApplicationContext());
            RemoteHelpOverlayService.stopSession(getApplicationContext(), false);
        }
        super.onDestroy();
    }

    public static void emitFromNativeCall(final String eventName, final String jsonPayload) {
        final MainActivity inst = activeInstance;
        if (inst != null) {
            inst.dispatchNativeEvent(eventName, jsonPayload);
        }
    }

    @Override
    protected void load() {
        super.load();
        applyRootWindowInsets();
        attachWebViewBridge();
    }

    private void attachWebViewBridge() {
        if (webViewBridgeAttached) return;
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                webView.setBackgroundColor(Color.parseColor("#0E141B"));
                webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
                webView.setVerticalScrollBarEnabled(false);
                webView.setHorizontalScrollBarEnabled(false);
                webView.setHapticFeedbackEnabled(true);
                if (Build.VERSION.SDK_INT >= 26) {
                    try {
                        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                    } catch (Throwable ignored) {
                    }
                }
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

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        try {
            if (activeVideoCall && !isPiPSuppressed() && !activeScreenShare && Build.VERSION.SDK_INT >= 26 &&
                getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) &&
                !isInPictureInPictureMode()) {
                PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(9, 16));
                if (Build.VERSION.SDK_INT >= 31) {
                    builder.setAutoEnterEnabled(true).setSeamlessResizeEnabled(true);
                }
                enterPictureInPictureMode(builder.build());
            } else {
                keepWebViewAliveIfInCall();
            }
        } catch (Throwable ignored) {
        }
    }

    private static String firstNonEmpty(String... values) {
        if (values == null) return "";
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) return v.trim();
        }
        return "";
    }

    private void dispatchRouteIntent(Intent intent) {
        if (intent == null) return;
        try {
            String pendingAction = firstNonEmpty(intent.getStringExtra("pendingAction"));
            String callId = firstNonEmpty(intent.getStringExtra("callId"));
            String chatId = firstNonEmpty(intent.getStringExtra("chatId"));
            String peerUid = firstNonEmpty(
                intent.getStringExtra("peerUid"),
                intent.getStringExtra("actorUid"),
                intent.getStringExtra("callerUid")
            );
            String callerName = firstNonEmpty(intent.getStringExtra("callerName"), intent.getStringExtra("fromName"));
            String mode = firstNonEmpty(intent.getStringExtra("mode"));

            if ("resume_call".equals(pendingAction) && NativeCallActivity.isCallActive()) {
                NativeCallActivity.bringToFront(this);
                return;
            }
            if ("accept_call".equals(pendingAction)) {
                IncomingCallHelper.dismissIncomingCall(getApplicationContext(), callId, false);
            }

            Uri data = intent.getData();
            if (data != null && "gchautari".equals(data.getScheme())) {
                String host = data.getHost();
                if ("add".equals(host)) {
                    String uname = firstNonEmpty(data.getQueryParameter("u"), data.getQueryParameter("username"), data.getLastPathSegment());
                    if (!uname.isEmpty()) {
                        JSONObject dl = new JSONObject();
                        dl.put("action", "add_friend");
                        dl.put("username", uname);
                        dl.put("at", System.currentTimeMillis());
                        pendingRouteJson = dl.toString();
                        dispatchNativeEvent("khelghar:deep-link", pendingRouteJson);
                        return;
                    }
                }
                if ("chat".equals(host) || "call".equals(host)) {
                    String pathSeg = data.getLastPathSegment();
                    if (peerUid.isEmpty() && pathSeg != null) {
                        peerUid = pathSeg;
                    }
                    String queryChat = data.getQueryParameter("chatId");
                    if (chatId.isEmpty() && queryChat != null) {
                        chatId = queryChat;
                    }
                }
            }
            if (chatId.isEmpty() && peerUid.isEmpty() && callId.isEmpty()) return;

            JSONObject detail = new JSONObject();
            if (!chatId.isEmpty()) detail.put("chatId", chatId);
            if (!peerUid.isEmpty()) detail.put("peerUid", peerUid);
            if (!callId.isEmpty()) detail.put("callId", callId);
            if (!callerName.isEmpty()) detail.put("callerName", callerName);
            if (!mode.isEmpty()) detail.put("mode", mode);
            if (!pendingAction.isEmpty()) detail.put("action", pendingAction);
            detail.put("at", System.currentTimeMillis());

            pendingRouteJson = detail.toString();

            if (this.bridge == null || this.bridge.getWebView() == null) return;
            final String safeJsonLiteral = JSONObject.quote(pendingRouteJson);
            final String js = "try{window.dispatchEvent(new CustomEvent('khelghar:open-chat',{detail:JSON.parse(" + safeJsonLiteral + ")}));}catch(_e){}";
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
        public String consumePendingRoute() {
            String value = pendingRouteJson;
            pendingRouteJson = "";
            return value != null ? value : "";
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
        public boolean isIgnoringBatteryOptimizations() {
            try {
                if (Build.VERSION.SDK_INT < 23) return true;
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 23) return;
                try {
                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Throwable ignored) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        startActivity(fallback);
                    } catch (Throwable ignored2) {
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean hasNotificationPermission() {
            try {
                if (Build.VERSION.SDK_INT < 33) return true;
                return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            } catch (Throwable ignored) {
                return true;
            }
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33 &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_CODE);
                    }
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean canUseFullScreenIntent() {
            boolean allowed = checkRawFullScreenIntentAllowed();
            if (allowed) {
                setFullScreenHandledStored();
            }
            return allowed;
        }

        @JavascriptInterface
        public boolean isFullScreenIntentHandled() {
            if (checkRawFullScreenIntentAllowed()) {
                setFullScreenHandledStored();
                return true;
            }
            return isFullScreenHandledStored();
        }

        @JavascriptInterface
        public void markFullScreenIntentHandled() {
            setFullScreenHandledStored();
        }

        @JavascriptInterface
        public void openFullScreenIntentSettings() {
            setFullScreenHandledStored();
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 34) return;
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Throwable ignored) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void clearChatPush(final String chatId) {
            try {
                IncomingCallHelper.dismissChatNotification(getApplicationContext(), chatId);
            } catch (Throwable ignored) {
            }
        }

        @JavascriptInterface
        public void setCallAudioMode(final boolean active, final boolean speakerOn) {
            if (active) {
                CallAudioController.activate(getApplicationContext(), activeVideoCall, speakerOn ? "speaker" : "auto");
            } else {
                CallAudioController.deactivate(getApplicationContext());
            }
        }

        @JavascriptInterface
        public void setCallAudioState(final boolean active, final boolean isVideo, final String preferredRoute) {
            if (active) {
                activeAudioCall = true;
                activeVideoCall = isVideo;
                CallAudioController.activate(getApplicationContext(), isVideo, preferredRoute);
                runOnUiThread(() -> {
                    try { setVolumeControlStream(AudioManager.STREAM_VOICE_CALL); } catch (Throwable ignored) {}
                    updatePictureInPictureParams();
                });
            } else {
                activeAudioCall = false;
                activeVideoCall = false;
                edgeToEdgeVideoUi = false;
                CallAudioController.deactivate(getApplicationContext());
                runOnUiThread(() -> {
                    try { setVolumeControlStream(AudioManager.USE_DEFAULT_STREAM_TYPE); } catch (Throwable ignored) {}
                    updatePictureInPictureParams();
                    applyRootWindowInsets();
                });
            }
        }

        @JavascriptInterface
        public void reapplyAudioRoute() {
            CallAudioController.reapply(getApplicationContext());
        }

        @JavascriptInterface
        public void setAudioRoute(final String route) {
            CallAudioController.setRoute(getApplicationContext(), route);
        }

        @JavascriptInterface
        public String getAudioRouteState() {
            return CallAudioController.getStateJson(getApplicationContext());
        }

        @JavascriptInterface
        public boolean hasBluetoothPermission() {
            return CallAudioController.hasBluetoothPermission(getApplicationContext());
        }

        @JavascriptInterface
        public void requestBluetoothPermission() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 31 &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.BLUETOOTH_CONNECT}, BLUETOOTH_PERMISSION_CODE);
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
        public void setActiveAudioCall(final boolean active) {
            activeAudioCall = active;
            runOnUiThread(() -> {
                try {
                    setVolumeControlStream(active ? AudioManager.STREAM_VOICE_CALL : AudioManager.USE_DEFAULT_STREAM_TYPE);
                } catch (Throwable ignored) {}
                updatePictureInPictureParams();
            });
        }

        @JavascriptInterface
        public void setActiveVideoCall(final boolean active) {
            edgeToEdgeVideoUi = active;
            activeVideoCall = active;
            runOnUiThread(() -> {
                updatePictureInPictureParams();
                applyRootWindowInsets();
            });
        }

        @JavascriptInterface
        public void setActiveScreenShare(final boolean active) {
            activeScreenShare = active;
            runOnUiThread(() -> updatePictureInPictureParams());
        }

        @JavascriptInterface
        public void moveToBackground() {
            runOnUiThread(() -> {
                try {
                    moveTaskToBack(true);
                    keepWebViewAliveIfInCall();
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setImmersiveMode(final boolean enabled) {
            runOnUiThread(() -> {
                immersiveFullscreen = enabled;
                applyRootWindowInsets();
            });
        }

        @JavascriptInterface
        public void enterVideoPiP() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 26 &&
                        getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                            .setAspectRatio(new Rational(9, 16));
                        if (Build.VERSION.SDK_INT >= 31) {
                            builder.setAutoEnterEnabled(activeVideoCall && !isPiPSuppressed() && !activeScreenShare)
                                .setSeamlessResizeEnabled(true);
                        }
                        enterPictureInPictureMode(builder.build());
                    }
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void requestScreenShare() {
            runOnUiThread(() -> {
                try {
                    if (screenCaptureLauncher == null) {
                        dispatchBooleanState("khelghar:native-screen-state", "sharing", false, "Screen share तयारी भएको छैन।");
                        return;
                    }
                    if (launchingScreenShare && System.currentTimeMillis() - screenShareLaunchAtMs < 3000L) {
                        return;
                    }
                    MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                    if (mpm == null) {
                        dispatchBooleanState("khelghar:native-screen-state", "sharing", false, "यो डिभाइसमा Screen Share उपलब्ध छैन।");
                        return;
                    }
                    launchingScreenShare = true;
                    screenShareLaunchAtMs = System.currentTimeMillis();
                    suppressNextPiP = true;
                    suppressPiPUntilMs = System.currentTimeMillis() + 15000L;
                    updatePictureInPictureParams();
                    final Intent captureIntent = mpm.createScreenCaptureIntent();
                    // Delay launch briefly so WindowManager commits setAutoEnterEnabled(false)
                    // before the system MediaProjection permission dialog opens (Android 12-15 fix).
                    mainHandler.postDelayed(() -> {
                        if (isFinishing() || isDestroyed()) {
                            launchingScreenShare = false;
                            suppressNextPiP = false;
                            return;
                        }
                        try {
                            screenCaptureLauncher.launch(captureIntent);
                        } catch (Throwable launchErr) {
                            launchingScreenShare = false;
                            suppressNextPiP = false;
                            suppressPiPUntilMs = 0L;
                            updatePictureInPictureParams();
                            dispatchBooleanState("khelghar:native-screen-state", "sharing", false, "Screen share संवाद खोल्न सकिएन (" + launchErr.getClass().getSimpleName() + ")।");
                        }
                    }, 180L);
                } catch (Throwable ignored) {
                    launchingScreenShare = false;
                    suppressNextPiP = false;
                    suppressPiPUntilMs = 0L;
                    updatePictureInPictureParams();
                    dispatchBooleanState("khelghar:native-screen-state", "sharing", false, "Screen share उपलब्ध छैन");
                }
            });
        }

        @JavascriptInterface
        public void stopScreenShare() {
            launchingScreenShare = false;
            if (pendingCaptureRunnable != null) {
                mainHandler.removeCallbacks(pendingCaptureRunnable);
                pendingCaptureRunnable = null;
            }
            pendingProjectionData = null;
            pendingProjectionCode = Activity.RESULT_CANCELED;
            pendingProjectionRetries = 0;
            pendingProjectionStarting = false;
            frameEvalInFlight.set(false);
            suppressNextPiP = false;
            suppressPiPUntilMs = 0L;
            activeScreenShare = false;
            runOnUiThread(() -> updatePictureInPictureParams());
            ScreenCaptureService.stopCapture(getApplicationContext());
        }

        @JavascriptInterface
        public boolean isScreenSharing() {
            return ScreenCaptureService.isRunning();
        }

        @JavascriptInterface
        public boolean isHelperInstalled() {
            return isTrustedHelperInstalled();
        }

        @JavascriptInterface
        public boolean isAccessibilityEnabled() {
            return isHelperAccessibilityConnected();
        }

        @JavascriptInterface
        public void openHelperApp() {
            runOnUiThread(() -> {
                try {
                    if (isTrustedHelperInstalled()) {
                        Intent customSetup = new Intent("com.gchautari.helper.OPEN_SETUP");
                        customSetup.setClassName(HELPER_PACKAGE, HELPER_PACKAGE + ".HelperMainActivity");
                        if (customSetup.resolveActivity(getPackageManager()) != null) {
                            customSetup.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(customSetup);
                            return;
                        }
                        Intent launch = getPackageManager().getLaunchIntentForPackage(HELPER_PACKAGE);
                        if (launch != null) {
                            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(launch);
                            return;
                        }
                    }
                    openAccessibilitySettings();
                } catch (Throwable ignored) {
                    openAccessibilitySettings();
                }
            });
        }

        @JavascriptInterface
        public void openHelperAppSettings() {
            runOnUiThread(() -> {
                try {
                    String targetPkg = isTrustedHelperInstalled() ? HELPER_PACKAGE : getPackageName();
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.fromParts("package", targetPkg, null));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            try {
                return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(MainActivity.this);
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void openOverlaySettings() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 23) return;
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable ignored) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void setRemoteHelpActive(final boolean active, final String peerName) {
            runOnUiThread(() -> {
                if (active) {
                    RemoteHelpOverlayService.startSession(getApplicationContext(), peerName);
                } else {
                    RemoteHelpOverlayService.stopSession(getApplicationContext(), false);
                }
            });
        }

        @JavascriptInterface
        public boolean performRemoteGesture(final String jsonPayload) {
            if (!RemoteHelpOverlayService.ACTIVE.get()) return false;
            RemoteHelpOverlayService.showPointerHint(getApplicationContext(), jsonPayload);
            if (isTrustedHelperInstalled()) {
                remoteHelperExecutor.execute(() -> {
                    try {
                        getContentResolver().call(HELPER_BRIDGE_URI, "execute_gesture", jsonPayload, null);
                    } catch (Throwable ignored) {
                    }
                });
            }
            return true;
        }

        @JavascriptInterface
        public boolean requestAccurateLocation() {
            runOnUiThread(() -> {
                boolean hasFine = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                boolean hasCoarse = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                if (hasFine || hasCoarse) {
                    beginAccurateLocationFix();
                } else {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                        LOCATION_PERMISSION_CODE
                    );
                }
            });
            return true;
        }

        @JavascriptInterface
        public void startCallService(final String peerName, final boolean isVideo) {
            CallForegroundService.start(getApplicationContext(), peerName, isVideo);
        }

        @JavascriptInterface
        public void stopCallService() {
            CallForegroundService.stop(getApplicationContext());
        }

        @JavascriptInterface
        public void showIncomingCall(final String callId, final String callerName, final String mode) {
            showIncomingCallWithContext(callId, "", "", callerName, mode);
        }

        @JavascriptInterface
        public void showIncomingCallWithContext(
            final String callId,
            final String chatId,
            final String peerUid,
            final String callerName,
            final String mode
        ) {
            runOnUiThread(() -> {
                IncomingCallHelper.showIncomingCall(getApplicationContext(), callId, chatId, peerUid, callerName, mode);
            });
        }

        @JavascriptInterface
        public void clearIncomingCall(final String callId) {
            runOnUiThread(() -> {
                IncomingCallHelper.dismissIncomingCall(getApplicationContext(), callId, false);
            });
        }

        @JavascriptInterface
        public void startIncomingRingtone(final String callId) {
            IncomingCallHelper.startRinging(getApplicationContext(), callId);
        }

        @JavascriptInterface
        public void stopIncomingRingtone() {
            IncomingCallHelper.stopRingingOnly();
        }

        @JavascriptInterface
        public boolean isTelecomSupported() {
            return TelecomCallManager.isSupported();
        }

        @JavascriptInterface
        public boolean reportOutgoingCallTelecom(
            final String callId,
            final String chatId,
            final String peerUid,
            final String peerName,
            final String mode
        ) {
            return TelecomCallManager.reportOutgoingCall(getApplicationContext(), callId, chatId, peerUid, peerName, mode);
        }

        @JavascriptInterface
        public void setTelecomCallActive(final String callId) {
            TelecomCallManager.setCallActive(callId);
        }

        @JavascriptInterface
        public void endTelecomCall(final String callId) {
            TelecomCallManager.endCall(callId);
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            try {
                android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (Build.VERSION.SDK_INT >= 28) {
                    return (int) pInfo.getLongVersionCode();
                }
                @SuppressWarnings("deprecation")
                int code = pInfo.versionCode;
                return code;
            } catch (Throwable ignored) {
                return 0;
            }
        }

        @JavascriptInterface
        public String getAppVersionName() {
            try {
                android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                return pInfo.versionName != null ? pInfo.versionName : "1.0.0";
            } catch (Throwable ignored) {
                return "1.0.0";
            }
        }

        @JavascriptInterface
        public String getSigningSha256() {
            try {
                android.content.pm.PackageManager pm = getPackageManager();
                android.content.pm.Signature[] sigs = null;
                if (Build.VERSION.SDK_INT >= 28) {
                    android.content.pm.PackageInfo pInfo = pm.getPackageInfo(
                        getPackageName(),
                        android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES
                    );
                    if (pInfo.signingInfo != null) {
                        sigs = pInfo.signingInfo.hasMultipleSigners()
                            ? pInfo.signingInfo.getApkContentsSigners()
                            : pInfo.signingInfo.getSigningCertificateHistory();
                    }
                } else {
                    @SuppressWarnings("deprecation")
                    android.content.pm.PackageInfo pInfo = pm.getPackageInfo(
                        getPackageName(),
                        android.content.pm.PackageManager.GET_SIGNATURES
                    );
                    sigs = pInfo.signatures;
                }
                if (sigs == null || sigs.length == 0 || sigs[0] == null) return "";
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray());
                StringBuilder hex = new StringBuilder(digest.length * 2);
                for (byte b : digest) {
                    hex.append(String.format(java.util.Locale.US, "%02x", b));
                }
                return hex.toString();
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean canRequestPackageInstalls() {
            try {
                if (Build.VERSION.SDK_INT < 26) return true;
                return getPackageManager().canRequestPackageInstalls();
            } catch (Throwable ignored) {
                return true;
            }
        }

        @JavascriptInterface
        public void openUnknownAppSourcesSettings() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 26) return;
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Throwable ignored) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void startApkUpdate(final String downloadUrl) {
            AppUpdater.startDownloadAndInstall(getApplicationContext(), downloadUrl);
        }

        @JavascriptInterface
        public void startSilentApkUpdate(final String downloadUrl) {
            AppUpdater.startSilentDownload(getApplicationContext(), downloadUrl);
        }

        @JavascriptInterface
        public String getApkUpdateStatus() {
            return AppUpdater.getStatusJson();
        }

        @JavascriptInterface
        public boolean installDownloadedApk() {
            return AppUpdater.launchInstaller(getApplicationContext());
        }

        @JavascriptInterface
        public boolean isNativeWebRtcSupported() {
            return true;
        }

        @JavascriptInterface
        public boolean startNativeCall(final String configJson) {
            try {
                suppressNextPiP = true;
                suppressPiPUntilMs = System.currentTimeMillis() + 3500L;
                updatePictureInPictureParams();
                runOnUiThread(() -> {
                    try {
                        Intent intent = new Intent(MainActivity.this, NativeCallActivity.class);
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                        intent.putExtra(NativeCallActivity.EXTRA_CONFIG_JSON, configJson != null ? configJson : "{}");
                        startActivity(intent);
                    } catch (Throwable ignored) {
                    }
                });
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void deliverNativeCallSignal(final String signalJson) {
            NativeCallActivity.deliverSignal(signalJson);
        }

        @JavascriptInterface
        public void deliverNativeSfuResponse(final String reqId, final int status, final String bodyJson) {
            NativeCallActivity.deliverSfuResponse(reqId, status, bodyJson);
        }

        @JavascriptInterface
        public void endNativeCall(final String callId) {
            NativeCallActivity.endCallFromJs(callId);
        }

        @JavascriptInterface
        public void focusNativeCall() {
            NativeCallActivity.bringToFront(MainActivity.this);
        }

        @JavascriptInterface
        public void setNativeCallMuted(final boolean muted) {
            NativeCallActivity.setMutedFromJs(muted);
        }

        @JavascriptInterface
        public void deliverNativeCallWaiting(final String jsonPayload) {
            try {
                if (jsonPayload == null || jsonPayload.isEmpty()) return;
                JSONObject o = new JSONObject(jsonPayload);
                NativeCallActivity.deliverCallWaiting(
                    o.optString("callId", ""),
                    o.optString("chatId", ""),
                    o.optString("peerUid", ""),
                    o.optString("callerName", "साथी"),
                    o.optString("mode", "audio")
                );
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void clearNativeCallWaiting(final String callId) {
            NativeCallActivity.clearCallWaiting(callId);
        }

        @JavascriptInterface
        public void hapticImpact(final String style) {
            runOnUiThread(() -> {
                try {
                    if (MainActivity.this.bridge == null || MainActivity.this.bridge.getWebView() == null) return;
                    View view = MainActivity.this.bridge.getWebView();
                    int feedback = HapticFeedbackConstants.CLOCK_TICK;
                    if ("heavy".equals(style)) {
                        feedback = HapticFeedbackConstants.LONG_PRESS;
                    } else if ("medium".equals(style)) {
                        feedback = HapticFeedbackConstants.VIRTUAL_KEY;
                    } else if ("success".equals(style)) {
                        feedback = Build.VERSION.SDK_INT >= 30
                            ? HapticFeedbackConstants.CONFIRM
                            : HapticFeedbackConstants.VIRTUAL_KEY;
                    }
                    view.performHapticFeedback(feedback, HapticFeedbackConstants.FLAG_IGNORE_GLOBAL_SETTING);
                } catch (Throwable ignored) {
                }
            });
        }
    }
}
`;

fs.writeFileSync(mainActivityPath, patchedMainActivity);

// Configure adaptive G CHAUTARI launcher icon vectors, splash screen, incoming call icons, and dark theme styles
const resDir = path.join(androidRoot, 'app/src/main/res');
if (fs.existsSync(resDir)) {
  const drawableDir = path.join(resDir, 'drawable');
  const drawableV24Dir = path.join(resDir, 'drawable-v24');
  const mipmapV26Dir = path.join(resDir, 'mipmap-anydpi-v26');
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.mkdirSync(drawableV24Dir, { recursive: true });
  fs.mkdirSync(mipmapV26Dir, { recursive: true });
  fs.mkdirSync(valuesDir, { recursive: true });

  // Remove Capacitor's default splash.png variants so splash.xml is unambiguous
  for (const entry of fs.readdirSync(resDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('drawable')) {
      const candidatePng = path.join(resDir, entry.name, 'splash.png');
      if (fs.existsSync(candidatePng)) {
        fs.unlinkSync(candidatePng);
      }
    }
  }

  fs.writeFileSync(
    path.join(drawableDir, 'ic_stat_chautari.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="108"
    android:viewportHeight="108"
    android:tint="#FFFFFF">
    <group
        android:pivotX="54"
        android:pivotY="54"
        android:scaleX="1.45"
        android:scaleY="1.45">
        <path
            android:fillColor="@android:color/white"
            android:pathData="M75.1,52.0 H57.5 V58.5 H66.8 A14.0,14.0 0 1,1 65.2,49.2 L74.4,49.2 A22.5,22.5 0 0,0 70.2,41.0 C75.2,37.8 78.2,32.6 78.6,26.4 C72.8,27.4 68.5,31.2 66.2,37.8 A22.5,22.5 0 1,0 34.1,68.3 L29.5,79.0 L40.5,74.8 A22.5,22.5 0 0,0 75.5,56.0 A22.5,22.5 0 0,0 75.1,52.0 Z" />
        <path
            android:fillColor="@android:color/white"
            android:pathData="M65.6,35.8 C65.8,31.0 63.4,27.4 59.8,26.0 C60.0,30.2 62.2,34.0 65.6,35.8 Z" />
        <path
            android:fillColor="@android:color/white"
            android:pathData="M51.5,51.2 A4.3,4.3 0 1,0 51.5,59.8 A4.3,4.3 0 1,0 51.5,51.2 Z" />
    </group>
</vector>
`
  );

  // Incoming call screen crisp Material-style vector icons
  fs.writeFileSync(
    path.join(drawableDir, 'ic_call_accept.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
    <path
        android:fillColor="@android:color/white"
        android:pathData="M20.01,15.38c-1.23,0 -2.42,-0.2 -3.53,-0.56 -0.35,-0.12 -0.74,-0.03 -1.01,0.24l-1.57,1.97c-2.83,-1.35 -5.48,-3.9 -6.89,-6.83l1.95,-1.66c0.27,-0.28 0.35,-0.67 0.24,-1.02 -0.37,-1.11 -0.56,-2.3 -0.56,-3.53 0,-0.54 -0.45,-0.99 -0.99,-0.99H4.19C3.65,3 3,3.24 3,3.99 3,13.28 10.73,21 20.01,21c0.71,0 0.99,-0.63 0.99,-1.18v-3.45c0,-0.54 -0.45,-0.99 -0.99,-0.99z" />
</vector>
`
  );

  fs.writeFileSync(
    path.join(drawableDir, 'ic_call_decline.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
    <path
        android:fillColor="@android:color/white"
        android:pathData="M12,9c-1.6,0 -3.15,0.25 -4.6,0.72v3.1c0,0.39 -0.23,0.74 -0.56,0.9 -0.98,0.49 -1.87,1.12 -2.66,1.85 -0.18,0.18 -0.43,0.28 -0.7,0.28 -0.28,0 -0.53,-0.11 -0.71,-0.29L0.29,13.08c-0.18,-0.17 -0.29,-0.42 -0.29,-0.7 0,-0.28 0.11,-0.53 0.29,-0.71C3.34,8.78 7.46,7 12,7s8.66,1.78 11.71,4.67c0.18,0.18 0.29,0.43 0.29,0.71 0,0.28 -0.11,0.53 -0.29,0.71l-2.48,2.48c-0.18,0.18 -0.43,0.29 -0.71,0.29 -0.27,0 -0.52,-0.11 -0.7,-0.28 -0.79,-0.74 -1.69,-1.36 -2.67,-1.85 -0.33,-0.16 -0.56,-0.5 -0.56,-0.9v-3.1C15.15,9.25 13.6,9 12,9z" />
</vector>
`
  );

  fs.writeFileSync(
    path.join(drawableDir, 'ic_call_video.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
    <path
        android:fillColor="@android:color/white"
        android:pathData="M17,10.5V7c0,-0.55 -0.45,-1 -1,-1H4c-0.55,0 -1,0.45 -1,1v10c0,0.55 0.45,1 1,1h12c0.55,0 1,-0.45 1,-1v-3.5l4,4v-11l-4,4z" />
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
    <path android:fillColor="#0A1420" android:pathData="M0,0h108v108h-108z" />
    <path android:fillColor="#10B981" android:fillAlpha="0.14" android:pathData="M0,0L108,0L108,46Q54,68 0,38Z" />
    <path android:fillColor="#0891B2" android:fillAlpha="0.14" android:pathData="M0,108L108,108L108,64Q54,82 0,94Z" />
</vector>
`
  );

  const foregroundVector = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:pivotX="54"
        android:pivotY="54"
        android:scaleX="0.88"
        android:scaleY="0.88">
        <path
            android:fillColor="#F59E0B"
            android:fillAlpha="0.22"
            android:pathData="M51.5,48.2 A7.3,7.3 0 1,0 51.5,62.8 A7.3,7.3 0 1,0 51.5,48.2 Z" />
        <path
            android:fillColor="#F9B435"
            android:pathData="M51.5,51.2 A4.3,4.3 0 1,0 51.5,59.8 A4.3,4.3 0 1,0 51.5,51.2 Z" />
        <path
            android:fillColor="#18D0A8"
            android:pathData="M75.1,52.0 H57.5 V58.5 H66.8 A14.0,14.0 0 1,1 65.2,49.2 L74.4,49.2 A22.5,22.5 0 0,0 70.2,41.0 C75.2,37.8 78.2,32.6 78.6,26.4 C72.8,27.4 68.5,31.2 66.2,37.8 A22.5,22.5 0 1,0 34.1,68.3 L29.5,79.0 L40.5,74.8 A22.5,22.5 0 0,0 75.5,56.0 A22.5,22.5 0 0,0 75.1,52.0 Z" />
        <path
            android:fillColor="#34D399"
            android:pathData="M65.6,35.8 C65.8,31.0 63.4,27.4 59.8,26.0 C60.0,30.2 62.2,34.0 65.6,35.8 Z" />
    </group>
</vector>
`;

  const foregroundVectorV24 = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:pivotX="54"
        android:pivotY="54"
        android:scaleX="0.88"
        android:scaleY="0.88">
        <path
            android:fillColor="#F59E0B"
            android:fillAlpha="0.24"
            android:pathData="M51.5,48.2 A7.3,7.3 0 1,0 51.5,62.8 A7.3,7.3 0 1,0 51.5,48.2 Z" />
        <path
            android:fillColor="#F9B435"
            android:pathData="M51.5,51.2 A4.3,4.3 0 1,0 51.5,59.8 A4.3,4.3 0 1,0 51.5,51.2 Z" />
        <path
            android:pathData="M75.1,52.0 H57.5 V58.5 H66.8 A14.0,14.0 0 1,1 65.2,49.2 L74.4,49.2 A22.5,22.5 0 0,0 70.2,41.0 C75.2,37.8 78.2,32.6 78.6,26.4 C72.8,27.4 68.5,31.2 66.2,37.8 A22.5,22.5 0 1,0 34.1,68.3 L29.5,79.0 L40.5,74.8 A22.5,22.5 0 0,0 75.5,56.0 A22.5,22.5 0 0,0 75.1,52.0 Z">
            <aapt:attr name="android:fillColor">
                <gradient
                    android:startX="29"
                    android:startY="26"
                    android:endX="78"
                    android:endY="79"
                    android:type="linear">
                    <item android:offset="0" android:color="#34D399" />
                    <item android:offset="0.52" android:color="#10B981" />
                    <item android:offset="1" android:color="#22D3EE" />
                </gradient>
            </aapt:attr>
        </path>
        <path
            android:pathData="M65.6,35.8 C65.8,31.0 63.4,27.4 59.8,26.0 C60.0,30.2 62.2,34.0 65.6,35.8 Z">
            <aapt:attr name="android:fillColor">
                <gradient
                    android:startX="59"
                    android:startY="26"
                    android:endX="66"
                    android:endY="36"
                    android:type="linear">
                    <item android:offset="0" android:color="#6EE7B7" />
                    <item android:offset="1" android:color="#10B981" />
                </gradient>
            </aapt:attr>
        </path>
    </group>
</vector>
`;
  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_foreground.xml'), foregroundVector);
  fs.writeFileSync(path.join(drawableV24Dir, 'ic_launcher_foreground.xml'), foregroundVectorV24);
  fs.writeFileSync(path.join(drawableDir, 'ic_splash_logo.xml'), foregroundVector);
  fs.writeFileSync(path.join(drawableV24Dir, 'ic_splash_logo.xml'), foregroundVectorV24);

  const splashLayerXml = `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/splash_bg" />
    <item
        android:width="156dp"
        android:height="156dp"
        android:gravity="center"
        android:drawable="@drawable/ic_splash_logo" />
</layer-list>
`;
  fs.writeFileSync(path.join(drawableDir, 'splash_layer.xml'), splashLayerXml);
  fs.writeFileSync(path.join(drawableDir, 'splash.xml'), splashLayerXml);

  fs.writeFileSync(
    path.join(valuesDir, 'colors.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#0A1420</color>
    <color name="colorPrimaryDark">#0A1420</color>
    <color name="colorAccent">#10B981</color>
    <color name="splash_bg">#0A1420</color>
</resources>
`
  );

  fs.writeFileSync(
    path.join(valuesDir, 'styles.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.NoActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:windowBackground">@color/splash_bg</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowBackground">@color/splash_bg</item>
        <item name="android:statusBarColor">@color/splash_bg</item>
        <item name="android:navigationBarColor">@color/splash_bg</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/splash_bg</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_logo</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="android:background">@drawable/splash_layer</item>
    </style>
</resources>
`
  );

  const xmlDir = path.join(resDir, 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const staleAccessibilityCfg = path.join(xmlDir, 'remote_accessibility_config.xml');
  if (fs.existsSync(staleAccessibilityCfg)) fs.unlinkSync(staleAccessibilityCfg);

  const filePathsXml = path.join(xmlDir, 'file_paths.xml');
  if (fs.existsSync(filePathsXml)) {
    let existingFilePaths = fs.readFileSync(filePathsXml, 'utf8');
    if (!existingFilePaths.includes('<cache-path')) {
      existingFilePaths = existingFilePaths.replace(
        '</paths>',
        '    <cache-path name="apk_cache" path="." />\n</paths>'
      );
      fs.writeFileSync(filePathsXml, existingFilePaths);
    }
  } else {
    fs.writeFileSync(
      filePathsXml,
      `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="Pictures" />
    <cache-path name="apk_cache" path="." />
</paths>
`
    );
  }

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(mipmapV26Dir, 'ic_launcher.xml'), adaptiveXml);
  fs.writeFileSync(path.join(mipmapV26Dir, 'ic_launcher_round.xml'), adaptiveXml);
}

console.log('Android manifest, GChautariMessagingService, IncomingCallActivity, CallActionReceiver, CallForegroundService, PiP, Battery Optimization, Splash, and launcher icons configured.');

