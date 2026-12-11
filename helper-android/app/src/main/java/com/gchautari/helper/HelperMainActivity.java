package com.gchautari.helper;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

public class HelperMainActivity extends Activity {
    private static final String MAIN_APP_PACKAGE = "com.gchautari.app";
    private TextView mainStatusView;
    private TextView accStatusView;

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private GradientDrawable roundedBox(String bgHex, String strokeHex, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(bgHex));
        d.setCornerRadius(dp(radiusDp));
        if (strokeHex != null) {
            d.setStroke(dp(1), Color.parseColor(strokeHex));
        }
        return d;
    }

    private boolean isMainAppTrusted() {
        try {
            return getPackageManager().checkSignatures(getPackageName(), MAIN_APP_PACKAGE) == PackageManager.SIGNATURE_MATCH;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean isAccessibilityActive() {
        if (RemoteControlAccessibilityService.isConnected()) return true;
        try {
            String enabled = Settings.Secure.getString(
                getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabled == null || enabled.isEmpty()) return false;
            String expected = new ComponentName(
                getPackageName(),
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

    private void refreshStatus() {
        boolean mainOk = isMainAppTrusted();
        boolean accOk = isAccessibilityActive();
        if (mainStatusView != null) {
            mainStatusView.setText(mainOk
                ? "✓ मुख्य G CHAUTARI एप (एउटै कुञ्जी) जडान भएको छ"
                : "⚠ मुख्य G CHAUTARI एप भेटिएन वा साइन कुञ्जी फरक छ");
            mainStatusView.setTextColor(Color.parseColor(mainOk ? "#6EE7B7" : "#FCD34D"));
        }
        if (accStatusView != null) {
            accStatusView.setText(accOk
                ? "✓ Accessibility कन्ट्रोल सक्रिय छ — अब मुख्य एपबाट Remote Help चलाउनुहोस्"
                : "• Accessibility सेवा निष्क्रिय छ — तलको बटनबाट अन गर्नुहोस्");
            accStatusView.setTextColor(Color.parseColor(accOk ? "#6EE7B7" : "#FCA5A5"));
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#0B111A"));
        scroll.setFillViewport(true);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(42), dp(20), dp(28));
        scroll.addView(root);

        TextView title = new TextView(this);
        title.setText("G CHAUTARI Control Helper");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTypeface(null, Typeface.BOLD);
        root.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("यो G CHAUTARI को वैकल्पिक ब्याकग्राउन्ड प्लगइन हो (होम स्क्रिनमा अलग एप आइकन देखिँदैन)। मुख्य एपबाट वा Accessibility सेटिङबाट मात्र यो सेटअप खुल्छ।");
        subtitle.setTextColor(Color.parseColor("#CBD5E1"));
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        LinearLayout.LayoutParams subP = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subP.topMargin = dp(8);
        root.addView(subtitle, subP);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(16), dp(16), dp(16));
        card.setBackground(roundedBox("#131D2B", "#263548", 16));
        LinearLayout.LayoutParams cardP = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        cardP.topMargin = dp(20);

        mainStatusView = new TextView(this);
        mainStatusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        card.addView(mainStatusView);

        accStatusView = new TextView(this);
        accStatusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        LinearLayout.LayoutParams accP = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        accP.topMargin = dp(10);
        card.addView(accStatusView, accP);
        root.addView(card, cardP);

        Button btnAcc = new Button(this);
        btnAcc.setText("१. Accessibility सेवा अन गर्नुहोस्");
        btnAcc.setAllCaps(false);
        btnAcc.setTextColor(Color.parseColor("#04120E"));
        btnAcc.setTypeface(null, Typeface.BOLD);
        btnAcc.setBackground(roundedBox("#10B981", null, 14));
        btnAcc.setOnClickListener(v -> {
            try {
                startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
            } catch (Throwable ignored) {
            }
        });
        LinearLayout.LayoutParams b1P = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(50)
        );
        b1P.topMargin = dp(20);
        root.addView(btnAcc, b1P);

        Button btnRestricted = new Button(this);
        btnRestricted.setText("२. Restricted Settings खोल्नुहोस् (Android 13+)");
        btnRestricted.setAllCaps(false);
        btnRestricted.setTextColor(Color.WHITE);
        btnRestricted.setBackground(roundedBox("#1E293B", "#38BDF8", 14));
        btnRestricted.setOnClickListener(v -> {
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                i.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(i);
            } catch (Throwable ignored) {
            }
        });
        LinearLayout.LayoutParams b2P = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(48)
        );
        b2P.topMargin = dp(12);
        root.addView(btnRestricted, b2P);

        TextView restrictedNote = new TextView(this);
        restrictedNote.setText("नोट: Android 13+ मा Accessibility अन नहुने समस्या आए माथिको बटन २ थिची App Info को माथि दायाँ (⋮) बाट 'Allow restricted settings' अन गर्नुहोस्।");
        restrictedNote.setTextColor(Color.parseColor("#94A3B8"));
        restrictedNote.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        LinearLayout.LayoutParams noteP = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        noteP.topMargin = dp(10);
        root.addView(restrictedNote, noteP);

        Button btnOpenMain = new Button(this);
        btnOpenMain.setText("मुख्य G CHAUTARI एप खोल्नुहोस्");
        btnOpenMain.setAllCaps(false);
        btnOpenMain.setTextColor(Color.parseColor("#E2E8F0"));
        btnOpenMain.setBackground(roundedBox("#172130", "#334155", 14));
        btnOpenMain.setOnClickListener(v -> {
            try {
                Intent launch = getPackageManager().getLaunchIntentForPackage(MAIN_APP_PACKAGE);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(launch);
                }
            } catch (Throwable ignored) {
            }
        });
        LinearLayout.LayoutParams b3P = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(48)
        );
        b3P.topMargin = dp(18);
        root.addView(btnOpenMain, b3P);

        TextView footer = new TextView(this);
        footer.setGravity(Gravity.CENTER_HORIZONTAL);
        footer.setText("० बाइट इन्टरनेट अनुमति · केवल G CHAUTARI सँग सुरक्षित जडान");
        footer.setTextColor(Color.parseColor("#64748B"));
        footer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        LinearLayout.LayoutParams fP = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        fP.topMargin = dp(24);
        root.addView(footer, fP);

        setContentView(scroll);
        refreshStatus();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshStatus();
    }
}
