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
  '<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />',
  '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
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

const appComponents = [
  {
    key: 'android:name=".IncomingCallActivity"',
    xml: `        <activity
            android:name=".IncomingCallActivity"
            android:exported="false"
            android:launchMode="singleTop"
            android:excludeFromRecents="true"
            android:taskAffinity=""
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
            android:foregroundServiceType="microphone|camera" />`,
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
];

for (const comp of appComponents) {
  if (!xml.includes(comp.key)) {
    xml = xml.replace('</application>', `${comp.xml}\n    </application>`);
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
for (const token of [
  'RECORD_AUDIO',
  'CAMERA',
  'MODIFY_AUDIO_SETTINGS',
  'POST_NOTIFICATIONS',
  'USE_FULL_SCREEN_INTENT',
  'FOREGROUND_SERVICE',
  'FOREGROUND_SERVICE_MICROPHONE',
  'FOREGROUND_SERVICE_CAMERA',
  'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'REQUEST_INSTALL_PACKAGES',
  'android:host="auth"',
  'android:host="call"',
  'android:host="chat"',
  '.IncomingCallActivity',
  '.CallForegroundService',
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
  if (!appGradle.includes('com.google.gms.google-services')) {
    appGradle = `${appGradle.trimEnd()}\n\ntry {\n    def servicesJSON = file('google-services.json')\n    if (servicesJSON.exists() && servicesJSON.text) {\n        apply plugin: 'com.google.gms.google-services'\n    }\n} catch (Exception ignored) {\n}\n`;
  }
  fs.writeFileSync(appGradlePath, appGradle);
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
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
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
import androidx.core.content.ContextCompat;

public final class IncomingCallHelper {
    public static final String CALLS_CHANNEL_ID = "calls_channel";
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
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static Runnable autoTimeoutRunnable = null;

    private IncomingCallHelper() {}

    public static void ensureNotificationChannels(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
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

    public static void startRinging(Context context, final String callId) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        synchronized (LOCK) {
            stopRingingLocked();
            activeRingingCallId = callId;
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

            try {
                @SuppressWarnings("deprecation")
                Vibrator vibrator = (Vibrator) appCtx.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    long[] pattern = new long[]{0L, 450L, 250L, 450L, 800L};
                    if (Build.VERSION.SDK_INT >= 26) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                    } else {
                        @SuppressWarnings("deprecation")
                        Runnable legacyVib = () -> vibrator.vibrate(pattern, 0);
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

    public static void showIncomingCall(
        Context context,
        String callId,
        String chatId,
        String callerUid,
        String callerName,
        String mode
    ) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        ensureNotificationChannels(appCtx);

        if (callId != null && !callId.trim().isEmpty() && isCallEnded(appCtx, callId)) {
            return;
        }
        if (CallForegroundService.isRunning()) {
            return;
        }

        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(appCtx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }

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

        startRinging(appCtx, callId);

        String safeName = (callerName != null && !callerName.trim().isEmpty()) ? callerName.trim() : "साथी";
        String safeMode = "video".equalsIgnoreCase(mode) ? "video" : "audio";
        String callKind = "video".equals(safeMode) ? "भिडियो कल आउँदैछ…" : "आवाज कल आउँदैछ…";
        int nid = notificationIdFor(callId);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent fullScreenIntent = new Intent(appCtx, IncomingCallActivity.class);
        fullScreenIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (callId != null) fullScreenIntent.putExtra("callId", callId);
        if (chatId != null) fullScreenIntent.putExtra("chatId", chatId);
        if (callerUid != null) fullScreenIntent.putExtra("peerUid", callerUid);
        fullScreenIntent.putExtra("callerName", safeName);
        fullScreenIntent.putExtra("mode", safeMode);

        PendingIntent fullScreenPi = PendingIntent.getActivity(appCtx, nid, fullScreenIntent, piFlags);

        // Direct Activity PendingIntent for Accept (complies with Android 12+ notification trampoline restrictions)
        Intent acceptIntent = new Intent(appCtx, MainActivity.class);
        acceptIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        acceptIntent.putExtra("pendingAction", "accept_call");
        if (callId != null) acceptIntent.putExtra("callId", callId);
        if (chatId != null) acceptIntent.putExtra("chatId", chatId);
        if (callerUid != null) acceptIntent.putExtra("peerUid", callerUid);
        acceptIntent.putExtra("callerName", safeName);
        acceptIntent.putExtra("mode", safeMode);
        PendingIntent acceptPi = PendingIntent.getActivity(appCtx, nid + 1, acceptIntent, piFlags);

        Intent declineIntent = new Intent(appCtx, CallActionReceiver.class);
        declineIntent.setAction(CallActionReceiver.ACTION_DECLINE_CALL);
        if (callId != null) declineIntent.putExtra("callId", callId);
        if (chatId != null) declineIntent.putExtra("chatId", chatId);
        if (callerUid != null) declineIntent.putExtra("peerUid", callerUid);
        PendingIntent declinePi = PendingIntent.getBroadcast(appCtx, nid + 2, declineIntent, piFlags);

        int statIcon = appCtx.getResources().getIdentifier("ic_stat_chautari", "drawable", appCtx.getPackageName());
        if (statIcon == 0) statIcon = appCtx.getApplicationInfo().icon;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(appCtx, CALLS_CHANNEL_ID)
            .setSmallIcon(statIcon)
            .setContentTitle(safeName)
            .setContentText(callKind)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(45000L)
            .setContentIntent(fullScreenPi)
            .setFullScreenIntent(fullScreenPi, true)
            .addAction(0, "काट्नुहोस्", declinePi)
            .addAction(0, "उठाउनुहोस्", acceptPi);

        try {
            NotificationManager manager = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify(nid, builder.build());
            }
        } catch (Throwable ignored) {
        }
    }

    public static void dismissIncomingCall(Context context, String callId, boolean markEnded) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        if (markEnded) {
            markCallEnded(appCtx, callId);
        }
        synchronized (LOCK) {
            if (callId == null || callId.trim().isEmpty() || activeRingingCallId == null || callId.equals(activeRingingCallId)) {
                stopRingingLocked();
            }
        }
        try {
            NotificationManager manager = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                if (callId != null && !callId.trim().isEmpty()) {
                    manager.cancel(notificationIdFor(callId));
                }
                manager.cancel(DEFAULT_CALL_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
        try {
            Intent closeUi = new Intent(ACTION_DISMISS_INCOMING_CALL);
            closeUi.setPackage(appCtx.getPackageName());
            if (callId != null) closeUi.putExtra("callId", callId);
            appCtx.sendBroadcast(closeUi);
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
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readExtras(intent);
        applyCallerUi();
    }

    @Override
    protected void onDestroy() {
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
    private static final String API_ORIGIN = "https://khelghar-b8z.pages.dev";
    private static final Pattern SAFE_UUID = Pattern.compile("^[a-fA-F0-9-]{36}$");
    private static final Pattern SAFE_ID = Pattern.compile("^[A-Za-z0-9_-]{3,128}$");
    private static final ExecutorService NETWORK_EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!ACTION_DECLINE_CALL.equals(intent.getAction())) return;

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
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

public class CallForegroundService extends Service {
    public static final String ACTION_START = "${pkgName}.ACTION_START_CALL_SERVICE";
    public static final String ACTION_STOP = "${pkgName}.ACTION_STOP_CALL_SERVICE";
    private static final int SERVICE_NOTIFICATION_ID = 7002;
    private static volatile boolean running = false;
    private PowerManager.WakeLock cpuWakeLock = null;

    public static boolean isRunning() {
        return running;
    }

    public static void start(Context context, String peerName, boolean isVideo) {
        if (context == null) return;
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_START);
            intent.putExtra("peerName", peerName != null ? peerName : "साथी");
            intent.putExtra("isVideo", isVideo);
            if (Build.VERSION.SDK_INT >= 26) {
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
        try {
            Intent intent = new Intent(context, CallForegroundService.class);
            intent.setAction(ACTION_STOP);
            context.stopService(intent);
        } catch (Throwable ignored) {
        }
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
        boolean isVideo = intent != null && intent.getBooleanExtra("isVideo", false);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, SERVICE_NOTIFICATION_ID, openIntent, piFlags);

        int statIcon = getResources().getIdentifier("ic_stat_chautari", "drawable", getPackageName());
        if (statIcon == 0) statIcon = getApplicationInfo().icon;

        Notification notification = new NotificationCompat.Builder(this, IncomingCallHelper.ACTIVE_CALL_CHANNEL_ID)
            .setSmallIcon(statIcon)
            .setContentTitle("G CHAUTARI · " + peerName.trim())
            .setContentText(isVideo ? "भिडियो कल चलिरहेको छ — खोल्न थिच्नुहोस्" : "आवाज कल चलिरहेको छ — खोल्न थिच्नुहोस्")
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openPi)
            .build();

        try {
            if (Build.VERSION.SDK_INT >= 30) {
                int fgsType = 0;
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                }
                if (isVideo && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }
                if (fgsType != 0) {
                    startForeground(SERVICE_NOTIFICATION_ID, notification, fgsType);
                } else if (Build.VERSION.SDK_INT >= 34) {
                    running = false;
                    stopForegroundSafely();
                    stopSelf();
                    return START_NOT_STICKY;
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
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) return;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                cpuWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gchautari:active_call");
                cpuWakeLock.acquire(3 * 60 * 60 * 1000L);
            }
        } catch (Throwable ignored) {
        }
    }

    private void releaseResources() {
        running = false;
        try {
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
                cpuWakeLock.release();
            }
        } catch (Throwable ignored) {
        }
        cpuWakeLock = null;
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
            }
        } catch (Throwable ignored) {
        }
    }
}
`;

const appUpdaterCode = `package ${pkgName};

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class AppUpdater {
    private static final String ALLOWED_START_PREFIX = "https://github.com/koiralagopalpd/khelghar/releases/download/";
    private static final String APK_FILENAME = "g-chautari-update.apk";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean BUSY = new AtomicBoolean(false);
    private static volatile String statusState = "idle";
    private static volatile int progressPercent = 0;
    private static volatile String lastError = "";

    private AppUpdater() {}

    private static boolean isAllowedRedirectHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.US);
        return "github.com".equals(h) || h.endsWith(".githubusercontent.com");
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

    public static void startDownloadAndInstall(Context context, final String downloadUrl) {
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
        statusState = "downloading";
        progressPercent = 0;
        lastError = "";

        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            File tmpFile = new File(appCtx.getCacheDir(), APK_FILENAME + ".tmp");
            File apkFile = new File(appCtx.getCacheDir(), APK_FILENAME);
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

                if (tmpFile.length() < 100000L) {
                    throw new IllegalStateException("APK फाइल अपुरो छ।");
                }
                try (FileInputStream checkIn = new FileInputStream(tmpFile)) {
                    int b0 = checkIn.read();
                    int b1 = checkIn.read();
                    if (b0 != 0x50 || b1 != 0x4B) {
                        throw new IllegalStateException("डाउनलोड गरिएको फाइल वैध APK होइन।");
                    }
                }

                if (apkFile.exists()) apkFile.delete();
                if (!tmpFile.renameTo(apkFile)) {
                    throw new IllegalStateException("अपडेट फाइल सेभ गर्न सकिएन।");
                }

                progressPercent = 100;
                statusState = "ready";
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

    public static boolean launchInstaller(Context context) {
        if (context == null) return false;
        try {
            Context appCtx = context.getApplicationContext();
            File apkFile = new File(appCtx.getCacheDir(), APK_FILENAME);
            if (!apkFile.exists() || apkFile.length() < 100000L) return false;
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

fs.writeFileSync(path.join(mainActivityDir, 'SafePushNotificationsPlugin.java'), safePushPluginCode);
fs.writeFileSync(path.join(mainActivityDir, 'IncomingCallHelper.java'), incomingCallHelperCode);
fs.writeFileSync(path.join(mainActivityDir, 'IncomingCallActivity.java'), incomingCallActivityCode);
fs.writeFileSync(path.join(mainActivityDir, 'CallActionReceiver.java'), callActionReceiverCode);
fs.writeFileSync(path.join(mainActivityDir, 'CallForegroundService.java'), callForegroundServiceCode);
fs.writeFileSync(path.join(mainActivityDir, 'GChautariMessagingService.java'), messagingServiceCode);
fs.writeFileSync(path.join(mainActivityDir, 'AppUpdater.java'), appUpdaterCode);

const patchedMainActivity = `package ${pkgName};

import android.Manifest;
import android.app.NotificationManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Rational;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.security.MessageDigest;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_CODE = 4201;
    private boolean webViewBridgeAttached = false;
    private volatile String pendingRouteJson = "";
    private volatile boolean activeVideoCall = false;

    private void applyRootWindowInsets() {
        try {
            Window window = getWindow();
            if (window != null) {
                WindowCompat.setDecorFitsSystemWindows(window, false);
                window.setStatusBarColor(Color.parseColor("#0E141B"));
                window.setNavigationBarColor(Color.parseColor("#0E141B"));
                View decor = window.getDecorView();
                decor.setBackgroundColor(Color.parseColor("#0E141B"));
                WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, decor);
                if (insetsController != null) {
                    insetsController.setAppearanceLightStatusBars(false);
                    insetsController.setAppearanceLightNavigationBars(false);
                }
            }
            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(Color.parseColor("#0E141B"));
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                    Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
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

        IncomingCallHelper.ensureNotificationChannels(this);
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
            if (activeVideoCall && Build.VERSION.SDK_INT >= 26 &&
                getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                PictureInPictureParams params = new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(9, 16))
                    .build();
                enterPictureInPictureMode(params);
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

            if ("accept_call".equals(pendingAction)) {
                IncomingCallHelper.dismissIncomingCall(getApplicationContext(), callId, false);
            }

            Uri data = intent.getData();
            if (data != null && "gchautari".equals(data.getScheme())) {
                String host = data.getHost();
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
        public boolean canUseFullScreenIntent() {
            try {
                if (Build.VERSION.SDK_INT < 34) return true;
                NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                return manager != null && manager.canUseFullScreenIntent();
            } catch (Throwable ignored) {
                return true;
            }
        }

        @JavascriptInterface
        public void openFullScreenIntentSettings() {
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
        public void setActiveVideoCall(final boolean active) {
            activeVideoCall = active;
        }

        @JavascriptInterface
        public void enterVideoPiP() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 26 &&
                        getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                        PictureInPictureParams params = new PictureInPictureParams.Builder()
                            .setAspectRatio(new Rational(9, 16))
                            .build();
                        enterPictureInPictureMode(params);
                    }
                } catch (Throwable ignored) {
                }
            });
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
        public String getApkUpdateStatus() {
            return AppUpdater.getStatusJson();
        }

        @JavascriptInterface
        public boolean installDownloadedApk() {
            return AppUpdater.launchInstaller(getApplicationContext());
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
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
    <path
        android:fillColor="@android:color/white"
        android:pathData="M12,2C6.48,2 2,6.48 2,12s4.48,10 10,10 10,-4.48 10,-10S17.52,2 12,2zM12,17.5c-3.04,0 -5.5,-2.46 -5.5,-5.5S8.96,6.5 12,6.5c1.48,0 2.75,0.58 3.69,1.52l-1.5,1.44C13.6,8.88 12.86,8.5 12,8.5c-1.93,0 -3.5,1.57 -3.5,3.5s1.57,3.5 3.5,3.5c1.56,0 2.75,-0.92 3.12,-2.25H12v-1.95h5.34c0.07,0.34 0.11,0.7 0.11,1.1C17.45,15.54 15.17,17.5 12,17.5z" />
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
  fs.writeFileSync(path.join(drawableDir, 'ic_splash_logo.xml'), foregroundVector);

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
    <color name="colorPrimary">#0E141B</color>
    <color name="colorPrimaryDark">#0E141B</color>
    <color name="colorAccent">#10B981</color>
    <color name="splash_bg">#0E141B</color>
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

