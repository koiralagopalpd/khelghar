import fs from 'node:fs';
import path from 'node:path';
import { buildNativeCallActivityCode } from './android-calling/NativeCallActivity.mjs';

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
            android:stopWithTask="false"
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
            android:launchMode="singleTask"
            android:taskAffinity=".call"
            android:excludeFromRecents="true"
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
import android.media.AudioFocusRequest;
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
    private static AudioFocusRequest ringtoneFocusRequest = null;
    private static Runnable ringRetryRunnable = null;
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

    private static void requestRingtoneFocusLocked(AudioManager am) {
        if (am == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                if (ringtoneFocusRequest != null) return;
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                ringtoneFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setWillPauseWhenDucked(false)
                    .build();
                am.requestAudioFocus(ringtoneFocusRequest);
            } else {
                @SuppressWarnings("deprecation")
                Runnable legacyReq = () -> am.requestAudioFocus(
                    null,
                    AudioManager.STREAM_RING,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
                legacyReq.run();
            }
        } catch (Throwable ignored) {
        }
    }

    private static void abandonRingtoneFocusLocked(Context appCtx) {
        if (appCtx == null) return;
        try {
            AudioManager am = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= 26 && ringtoneFocusRequest != null) {
                am.abandonAudioFocusRequest(ringtoneFocusRequest);
                ringtoneFocusRequest = null;
            }
        } catch (Throwable ignored) {
        }
    }

    private static Ringtone tryStartRingtoneUri(Context appCtx, Uri uri) {
        if (uri == null) return null;
        try {
            Ringtone ringtone = RingtoneManager.getRingtone(appCtx, uri);
            if (ringtone == null) return null;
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
            return ringtone;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static Context lastRingAppCtx = null;

    public static void startRinging(Context context, final String callId) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        synchronized (LOCK) {
            final String cleanId = callId != null ? callId.trim() : "";
            boolean alreadyPlaying = false;
            if (activeRingtone != null) {
                try { alreadyPlaying = activeRingtone.isPlaying(); } catch (Throwable ignored) {}
            }
            // Only skip restarting if the exact same call is ALREADY audibly playing.
            if (!cleanId.isEmpty() && cleanId.equals(activeRingingCallId) && alreadyPlaying) {
                return;
            }
            stopRingingLocked();
            activeRingingCallId = cleanId;
            lastRingAppCtx = appCtx;
            boolean inCellularCall = false;
            int ringerMode = AudioManager.RINGER_MODE_NORMAL;
            AudioManager am = null;
            try {
                am = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    int mode = am.getMode();
                    inCellularCall = (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_RINGTONE);
                    ringerMode = am.getRingerMode();
                }
            } catch (Throwable ignored) {
            }
            if (!inCellularCall && ringerMode == AudioManager.RINGER_MODE_NORMAL) {
                requestRingtoneFocusLocked(am);
                Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                Uri notifUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                Ringtone started = tryStartRingtoneUri(appCtx, ringUri != null ? ringUri : notifUri);
                if (started == null && ringUri != null && notifUri != null) {
                    started = tryStartRingtoneUri(appCtx, notifUri);
                }
                activeRingtone = started;

                // One-shot watchdog: OEM audio HALs occasionally drop the first play() call on wake.
                if (ringRetryRunnable != null) {
                    MAIN_HANDLER.removeCallbacks(ringRetryRunnable);
                }
                final String expectedId = cleanId;
                ringRetryRunnable = () -> {
                    synchronized (LOCK) {
                        if (!expectedId.equals(activeRingingCallId) || CallForegroundService.isRunning() || NativeCallActivity.isCallActive()) {
                            return;
                        }
                        boolean playingNow = false;
                        if (activeRingtone != null) {
                            try { playingNow = activeRingtone.isPlaying(); } catch (Throwable ignored) {}
                        }
                        if (!playingNow) {
                            try {
                                AudioManager ram = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
                                if (ram != null && ram.getRingerMode() == AudioManager.RINGER_MODE_NORMAL) {
                                    requestRingtoneFocusLocked(ram);
                                    if (activeRingtone != null) {
                                        try { activeRingtone.play(); } catch (Throwable ignored) {}
                                        try { playingNow = activeRingtone.isPlaying(); } catch (Throwable ignored) {}
                                    }
                                    if (!playingNow) {
                                        Uri fb = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                                        activeRingtone = tryStartRingtoneUri(appCtx, fb);
                                    }
                                }
                            } catch (Throwable ignored) {
                            }
                        }
                    }
                };
                MAIN_HANDLER.postDelayed(ringRetryRunnable, 850L);
            }

            try {
                @SuppressWarnings("deprecation")
                Vibrator vibrator = (Vibrator) appCtx.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator() && ringerMode != AudioManager.RINGER_MODE_SILENT) {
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
        if (ringRetryRunnable != null) {
            MAIN_HANDLER.removeCallbacks(ringRetryRunnable);
            ringRetryRunnable = null;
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
        abandonRingtoneFocusLocked(lastRingAppCtx);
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
                MAIN_HANDLER.postDelayed(fallback, 380L);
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

            Intent acceptIntent = new Intent(appCtx, NativeCallActivity.class);
            acceptIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            try {
                org.json.JSONObject cfg = new org.json.JSONObject();
                cfg.put("callId", cleanCallId);
                cfg.put("chatId", chatId != null ? chatId : "");
                cfg.put("peerUid", callerUid != null ? callerUid : "");
                cfg.put("peerName", safeName);
                cfg.put("role", "callee");
                cfg.put("mode", safeMode);
                cfg.put("fromColdAccept", true);
                acceptIntent.putExtra(NativeCallActivity.EXTRA_CONFIG_JSON, cfg.toString());
            } catch (Throwable ignored) {}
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
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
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
            try {
                CallForegroundService.startForCall(getApplicationContext(), callId, chatId, peerUid, callerName, "video".equalsIgnoreCase(mode), "callee");
            } catch (Throwable ignored) {}
            Intent callIntent = new Intent(IncomingCallActivity.this, NativeCallActivity.class);
            callIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            try {
                org.json.JSONObject cfg = new org.json.JSONObject();
                cfg.put("callId", callId != null ? callId : "");
                cfg.put("chatId", chatId != null ? chatId : "");
                cfg.put("peerUid", peerUid != null ? peerUid : "");
                cfg.put("peerName", callerName != null && !callerName.trim().isEmpty() ? callerName.trim() : "साथी");
                cfg.put("role", "callee");
                cfg.put("mode", "video".equalsIgnoreCase(mode) ? "video" : "audio");
                cfg.put("fromColdAccept", true);
                callIntent.putExtra(NativeCallActivity.EXTRA_CONFIG_JSON, cfg.toString());
            } catch (Throwable ignored) {}
            startActivity(callIntent);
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
            final String chatId = safeStr(intent.getStringExtra("chatId"));
            final String peerUid = safeStr(intent.getStringExtra("peerUid"));
            final String role = safeStr(intent.getStringExtra("role"));
            final boolean connected = intent.getBooleanExtra("connected", false);
            final Context appCtx = context.getApplicationContext();
            final String endReason = ("caller".equals(role) && !connected) ? "cancelled" : "hangup";
            if (!callId.isEmpty()) {
                IncomingCallHelper.markCallEnded(appCtx, callId);
            }
            boolean handledByNative = NativeCallActivity.endCallFromAction(appCtx, callId, endReason);
            if (!handledByNative && !callId.isEmpty() && !chatId.isEmpty() && !peerUid.isEmpty()) {
                final PendingResult pendingResult = goAsync();
                NETWORK_EXECUTOR.execute(() -> {
                    try {
                        sendEndSignal(appCtx, callId, chatId, peerUid, endReason);
                    } finally {
                        try { pendingResult.finish(); } catch (Throwable ignored) {}
                    }
                });
            }
            MainActivity.notifyCallActionToForeground("hangup_call", callId);
            if (callId.isEmpty()) {
                TelecomCallManager.endAllActiveCalls();
            } else {
                TelecomCallManager.endCall(callId);
            }
            CallForegroundService.stop(appCtx);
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

    public static void sendEndSignalAsync(Context context, final String callId, final String chatId, final String peerUid, final String reason) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        NETWORK_EXECUTOR.execute(() -> sendEndSignal(appCtx, safeStr(callId), safeStr(chatId), safeStr(peerUid), safeStr(reason)));
    }

    private static String safeStr(String value) {
        return value == null ? "" : value.trim();
    }

    private static void sendSignal(Context context, String type, String callId, String chatId, String peerUid, String reason) {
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
            conn.setRequestProperty("X-Client-Platform", "capacitor-android");
            conn.setRequestProperty("Authorization", "Bearer " + token.trim());

            JSONObject body = new JSONObject();
            body.put("type", type);
            body.put("callId", callId);
            body.put("toUid", peerUid);
            body.put("reason", reason != null && !reason.isEmpty() ? reason : "hangup");

            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }
            conn.getResponseCode();
            conn.disconnect();
        } catch (Throwable ignored) {
        }
    }

    private static void sendRejectSignal(Context context, String callId, String chatId, String peerUid) {
        sendSignal(context, "reject", callId, chatId, peerUid, "rejected");
    }

    private static void sendEndSignal(Context context, String callId, String chatId, String peerUid, String reason) {
        sendSignal(context, "end", callId, chatId, peerUid, (reason != null && !reason.isEmpty()) ? reason : "hangup");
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
    public static final String ACTION_UPDATE = "${pkgName}.ACTION_UPDATE_CALL_SERVICE";
    public static final String ACTION_PROMOTE = "${pkgName}.ACTION_PROMOTE_CALL_SERVICE";
    public static final String ACTION_STOP = "${pkgName}.ACTION_STOP_CALL_SERVICE";
    private static final int SERVICE_NOTIFICATION_ID = 7002;
    private static volatile boolean running = false;
    private static volatile boolean fgPromoted = false;
    private static volatile boolean hasCameraFgsType = false;
    private static volatile String lastCallId = "";
    private static volatile String lastChatId = "";
    private static volatile String lastPeerUid = "";
    private static volatile String lastPeerName = "";
    private static volatile String lastRole = "caller";
    private static volatile boolean lastIsVideo = false;
    private static volatile boolean lastConnected = false;
    private static volatile boolean lastHeld = false;
    private static volatile String lastStatusText = "";
    private PowerManager.WakeLock cpuWakeLock = null;
    private WifiManager.WifiLock wifiLock = null;

    public static boolean isRunning() {
        return running;
    }

    public static boolean isForegroundPromoted() {
        return fgPromoted;
    }

    public static String getActiveCallId() {
        return lastCallId;
    }

    public static void start(Context context, String peerName, boolean isVideo) {
        startForCall(context, lastCallId, lastChatId, lastPeerUid, peerName, isVideo, lastRole);
    }

    public static void startForCall(Context context, String callId, String chatId, String peerUid, String peerName, boolean isVideo, String role) {
        if (context == null) return;
        String cleanPeer = (peerName != null && !peerName.trim().isEmpty()) ? peerName.trim() : "साथी";
        String cleanCallId = callId != null ? callId.trim() : "";
        String cleanChatId = chatId != null ? chatId.trim() : "";
        String cleanPeerUid = peerUid != null ? peerUid.trim() : "";
        String cleanRole = (role != null && !role.trim().isEmpty()) ? role.trim() : "caller";
        if (running && fgPromoted && cleanCallId.equals(lastCallId) && cleanPeer.equals(lastPeerName) && isVideo == lastIsVideo && cleanRole.equals(lastRole)) {
            return;
        }
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_START);
            intent.putExtra("callId", cleanCallId);
            intent.putExtra("chatId", cleanChatId);
            intent.putExtra("peerUid", cleanPeerUid);
            intent.putExtra("peerName", cleanPeer);
            intent.putExtra("isVideo", isVideo);
            intent.putExtra("role", cleanRole);
            if (running && fgPromoted) {
                context.startService(intent);
            } else if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Throwable ignored) {
            try {
                Intent fallback = new Intent(context, CallForegroundService.class);
                fallback.setAction(ACTION_START);
                fallback.putExtra("callId", cleanCallId);
                fallback.putExtra("chatId", cleanChatId);
                fallback.putExtra("peerUid", cleanPeerUid);
                fallback.putExtra("peerName", cleanPeer);
                fallback.putExtra("isVideo", isVideo);
                fallback.putExtra("role", cleanRole);
                context.startService(fallback);
            } catch (Throwable ignored2) {}
        }
    }

    public static void ensureForegroundPromoted(Context context) {
        if (context == null) return;
        if (fgPromoted && running) return;
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_PROMOTE);
            intent.putExtra("callId", lastCallId);
            intent.putExtra("chatId", lastChatId);
            intent.putExtra("peerUid", lastPeerUid);
            intent.putExtra("peerName", lastPeerName);
            intent.putExtra("isVideo", lastIsVideo);
            intent.putExtra("role", lastRole);
            intent.putExtra("connected", lastConnected);
            intent.putExtra("held", lastHeld);
            intent.putExtra("statusText", lastStatusText);
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Throwable ignored) {}
    }

    public static void upgradeForCamera(Context context) {
        if (context == null || !running || hasCameraFgsType) return;
        if (!NativeCallActivity.isActivityInForeground()) return;
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_PROMOTE);
            intent.putExtra("upgradeCamera", true);
            intent.putExtra("callId", lastCallId);
            intent.putExtra("chatId", lastChatId);
            intent.putExtra("peerUid", lastPeerUid);
            intent.putExtra("peerName", lastPeerName);
            intent.putExtra("isVideo", true);
            intent.putExtra("role", lastRole);
            intent.putExtra("connected", lastConnected);
            intent.putExtra("held", lastHeld);
            intent.putExtra("statusText", lastStatusText);
            context.startService(intent);
        } catch (Throwable ignored) {}
    }

    public static void updateCallState(Context context, String statusText, boolean isVideo, boolean connected, boolean held) {
        if (context == null || !running) return;
        lastStatusText = statusText != null ? statusText : "";
        lastIsVideo = isVideo;
        lastConnected = connected;
        lastHeld = held;
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_UPDATE);
            intent.putExtra("statusText", lastStatusText);
            intent.putExtra("isVideo", isVideo);
            intent.putExtra("connected", connected);
            intent.putExtra("held", held);
            context.startService(intent);
        } catch (Throwable ignored) {}
    }

    public static void stop(Context context) {
        if (context == null) return;
        running = false;
        fgPromoted = false;
        hasCameraFgsType = false;
        lastCallId = "";
        lastChatId = "";
        lastPeerUid = "";
        lastPeerName = "";
        lastRole = "caller";
        lastIsVideo = false;
        lastConnected = false;
        lastHeld = false;
        lastStatusText = "";
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_STOP);
            context.stopService(intent);
        } catch (Throwable ignored) {
        }
    }

    private Notification buildOngoingNotification(String peerName, boolean isVideo, String statusText, boolean connected, boolean held) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        // Open NativeCallActivity directly without CLEAR_TOP so returning to an active call NEVER destroys it!
        Intent openIntent = new Intent(this, NativeCallActivity.isCallActive() ? NativeCallActivity.class : MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra("pendingAction", "resume_call");
        PendingIntent openPi = PendingIntent.getActivity(this, SERVICE_NOTIFICATION_ID, openIntent, piFlags);

        Intent hangupIntent = new Intent(this, CallActionReceiver.class);
        hangupIntent.setAction(CallActionReceiver.ACTION_END_ACTIVE_CALL);
        hangupIntent.putExtra("callId", lastCallId != null ? lastCallId : "");
        hangupIntent.putExtra("chatId", lastChatId != null ? lastChatId : "");
        hangupIntent.putExtra("peerUid", lastPeerUid != null ? lastPeerUid : "");
        hangupIntent.putExtra("role", lastRole != null ? lastRole : "caller");
        hangupIntent.putExtra("connected", connected);
        PendingIntent hangupPi = PendingIntent.getBroadcast(this, SERVICE_NOTIFICATION_ID + 1, hangupIntent, piFlags);

        int statIcon = getResources().getIdentifier("ic_stat_chautari", "drawable", getPackageName());
        if (statIcon == 0) statIcon = getApplicationInfo().icon;

        Person peerPerson = new Person.Builder()
            .setName(peerName)
            .setImportant(true)
            .build();

        String body;
        if (statusText != null && !statusText.trim().isEmpty()) {
            body = statusText.trim();
        } else if (held) {
            body = "कल होल्डमा छ — खोल्न थिच्नुहोस्";
        } else if (connected) {
            body = isVideo ? "भिडियो कल चलिरहेको छ — खोल्न थिच्नुहोस्" : "आवाज कल चलिरहेको छ — खोल्न थिच्नुहोस्";
        } else {
            body = "जडान हुँदैछ — खोल्न थिच्नुहोस्";
        }

        return new NotificationCompat.Builder(this, IncomingCallHelper.ACTIVE_CALL_CHANNEL_ID)
            .setSmallIcon(statIcon)
            .setContentTitle("G CHAUTARI · " + peerName)
            .setContentText(body)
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

    private boolean promoteForegroundInternal(Notification notification, boolean includeCamera) {
        if (Build.VERSION.SDK_INT < 30) {
            startForeground(SERVICE_NOTIFICATION_ID, notification);
            hasCameraFgsType = includeCamera;
            return true;
        }
        boolean hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean hasCam = includeCamera && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED && NativeCallActivity.isActivityInForeground();
        if (Build.VERSION.SDK_INT >= 34) {
            int fullType = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL;
            if (hasMic) fullType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            if (hasCam) fullType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
            try {
                startForeground(SERVICE_NOTIFICATION_ID, notification, fullType);
                hasCameraFgsType = hasCam;
                return true;
            } catch (Throwable ignored) {}
            if (hasMic) {
                try {
                    startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                    hasCameraFgsType = false;
                    return true;
                } catch (Throwable ignored) {}
                try {
                    startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                    hasCameraFgsType = false;
                    return true;
                } catch (Throwable ignored) {}
            }
            try {
                startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL);
                hasCameraFgsType = false;
                return true;
            } catch (Throwable ignored) {}
            return false;
        }
        int legacyType = 0;
        if (hasMic) legacyType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        if (hasCam) legacyType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
        if (legacyType != 0) {
            try {
                startForeground(SERVICE_NOTIFICATION_ID, notification, legacyType);
                hasCameraFgsType = hasCam;
                return true;
            } catch (Throwable ignored) {}
        }
        try {
            startForeground(SERVICE_NOTIFICATION_ID, notification);
            hasCameraFgsType = false;
            return true;
        } catch (Throwable ignored) {}
        return false;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            releaseResources();
            stopForegroundSafely();
            stopSelf();
            return START_NOT_STICKY;
        }

        IncomingCallHelper.ensureNotificationChannels(this);

        if (ACTION_UPDATE.equals(action) && intent != null) {
            lastStatusText = intent.getStringExtra("statusText") != null ? intent.getStringExtra("statusText") : lastStatusText;
            lastIsVideo = intent.getBooleanExtra("isVideo", lastIsVideo);
            lastConnected = intent.getBooleanExtra("connected", lastConnected);
            lastHeld = intent.getBooleanExtra("held", lastHeld);
            Notification updated = buildOngoingNotification(lastPeerName.isEmpty() ? "साथी" : lastPeerName, lastIsVideo, lastStatusText, lastConnected, lastHeld);
            if (fgPromoted) {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(SERVICE_NOTIFICATION_ID, updated);
                } catch (Throwable ignored) {}
            } else {
                fgPromoted = promoteForegroundInternal(updated, lastIsVideo);
            }
            acquireWakeLock();
            return START_STICKY;
        }

        if (intent != null) {
            String cid = intent.getStringExtra("callId");
            if (cid != null && !cid.trim().isEmpty()) lastCallId = cid.trim();
            String chId = intent.getStringExtra("chatId");
            if (chId != null && !chId.trim().isEmpty()) lastChatId = chId.trim();
            String pUid = intent.getStringExtra("peerUid");
            if (pUid != null && !pUid.trim().isEmpty()) lastPeerUid = pUid.trim();
            String pName = intent.getStringExtra("peerName");
            if (pName != null && !pName.trim().isEmpty()) lastPeerName = pName.trim();
            String r = intent.getStringExtra("role");
            if (r != null && !r.trim().isEmpty()) lastRole = r.trim();
            if (intent.hasExtra("isVideo")) lastIsVideo = intent.getBooleanExtra("isVideo", lastIsVideo);
            if (intent.hasExtra("connected")) lastConnected = intent.getBooleanExtra("connected", lastConnected);
            if (intent.hasExtra("held")) lastHeld = intent.getBooleanExtra("held", lastHeld);
            if (intent.hasExtra("statusText")) {
                String st = intent.getStringExtra("statusText");
                if (st != null) lastStatusText = st;
            }
        }
        String peerName = lastPeerName.isEmpty() ? "साथी" : lastPeerName;
        boolean upgradeCamera = intent != null && intent.getBooleanExtra("upgradeCamera", false);
        Notification notification = buildOngoingNotification(peerName, lastIsVideo, lastStatusText, lastConnected, lastHeld);
        running = true;

        if (fgPromoted && !upgradeCamera) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(SERVICE_NOTIFICATION_ID, notification);
            } catch (Throwable ignored) {}
            acquireWakeLock();
            return START_STICKY;
        }

        boolean promoted = promoteForegroundInternal(notification, lastIsVideo || upgradeCamera);
        fgPromoted = promoted || fgPromoted;
        acquireWakeLock();
        if (!fgPromoted) {
            // Never silently kill an active call on transient Android 14+ background FGS refusal!
            // NativeCallActivity.onResume() calls ensureForegroundPromoted() as soon as the call UI is visible.
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(SERVICE_NOTIFICATION_ID, notification);
            } catch (Throwable ignored) {}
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
        fgPromoted = false;
        hasCameraFgsType = false;
        lastCallId = "";
        lastChatId = "";
        lastPeerUid = "";
        lastPeerName = "";
        lastRole = "caller";
        lastIsVideo = false;
        lastConnected = false;
        lastHeld = false;
        lastStatusText = "";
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
        // NEVER kill an active voice/video call or deactivate its audio routing when the user switches apps or clears recents!
        if (NativeCallActivity.isCallActive()) {
            super.onTaskRemoved(rootIntent);
            return;
        }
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
                    ensureSafeCallUnmutedLocked();
                    registerCallbacksLocked(ctx);
                    requestFocusLocked();
                }
                applyLocked(ctx, false);
            }
            notifyStateChanged();
            // Gentle drift-checks after WebRTC initializes AudioTrack/AudioRecord (no-ops if route already matches)
            MAIN_HANDLER.postDelayed(() -> reapply(ctx), 650L);
            MAIN_HANDLER.postDelayed(() -> reapply(ctx), 1800L);
        });
    }

    private static void ensureSafeCallUnmutedLocked() {
        if (audioManager == null) return;
        try {
            if (audioManager.isMicrophoneMute()) {
                audioManager.setMicrophoneMute(false);
            }
        } catch (Throwable ignored) {
        }
        try {
            int vol = audioManager.getStreamVolume(AudioManager.STREAM_VOICE_CALL);
            int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL);
            // Guard only against a literally muted (0) voice-call stream on call start; never blast loud volume.
            if (vol <= 0 && max > 0) {
                int safeMin = Math.max(1, (int) Math.round(max * 0.45));
                audioManager.setStreamVolume(AudioManager.STREAM_VOICE_CALL, safeMin, 0);
            }
        } catch (Throwable ignored) {
        }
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

    private static volatile long lastUserRouteChangeMs = 0L;
    private static volatile String lastTelecomRequestedRoute = "";
    private static volatile long lastTelecomRequestMs = 0L;

    public static void setVideoMode(Context context, boolean isVideo) {
        if (context == null) return;
        final Context ctx = context.getApplicationContext();
        MAIN_HANDLER.post(() -> {
            synchronized (LOCK) {
                appContext = ctx;
                videoCall = isVideo;
                if (active) {
                    refreshAvailableDevicesLocked();
                    // Only let video mode auto-switch to speaker if user is in "auto" and NO headset is connected
                    if ("auto".equals(preferredRoute) && !bluetoothAvailable && !wiredAvailable) {
                        applyLocked(ctx, false);
                    }
                }
            }
            notifyStateChanged();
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
        final boolean[] shouldNotify = new boolean[] { false };
        MAIN_HANDLER.post(() -> {
            synchronized (LOCK) {
                appContext = ctx;
                if (audioManager == null) {
                    audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                }
                if (fromTelecom) {
                    if (!active) return;
                    refreshAvailableDevicesLocked();
                    long now = System.currentTimeMillis();
                    String desired = resolveDesiredRouteLocked();
                    // Ignore stale/echoed Telecom callbacks that fight our explicit route or headset priority
                    if (now - lastUserRouteChangeMs < 3500L && !normalized.equals(desired)) {
                        return;
                    }
                    if ("auto".equals(preferredRoute) && (bluetoothAvailable || wiredAvailable)) {
                        String expected = bluetoothAvailable ? "bluetooth" : "wired";
                        if (!normalized.equals(expected)) {
                            // Android Telecom sometimes announces speaker/earpiece transiently while routing to headset — ignore it
                            return;
                        }
                    }
                    if (!normalized.equals(activeRoute)) {
                        activeRoute = normalized;
                        shouldNotify[0] = true;
                    }
                    // Never call applyLocked(ctx, true) recursively from Telecom callback — that causes the 2-4s ping-pong loop!
                    updateProximityWakeLockLocked(ctx);
                } else {
                    lastUserRouteChangeMs = System.currentTimeMillis();
                    preferredRoute = normalized;
                    if (active) {
                        applyLocked(ctx, false);
                    }
                    shouldNotify[0] = true;
                }
            }
            if (shouldNotify[0]) notifyStateChanged();
        });
    }

    public static void setSpeakerCompatible(Context context, boolean isVideo, boolean speakerOn) {
        synchronized (LOCK) {
            videoCall = isVideo;
        }
        setRoute(context, speakerOn ? "speaker" : "auto");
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
                lastUserRouteChangeMs = 0L;
                lastTelecomRequestedRoute = "";
                lastTelecomRequestMs = 0L;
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
                        audioManager.setMicrophoneMute(false);
                    } catch (Throwable ignored) {
                    }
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
                    boolean changed = false;
                    synchronized (LOCK) {
                        if (!active) return;
                        refreshAvailableDevicesLocked();
                        if (device != null) {
                            String next = routeForDeviceType(device.getType());
                            if (!next.equals(activeRoute)) {
                                activeRoute = next;
                                changed = true;
                            }
                        }
                        updateProximityWakeLockLocked(ctx);
                    }
                    if (changed) notifyStateChanged();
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
        boolean shouldNotify = false;
        synchronized (LOCK) {
            if (!active || appContext == null) return;
            boolean prevBt = bluetoothAvailable;
            boolean prevWired = wiredAvailable;
            String prevRoute = activeRoute;
            refreshAvailableDevicesLocked();
            if (added) {
                // Always switch to newly connected Bluetooth or wired headset (WhatsApp/Messenger behavior)
                if (!prevBt && bluetoothAvailable) {
                    preferredRoute = "bluetooth";
                    lastUserRouteChangeMs = System.currentTimeMillis();
                    shouldNotify = true;
                } else if (!prevWired && wiredAvailable && !bluetoothAvailable) {
                    preferredRoute = "wired";
                    lastUserRouteChangeMs = System.currentTimeMillis();
                    shouldNotify = true;
                } else if ("auto".equals(preferredRoute)) {
                    shouldNotify = true;
                }
            } else {
                if ("bluetooth".equals(preferredRoute) && !bluetoothAvailable) {
                    preferredRoute = "auto";
                    shouldNotify = true;
                } else if ("wired".equals(preferredRoute) && !wiredAvailable) {
                    preferredRoute = "auto";
                    shouldNotify = true;
                } else if (prevBt != bluetoothAvailable || prevWired != wiredAvailable) {
                    shouldNotify = true;
                }
            }
            if (shouldNotify) {
                applyLocked(appContext, false);
            } else if (!prevRoute.equals(activeRoute)) {
                shouldNotify = true;
            }
        }
        if (shouldNotify) notifyStateChanged();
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
            long now = System.currentTimeMillis();
            if (!desired.equals(lastTelecomRequestedRoute) || (now - lastTelecomRequestMs) > 1200L) {
                lastTelecomRequestedRoute = desired;
                lastTelecomRequestMs = now;
                TelecomCallManager.requestAudioRoute(desired);
            }
        }

        try {
            if (audioManager.getMode() != AudioManager.MODE_IN_COMMUNICATION) {
                audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            }
        } catch (Throwable ignored) {
        }
        try {
            if (audioManager.isMicrophoneMute()) {
                audioManager.setMicrophoneMute(false);
            }
        } catch (Throwable ignored) {
        }

        if (Build.VERSION.SDK_INT >= 31) {
            AudioDeviceInfo target = findCommunicationDeviceLocked(desired);
            if (target != null) {
                AudioDeviceInfo current = null;
                try { current = audioManager.getCommunicationDevice(); } catch (Throwable ignored) {}
                if (current != null && current.getId() == target.getId()) {
                    // Already routed to exact hardware device — skip redundant switch to prevent glitches
                    activeRoute = routeForDeviceType(current.getType());
                    updateProximityWakeLockLocked(ctx);
                    return;
                }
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
        String json = getStateJson(ctx);
        try {
            NativeCallActivity.onAudioRouteChanged(json);
        } catch (Throwable ignored) {}
        if (l != null) {
            try {
                l.onAudioRouteChanged(json);
            } catch (Throwable ignored) {
            }
        }
    }

    private static void notifyInterruption(boolean nowInterrupted, String reason) {
        try {
            NativeCallActivity.onAudioInterruptionChanged(nowInterrupted, reason);
        } catch (Throwable ignored) {}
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
        Intent openIntent = new Intent(this, NativeCallActivity.isCallActive() ? NativeCallActivity.class : MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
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
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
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

const nativeCallActivityCode = buildNativeCallActivityCode(pkgName);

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
    private static final int MIC_PERMISSION_CODE = 4204;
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

    private void updateSystemSafeAreaCss(final int topDp, final int bottomDp) {
        try {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            final WebView webView = this.bridge.getWebView();
            final String js = "try{var s=document.documentElement&&document.documentElement.style;if(s){s.setProperty('--gchautari-safe-top','"
                + Math.max(0, topDp) + "px');s.setProperty('--gchautari-safe-bottom','" + Math.max(0, bottomDp) + "px');}}catch(e){}";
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
                        updateSystemSafeAreaCss(0, 0);
                        return WindowInsetsCompat.CONSUMED;
                    }
                    Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    float density = getResources().getDisplayMetrics().density;
                    if (density <= 0f) density = 1f;
                    int bottomPx = Math.max(bars.bottom, ime.bottom);
                    int topDp = Math.round(bars.top / density);
                    int bottomDp = Math.round(bottomPx / density);
                    if (edgeToEdgeVideoUi) {
                        v.setPadding(0, 0, 0, 0);
                        updateVideoSafeAreaCss(topDp, bottomDp);
                        updateSystemSafeAreaCss(topDp, bottomDp);
                        return windowInsets;
                    }
                    updateVideoSafeAreaCss(0, 0);
                    // Native padding keeps the WebView cleanly between system bars; keep CSS safe-area 0 to avoid double padding.
                    v.setPadding(bars.left, bars.top, bars.right, bottomPx);
                    updateSystemSafeAreaCss(0, 0);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(contentView);
                contentView.post(() -> {
                    try { ViewCompat.requestApplyInsets(contentView); } catch (Throwable ignored) {}
                });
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

                    try {
                        CallForegroundService.startForCall(getApplicationContext(), callId, chatId, peerUid, callerName, "video".equalsIgnoreCase(mode), "callee");
                    } catch (Throwable ignored) {}
                    Intent openCall = new Intent(getApplicationContext(), NativeCallActivity.class);
                    openCall.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                    try {
                        JSONObject cfg = new JSONObject();
                        cfg.put("callId", callId != null ? callId : "");
                        cfg.put("chatId", chatId != null ? chatId : "");
                        cfg.put("peerUid", peerUid != null ? peerUid : "");
                        cfg.put("peerName", callerName != null && !callerName.trim().isEmpty() ? callerName.trim() : "साथी");
                        cfg.put("role", "callee");
                        cfg.put("mode", "video".equalsIgnoreCase(mode) ? "video" : "audio");
                        cfg.put("fromColdAccept", true);
                        openCall.putExtra(NativeCallActivity.EXTRA_CONFIG_JSON, cfg.toString());
                    } catch (Throwable ignored) {}
                    startActivity(openCall);
                } catch (Throwable ignored) {
                }
            }

            @Override
            public void onTelecomDisconnect(String callId, String chatId, String peerUid, boolean isReject) {
                try {
                    // NEVER tear down CallForegroundService/audio if this Telecom event does not match the active native call!
                    boolean matchedNative = NativeCallActivity.endCallFromTelecom(callId, isReject);
                    if (matchedNative || !NativeCallActivity.isCallActive()) {
                        CallForegroundService.stop(getApplicationContext());
                    }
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
                NativeCallActivity.onAudioRouteChanged(stateJson);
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
        } else if (requestCode == MIC_PERMISSION_CODE) {
            boolean granted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            dispatchBooleanState("khelghar:permission-updated", "micGranted", granted, null);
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
        if (!activeVideoCall || NativeCallActivity.isCallActive()) {
            edgeToEdgeVideoUi = false;
            immersiveFullscreen = false;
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
        public boolean ensureMicPermission() {
            boolean granted = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (!granted) {
                runOnUiThread(() -> {
                    try {
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERMISSION_CODE);
                    } catch (Throwable ignored) {}
                });
            }
            return granted;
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
        public boolean isNativeCallActive() {
            return NativeCallActivity.isCallActive();
        }

        @JavascriptInterface
        public String getNativeCallStateJson() {
            return NativeCallActivity.getActiveCallStateJson();
        }

        @JavascriptInterface
        public void setNativeUserUid(final String uid) {
            try {
                if (uid != null && !uid.trim().isEmpty()) {
                    SharedPreferences capStorage = getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
                    capStorage.edit().putString("gchautari.native.uid", uid.trim()).apply();
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public boolean startNativeCall(final String configJson) {
            try {
                edgeToEdgeVideoUi = false;
                immersiveFullscreen = false;
                activeVideoCall = false;
                suppressNextPiP = true;
                suppressPiPUntilMs = System.currentTimeMillis() + 3500L;
                updatePictureInPictureParams();
                runOnUiThread(() -> applyRootWindowInsets());
                String preCallId = "";
                String preChatId = "";
                String prePeerUid = "";
                String prePeerName = "साथी";
                String preRole = "caller";
                boolean preIsVideo = false;
                try {
                    if (configJson != null && !configJson.isEmpty()) {
                        JSONObject cfg = new JSONObject(configJson);
                        preCallId = cfg.optString("callId", "").trim();
                        preChatId = cfg.optString("chatId", "").trim();
                        prePeerUid = cfg.optString("peerUid", "").trim();
                        String myUid = cfg.optString("myUid", "").trim();
                        if (!myUid.isEmpty()) {
                            SharedPreferences capStorage = getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
                            capStorage.edit().putString("gchautari.native.uid", myUid).apply();
                        }
                        String pn = cfg.optString("peerName", "").trim();
                        if (!pn.isEmpty()) prePeerName = pn;
                        preRole = cfg.optString("role", "caller").trim();
                        preIsVideo = "video".equalsIgnoreCase(cfg.optString("mode", "audio"));
                    }
                } catch (Throwable ignored) {}
                // Immediately start the foreground call service before opening NativeCallActivity so OS never kills the process mid-launch
                try {
                    CallForegroundService.startForCall(getApplicationContext(), preCallId, preChatId, prePeerUid, prePeerName, preIsVideo, preRole);
                } catch (Throwable ignored) {}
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

