package com.gchautari.helper;

import android.content.ComponentName;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;

public class HelperBridgeProvider extends ContentProvider {
    private static final String MAIN_APP_PACKAGE = "com.gchautari.app";

    @Override
    public boolean onCreate() {
        return true;
    }

    private boolean isAuthorizedCaller(Context ctx) {
        if (ctx == null) return false;
        String callingPkg = getCallingPackage();
        if (!MAIN_APP_PACKAGE.equals(callingPkg)) return false;
        try {
            PackageManager pm = ctx.getPackageManager();
            return pm.checkSignatures(ctx.getPackageName(), callingPkg) == PackageManager.SIGNATURE_MATCH;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean isAccessibilityActive(Context ctx) {
        if (RemoteControlAccessibilityService.isConnected()) return true;
        try {
            String enabled = Settings.Secure.getString(
                ctx.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabled == null || enabled.isEmpty()) return false;
            String expected = new ComponentName(
                ctx.getPackageName(),
                RemoteControlAccessibilityService.class.getName()
            ).flattenToString();
            TextUtils.SimpleStringSplitter splitter = new TextUtils.SimpleStringSplitter(':');
            splitter.setString(enabled);
            while (splitter.hasNext()) {
                if (expected.equalsIgnoreCase(splitter.next())) return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        Context ctx = getContext();
        if (!isAuthorizedCaller(ctx)) {
            throw new SecurityException("Unauthorized caller package or signature mismatch");
        }
        Bundle result = new Bundle();
        if ("status".equals(method)) {
            result.putBoolean("ok", true);
            result.putBoolean("accessibilityConnected", isAccessibilityActive(ctx));
            return result;
        }
        if ("execute_gesture".equals(method)) {
            boolean ok = RemoteControlAccessibilityService.executeGestureJson(ctx, arg);
            result.putBoolean("ok", ok);
            return result;
        }
        result.putBoolean("ok", false);
        return result;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
