import fs from 'node:fs';
import path from 'node:path';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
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

// Configure <activity> with adjustResize for chat keyboard and gchautari://auth deep-link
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

if (!activityBlock.includes('android:scheme="gchautari"')) {
  const intentFilter = [
    '<intent-filter android:label="G CHAUTARI authentication">',
    '    <action android:name="android.intent.action.VIEW" />',
    '    <category android:name="android.intent.category.DEFAULT" />',
    '    <category android:name="android.intent.category.BROWSABLE" />',
    '    <data android:scheme="gchautari" android:host="auth" />',
    '</intent-filter>',
  ].join('\n            ');
  activityBlock = activityBlock.replace('</activity>', `            ${intentFilter}\n        </activity>`);
}

xml = xml.replace(activityMatch[0], activityBlock);
fs.writeFileSync(manifestPath, xml);

const verifiedXml = fs.readFileSync(manifestPath, 'utf8');
for (const perm of ['RECORD_AUDIO', 'CAMERA', 'MODIFY_AUDIO_SETTINGS', 'gchautari']) {
  if (!verifiedXml.includes(perm)) {
    throw new Error(`AndroidManifest.xml verification failed for ${perm}`);
  }
}

// Find MainActivity.java and inject WebView media playback, system bar polish, and native audio routing bridge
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

const mainActivityPath = findMainActivity('android/app/src/main/java');
if (!mainActivityPath) {
  throw new Error('MainActivity.java not found under android/app/src/main/java');
}

const existingMainActivity = fs.readFileSync(mainActivityPath, 'utf8');
const pkgMatch = existingMainActivity.match(/^\s*package\s+([^;]+);/m);
const pkgName = pkgMatch ? pkgMatch[1].trim() : 'com.gchautari.app';

const patchedMainActivity = `package ${pkgName};

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_CODE = 4201;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#10141D"));
            window.setNavigationBarColor(Color.parseColor("#10141D"));
            WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, window.getDecorView());
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(false);
                insetsController.setAppearanceLightNavigationBars(false);
            }
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            webView.addJavascriptInterface(new GChautariAndroidBridge(), "GChautariAndroid");
        }

        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_CODE);
            }
        }
    }

    private class GChautariAndroidBridge {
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
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean keepOn) {
            runOnUiThread(() -> {
                Window window = getWindow();
                if (window == null) return;
                if (keepOn) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
    }
}
`;

fs.writeFileSync(mainActivityPath, patchedMainActivity);

// Configure adaptive G CHAUTARI launcher icon vectors so the APK does not show the default Capacitor icon
const resDir = 'android/app/src/main/res';
if (fs.existsSync(resDir)) {
  const drawableDir = path.join(resDir, 'drawable');
  const mipmapV26Dir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.mkdirSync(mipmapV26Dir, { recursive: true });

  fs.writeFileSync(
    path.join(drawableDir, 'ic_launcher_background.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path android:fillColor="#10141D" android:pathData="M0,0h108v108h-108z" />
    <path android:fillColor="#0E7490" android:fillAlpha="0.35" android:pathData="M0,0L108,0L108,58Q54,82 0,48Z" />
    <path android:fillColor="#4F46E5" android:fillAlpha="0.28" android:pathData="M0,108L108,108L108,54Q54,76 0,92Z" />
</vector>
`
  );

  fs.writeFileSync(
    path.join(drawableDir, 'ic_launcher_foreground.xml'),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#162231"
        android:strokeColor="#22D3EE"
        android:strokeWidth="2.5"
        android:pathData="M54,22C71.67,22 86,36.33 86,54C86,71.67 71.67,86 54,86C36.33,86 22,71.67 22,54C22,36.33 36.33,22 54,22Z" />
    <path
        android:fillColor="#F8FAFC"
        android:pathData="M66.2,52.2H54.5V58.8H60.8C59.8,63.2 56.1,66.1 51.3,66.1C45.3,66.1 40.9,61.4 40.9,54C40.9,46.6 45.4,41.9 51.5,41.9C55.4,41.9 58.3,43.5 60.2,46.1L65.4,41.6C62.1,37.3 57.3,35 51.4,35C41.1,35 33.4,42.8 33.4,54C33.4,65.2 41,73 51.2,73C61.5,73 68,65.9 68,55.2C68,54.1 67.6,52.2 66.2,52.2Z" />
</vector>
`
  );

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(mipmapV26Dir, 'ic_launcher.xml'), adaptiveXml);
  fs.writeFileSync(path.join(mipmapV26Dir, 'ic_launcher_round.xml'), adaptiveXml);
}

console.log('Android manifest permissions, adjustResize, WebView audio bridge, deep link, and launcher icon configured.');
