package com.gchautari.helper;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.content.Intent;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import java.lang.ref.WeakReference;
import org.json.JSONObject;

public class RemoteControlAccessibilityService extends AccessibilityService {
    private static WeakReference<RemoteControlAccessibilityService> instanceRef = new WeakReference<>(null);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instanceRef = new WeakReference<>(this);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public boolean onUnbind(Intent intent) {
        instanceRef.clear();
        return super.onUnbind(intent);
    }

    public static boolean isConnected() {
        return instanceRef.get() != null;
    }

    private static float clamp(float v, float min, float max) {
        return Math.max(min, Math.min(max, v));
    }

    private int[] getScreenSize(Context context) {
        int w = 1080;
        int h = 1920;
        try {
            WindowManager wm = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                if (Build.VERSION.SDK_INT >= 30) {
                    Rect bounds = wm.getMaximumWindowMetrics().getBounds();
                    if (bounds.width() > 0 && bounds.height() > 0) {
                        return new int[]{ bounds.width(), bounds.height() };
                    }
                } else if (wm.getDefaultDisplay() != null) {
                    DisplayMetrics dm = new DisplayMetrics();
                    wm.getDefaultDisplay().getRealMetrics(dm);
                    if (dm.widthPixels > 0 && dm.heightPixels > 0) {
                        return new int[]{ dm.widthPixels, dm.heightPixels };
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return new int[]{ w, h };
    }

    public static boolean executeGestureJson(Context context, String jsonStr) {
        RemoteControlAccessibilityService service = instanceRef.get();
        if (service == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        if (jsonStr == null || jsonStr.trim().isEmpty()) return false;
        try {
            JSONObject obj = new JSONObject(jsonStr);
            String action = obj.optString("action", "");
            if ("back".equals(action)) {
                MAIN.post(() -> service.performGlobalAction(GLOBAL_ACTION_BACK));
                return true;
            }
            if ("home".equals(action)) {
                MAIN.post(() -> service.performGlobalAction(GLOBAL_ACTION_HOME));
                return true;
            }
            if ("recents".equals(action)) {
                MAIN.post(() -> service.performGlobalAction(GLOBAL_ACTION_RECENTS));
                return true;
            }

            int[] size = service.getScreenSize(context);
            float w = Math.max(1f, (float) size[0]);
            float h = Math.max(1f, (float) size[1]);

            if ("tap".equals(action)) {
                float nx = clamp((float) obj.optDouble("x", 0.5), 0.005f, 0.995f);
                float ny = clamp((float) obj.optDouble("y", 0.5), 0.005f, 0.995f);
                Path path = new Path();
                path.moveTo(nx * w, ny * h);
                GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 55);
                GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
                MAIN.post(() -> service.dispatchGesture(gesture, null, null));
                return true;
            }

            if ("swipe".equals(action)) {
                float x1 = clamp((float) obj.optDouble("x1", 0.5), 0.005f, 0.995f);
                float y1 = clamp((float) obj.optDouble("y1", 0.5), 0.005f, 0.995f);
                float x2 = clamp((float) obj.optDouble("x2", 0.5), 0.005f, 0.995f);
                float y2 = clamp((float) obj.optDouble("y2", 0.5), 0.005f, 0.995f);
                long dur = Math.max(110L, Math.min(650L, obj.optLong("durationMs", 240L)));
                Path path = new Path();
                path.moveTo(x1 * w, y1 * h);
                path.lineTo(x2 * w, y2 * h);
                GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, dur);
                GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
                MAIN.post(() -> service.dispatchGesture(gesture, null, null));
                return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }
}
