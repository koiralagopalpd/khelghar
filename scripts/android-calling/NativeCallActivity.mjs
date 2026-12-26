// Dedicated Android Native Calling Engine module (isolated from general configure-android.mjs changes).
// Exports the generated NativeCallActivity.java source for the configured Android package.

export function buildNativeCallActivityCode(pkgName) {
  return `package ${pkgName};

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
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.Rational;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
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
    private static volatile boolean activityInForeground = false;
    private static final ConcurrentLinkedQueue<String> pendingSignals = new ConcurrentLinkedQueue<>();
    private static volatile boolean webRtcInitialized = false;

    public static boolean isCallActive() {
        return activeInstance != null && !activeCallIdStatic.isEmpty() && !activeInstance.isFinishing();
    }

    public static boolean isActivityInForeground() {
        return activityInForeground && activeInstance != null && !activeInstance.isFinishing() && !activeInstance.ending;
    }

    public static String getActiveCallStateJson() {
        NativeCallActivity inst = activeInstance;
        JSONObject o = new JSONObject();
        try {
            boolean active = inst != null && !activeCallIdStatic.isEmpty() && !inst.isFinishing() && !inst.ending;
            o.put("active", active);
            if (active) {
                o.put("callId", inst.callId);
                o.put("peerUid", inst.peerUid);
                o.put("peerName", inst.peerName);
                o.put("mode", inst.mode);
                o.put("role", inst.role);
                o.put("muted", inst.muted);
                o.put("speakerOn", inst.speakerOn);
                o.put("activeRoute", inst.activeAudioRoute);
                o.put("connected", inst.connected);
                o.put("startedAt", inst.connectedAtMs);
                o.put("phase", inst.callPhase.name());
            }
        } catch (Throwable ignored) {}
        return o.toString();
    }

    public static void onAudioRouteChanged(String stateJson) {
        NativeCallActivity inst = activeInstance;
        if (inst == null || inst.isFinishing() || stateJson == null || stateJson.isEmpty()) return;
        inst.runOnUiThread(() -> inst.syncAudioStateFromJson(stateJson));
    }

    public static void onAudioInterruptionChanged(boolean interrupted, String reason) {
        NativeCallActivity inst = activeInstance;
        if (inst == null || inst.isFinishing() || inst.ending) return;
        inst.runOnUiThread(() -> inst.handleAudioInterruption(interrupted, reason != null ? reason : ""));
    }

    public static boolean endCallFromAction(Context ctx, String targetCallId, String reason) {
        NativeCallActivity inst = activeInstance;
        if (inst == null || inst.isFinishing()) return false;
        if (targetCallId != null && !targetCallId.isEmpty() && !targetCallId.equals(inst.callId)) {
            return false;
        }
        final String safeReason = (reason != null && !reason.isEmpty()) ? reason : "hangup";
        inst.runOnUiThread(() -> inst.finishCallInternal(true, safeReason));
        return true;
    }

    public static boolean endCallFromTelecom(String targetCallId, boolean isReject) {
        NativeCallActivity inst = activeInstance;
        if (inst == null || inst.isFinishing()) return false;
        if (targetCallId == null || targetCallId.isEmpty() || !targetCallId.equals(inst.callId)) {
            return false;
        }
        final String reason = isReject ? "rejected" : "telecom_end";
        inst.runOnUiThread(() -> inst.finishCallInternal(true, reason));
        return true;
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
            if (held) {
                // Another Telecom call (SIM / Messenger / WhatsApp / etc.) was answered and took over.
                // End this call cleanly on BOTH sides instead of leaving it stuck on hold.
                inst.runOnUiThread(() -> inst.finishCallInternal(true, "external_call"));
            }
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

    private static final String TAG = "GChautariCall";
    private static final String API_ORIGIN = "https://khelghar-b8z.pages.dev";
    private static final String CALL_STATE_PREFS = "gchautari_call_state";

    private enum CallPhase {
        IDLE, STARTING, RINGING, CONNECTING, CONNECTED, RECONNECTING, ENDING, ENDED
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService netExec = Executors.newFixedThreadPool(3);
    private final ScheduledExecutorService pollExec = Executors.newSingleThreadScheduledExecutor();
    private volatile ScheduledFuture<?> pollFuture = null;
    private volatile boolean pollInFlight = false;
    private final Map<String, Boolean> seenSignalIds = Collections.synchronizedMap(
        new LinkedHashMap<String, Boolean>(128, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) {
                return size() > 240;
            }
        }
    );
    private final ConcurrentLinkedQueue<String> pendingAckIds = new ConcurrentLinkedQueue<>();
    private volatile CallPhase callPhase = CallPhase.IDLE;
    private String authToken = "";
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
    private String activeAudioRoute = "earpiece";
    private boolean bluetoothAvail = false;
    private boolean wiredAvail = false;
    private boolean cameraOff = false;
    private boolean peerCameraOff = false;
    private boolean frontCamera = true;
    private boolean screenSharing = false;
    private boolean peerScreenSharing = false;
    private boolean connected = false;
    private boolean ending = false;
    private boolean launchingScreenShare = false;
    private boolean pausedCameraForBackground = false;
    private int cameraResumeRetries = 0;
    private Runnable cameraResumeRunnable = null;
    private boolean fromColdAccept = false;
    private boolean waitingForColdOffer = false;
    private boolean hasExplicitTurnOrIce = false;
    private boolean audioInterrupted = false;
    private boolean fgsWarningShown = false;
    private boolean permissionsReadyForWebRtc = false;
    private boolean turnReadyForWebRtc = true;
    private Runnable turnWaitFallbackRunnable = null;
    private boolean peerRinging = false;
    private boolean peerAnswered = false;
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
    private PeerConnection retiringPc;
    private Runnable retiringPcCloseRunnable = null;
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
    private final ConcurrentHashMap<String, Integer> sfuSubscribeRetries = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Runnable> sfuSubscribeRetryRunnables = new ConcurrentHashMap<>();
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
    private View btnMusic;
    private View btnHangup;
    private LinearLayout musicBar;
    private TextView musicStatusText;
    private View btnMusicPrev;
    private View btnMusicPlay;
    private View btnMusicNext;
    private SeekBar musicVolumeSeek;
    private WebView musicWebView;
    private boolean musicBarVisible = false;
    private boolean musicInitialized = false;
    private boolean musicReady = false;
    private boolean musicPlaying = false;
    private int musicVolume = 60;
    private int musicTrackIndex = -1;
    private int musicTrackCount = 0;
    private long musicLastPositionMs = 0L;
    private long musicRemoteGuardUntilMs = 0L;
    private JSONObject pendingMusicRemote = null;
    private Runnable musicBarHideRunnable = null;
    private static final long MUSIC_BAR_AUTO_HIDE_MS = 6000L;
    private static final String MUSIC_PLAYER_URL = "https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/playlists/soundcloud%253Aplaylists%253A2338564695&color=%2310b981&auto_play=false&hide_related=true&show_comments=false&show_user=false&show_reposts=false&show_teaser=false&visual=false";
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
    private int insetTopPx = 0;
    private int insetBottomPx = 0;
    private int insetLeftPx = 0;
    private int insetRightPx = 0;
    private int dockButtonStripHeightPx = 0;
    private LinearLayout bottomDockPill;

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

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                minimizeNativeCall();
            }
        });

        parseConfig(getIntent() != null ? getIntent().getStringExtra(EXTRA_CONFIG_JSON) : "");
        if (callId.isEmpty() || peerUid.isEmpty()) {
            finish();
            return;
        }
        activeInstance = this;
        activeCallIdStatic = callId;
        activityInForeground = true;
        // Never force speakerphone when wired/Bluetooth headphones are connected.
        // Pass "auto" to CallAudioController so priority is: Bluetooth -> Wired -> (video ? speaker : earpiece).
        if ("callee".equals(role)) {
            try { IncomingCallHelper.stopRingingOnly(); } catch (Throwable ignored) {}
            try { IncomingCallHelper.dismissIncomingCall(getApplicationContext(), callId, false); } catch (Throwable ignored) {}
        }
        speakerOn = false;
        activeAudioRoute = "auto";
        cameraOff = !"video".equals(mode);

        buildUi();
        updateControlsUi();
        updatePipParams();

        transitionPhase(CallPhase.STARTING, "native_ready");
        emitState("starting", "native_ready");
        setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
        CallForegroundService.startForCall(getApplicationContext(), callId, chatId, peerUid, peerName, "video".equals(mode), role);
        CallAudioController.activate(getApplicationContext(), "video".equals(mode), "auto");
        syncAudioStateFromJson(CallAudioController.getStateJson(getApplicationContext()));
        registerNetworkChangeCallback();
        startNativeSignalPolling();

        if (fromColdAccept || ("callee".equals(role) && initialOfferSdp.isEmpty())) {
            waitingForColdOffer = initialOfferSdp.isEmpty();
            if (!hasExplicitTurnOrIce && !authToken.isEmpty()) {
                turnReadyForWebRtc = false;
                fetchTurnCredentialsAsync();
            }
        }

        if (hasRequiredPermissions()) {
            permissionsReadyForWebRtc = true;
            maybeStartWebRtcWhenReady("permissions_ready");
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
        } else if (waitingForColdOffer) {
            timeoutRunnable = () -> {
                if (!connected && !offerApplied && !ending) {
                    emitSignal("end", null, "offer_timeout");
                    finishCallInternal(false, "offer_timeout");
                }
            };
            mainHandler.postDelayed(timeoutRunnable, 25000L);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    private void parseConfig(String raw) {
        iceServers.clear();
        hasExplicitTurnOrIce = false;
        fromColdAccept = false;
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
                fromColdAccept = o.optBoolean("fromColdAccept", false);
                authToken = o.optString("authToken", "").trim();
                JSONObject offer = o.optJSONObject("offer");
                if (offer != null) {
                    initialOfferType = offer.optString("type", "offer");
                    initialOfferSdp = offer.optString("sdp", "");
                }
                JSONArray arr = o.optJSONArray("iceServers");
                if (arr != null && arr.length() > 0) {
                    parseIceServersArray(arr);
                    if (!iceServers.isEmpty()) {
                        hasExplicitTurnOrIce = true;
                    }
                }
            } catch (Throwable t) {
                logCallWarn("parseConfig", t);
            }
        }
        try {
            SharedPreferences capStorage = getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
            if (authToken.isEmpty()) {
                String stored = capStorage.getString("gchautari.native.session", "");
                if (stored != null) authToken = stored.trim();
            }
            if (myUid.isEmpty()) {
                String storedUid = capStorage.getString("gchautari.native.uid", "");
                if (storedUid != null) myUid = storedUid.trim();
            }
        } catch (Throwable t) {
            logCallWarn("readCapacitorStorage", t);
        }
        if (chatId.isEmpty() && !myUid.isEmpty() && !peerUid.isEmpty()) {
            chatId = myUid.compareTo(peerUid) <= 0 ? (myUid + "_" + peerUid) : (peerUid + "_" + myUid);
        }
        if (iceServers.isEmpty()) {
            iceServers.add(PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer());
            iceServers.add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer());
        }
    }

    private void parseIceServersArray(JSONArray arr) {
        if (arr == null) return;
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

    private void fetchTurnCredentialsAsync() {
        if (netExec.isShutdown() || authToken.isEmpty()) {
            turnReadyForWebRtc = true;
            maybeStartWebRtcWhenReady("turn_skipped");
            return;
        }
        turnWaitFallbackRunnable = () -> {
            if (!turnReadyForWebRtc && !ending) {
                turnReadyForWebRtc = true;
                logCallInfo("turn fetch timeout — proceeding with STUN fallback");
                maybeStartWebRtcWhenReady("turn_timeout_fallback");
            }
        };
        mainHandler.postDelayed(turnWaitFallbackRunnable, 3500L);
        netExec.execute(() -> {
            HttpResult res = performNativeHttp("GET", API_ORIGIN + "/api/turn-credentials", null);
            mainHandler.post(() -> {
                if (turnWaitFallbackRunnable != null) {
                    mainHandler.removeCallbacks(turnWaitFallbackRunnable);
                    turnWaitFallbackRunnable = null;
                }
                if (ending) return;
                if (res.status >= 200 && res.status < 300) {
                    JSONArray arr = res.data.optJSONArray("iceServers");
                    if (arr != null && arr.length() > 0 && !webrtcStarted) {
                        iceServers.clear();
                        parseIceServersArray(arr);
                        if (iceServers.isEmpty()) {
                            iceServers.add(PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer());
                            iceServers.add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer());
                        }
                    }
                } else {
                    logCallWarn("fetchTurnCredentialsAsync HTTP " + res.status, null);
                }
                turnReadyForWebRtc = true;
                maybeStartWebRtcWhenReady("turn_ready");
            });
        });
    }

    private void maybeStartWebRtcWhenReady(String reason) {
        if (ending || webrtcStarted) return;
        if (!permissionsReadyForWebRtc || !turnReadyForWebRtc) return;
        transitionPhase(CallPhase.CONNECTING, reason);
        startWebRtcCall();
    }

    private void startNativeSignalPolling() {
        if (pollExec.isShutdown() || authToken.isEmpty() || callId.isEmpty()) return;
        scheduleNextPoll(150L);
    }

    private void scheduleNextPoll(long delayMs) {
        if (ending || pollExec.isShutdown()) return;
        try {
            pollFuture = pollExec.schedule(this::pollSignalInboxOnce, Math.max(80L, delayMs), TimeUnit.MILLISECONDS);
        } catch (Throwable ignored) {}
    }

    private void pollSignalInboxOnce() {
        if (ending || authToken.isEmpty() || callId.isEmpty() || pollInFlight) {
            return;
        }
        pollInFlight = true;
        try {
            List<String> ackBatch = new ArrayList<>();
            String aid;
            while (ackBatch.size() < 40 && (aid = pendingAckIds.poll()) != null) {
                if (!aid.isEmpty()) ackBatch.add(aid);
            }
            String url = API_ORIGIN + "/api/call-inbox/poll";
            if (!ackBatch.isEmpty()) {
                url += "?ack=" + Uri.encode(TextUtils.join(",", ackBatch));
            }
            HttpResult res = performNativeHttp("GET", url, null);
            if (res.status >= 200 && res.status < 300) {
                JSONArray events = res.data.optJSONArray("events");
                if (events != null && events.length() > 0) {
                    for (int i = 0; i < events.length(); i++) {
                        JSONObject ev = events.optJSONObject(i);
                        if (ev == null) continue;
                        String evCallId = ev.optString("callId", "");
                        // NEVER swallow/ACK events belonging to a different callId!
                        if (!callId.equals(evCallId)) continue;
                        String signalType = ev.optString("signalType", "");
                        if (signalType.isEmpty()) signalType = ev.optString("type", "");
                        if (!signalType.isEmpty()) {
                            ev.put("type", signalType);
                        }
                        String sigId = ev.optString("signalId", "");
                        if (!sigId.isEmpty()) {
                            pendingAckIds.offer(sigId);
                        }
                        final String evJson = ev.toString();
                        mainHandler.post(() -> handleIncomingSignal(evJson));
                    }
                }
            }
        } catch (Throwable t) {
            logCallWarn("pollSignalInboxOnce", t);
        } finally {
            pollInFlight = false;
            if (!ending) {
                scheduleNextPoll(connected ? 1800L : 700L);
            }
        }
    }

    private void logCallWarn(String op, Throwable t) {
        if (t != null) {
            Log.w(TAG, op + " [" + callId + "]: " + t.getClass().getSimpleName() + ": " + t.getMessage(), t);
        } else {
            Log.w(TAG, op + " [" + callId + "]");
        }
    }

    private void logCallInfo(String msg) {
        Log.i(TAG, "[" + callId + "] " + msg);
    }

    private synchronized boolean transitionPhase(CallPhase next, String reason) {
        CallPhase prev = callPhase;
        if (prev == CallPhase.ENDED) return false;
        if (prev == CallPhase.ENDING && next != CallPhase.ENDED) return false;
        if (prev == next) return false;
        callPhase = next;
        if (next == CallPhase.ENDING || next == CallPhase.ENDED) {
            ending = true;
        }
        logCallInfo("phase " + prev.name() + " -> " + next.name() + (reason != null && !reason.isEmpty() ? " (" + reason + ")" : ""));
        if (next == CallPhase.ENDED) {
            clearActiveCallState();
        } else {
            persistActiveCallState();
        }
        return true;
    }

    private void persistActiveCallState() {
        if (callId.isEmpty()) return;
        try {
            SharedPreferences prefs = getSharedPreferences(CALL_STATE_PREFS, Context.MODE_PRIVATE);
            prefs.edit()
                .putString("callId", callId)
                .putString("chatId", chatId)
                .putString("peerUid", peerUid)
                .putString("peerName", peerName)
                .putString("role", role)
                .putString("mode", mode)
                .putString("phase", callPhase.name())
                .putLong("updatedAtMs", System.currentTimeMillis())
                .apply();
        } catch (Throwable t) {
            logCallWarn("persistActiveCallState", t);
        }
    }

    private void clearActiveCallState() {
        try {
            SharedPreferences prefs = getSharedPreferences(CALL_STATE_PREFS, Context.MODE_PRIVATE);
            String savedId = prefs.getString("callId", "");
            if (savedId == null || savedId.isEmpty() || savedId.equals(callId)) {
                prefs.edit().clear().apply();
            }
        } catch (Throwable t) {
            logCallWarn("clearActiveCallState", t);
        }
    }

    private void scheduleRetiringPcClose(final PeerConnection oldPc) {
        if (oldPc == null) return;
        if (retiringPc != null && retiringPc != oldPc) {
            disposeRetiringPcNow();
        }
        retiringPc = oldPc;
        if (retiringPcCloseRunnable != null) {
            mainHandler.removeCallbacks(retiringPcCloseRunnable);
        }
        retiringPcCloseRunnable = () -> {
            if (retiringPc == oldPc) {
                disposeRetiringPcNow();
            }
        };
        mainHandler.postDelayed(retiringPcCloseRunnable, 4500L);
    }

    private void disposeRetiringPcNow() {
        if (retiringPcCloseRunnable != null) {
            mainHandler.removeCallbacks(retiringPcCloseRunnable);
            retiringPcCloseRunnable = null;
        }
        PeerConnection pc = retiringPc;
        retiringPc = null;
        if (pc != null) {
            try { pc.close(); } catch (Throwable t) { logCallWarn("retiringPc.close", t); }
            try { pc.dispose(); } catch (Throwable t) { logCallWarn("retiringPc.dispose", t); }
        }
    }

    private static class HttpResult {
        final int status;
        final JSONObject data;
        HttpResult(int status, JSONObject data) {
            this.status = status;
            this.data = data != null ? data : new JSONObject();
        }
    }

    private HttpResult performNativeHttp(String method, String fullUrl, JSONObject bodyObj) {
        HttpURLConnection conn = null;
        InputStream in = null;
        try {
            URL url = new URL(fullUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(12000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("X-Client-Platform", "capacitor-android");
            if (!authToken.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + authToken);
            }
            if ("POST".equals(method) || "PUT".equals(method)) {
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = (bodyObj != null ? bodyObj.toString() : "{}").getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
            }
            int status = conn.getResponseCode();
            in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            StringBuilder sb = new StringBuilder();
            if (in != null) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        sb.append(line);
                    }
                }
                in = null;
            }
            String raw = sb.toString().trim();
            JSONObject parsed = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
            return new HttpResult(status, parsed);
        } catch (Throwable t) {
            logCallWarn("performNativeHttp(" + method + " " + fullUrl + ")", t);
            return new HttpResult(0, new JSONObject());
        } finally {
            if (in != null) {
                try { in.close(); } catch (Throwable ignored) {}
            }
            if (conn != null) {
                try { conn.disconnect(); } catch (Throwable ignored) {}
            }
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
            permissionsReadyForWebRtc = true;
            maybeStartWebRtcWhenReady("permissions_granted");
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
        rootLayout.setOnClickListener(v -> toggleControlsVisibility());

        // Remote full-screen hardware video renderer
        remoteRenderer = new SurfaceViewRenderer(this);
        FrameLayout.LayoutParams remoteLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        );
        rootLayout.addView(remoteRenderer, remoteLp);
        remoteRenderer.setVisibility(View.GONE);
        remoteRenderer.setClickable(true);
        remoteRenderer.setOnClickListener(v -> toggleControlsVisibility());

        // Audio / waiting avatar stage
        avatarCenter = new LinearLayout(this);
        avatarCenter.setOrientation(LinearLayout.VERTICAL);
        avatarCenter.setGravity(Gravity.CENTER);
        avatarCenter.setClickable(true);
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

        // Top overlay bar (padding dynamically adjusted via WindowInsetsCompat)
        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        insetTopPx = dp(32);
        topBar.setPadding(dp(14), insetTopPx + dp(10), dp(14), dp(16));
        GradientDrawable topGrad = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { Color.parseColor("#CC070B10"), Color.parseColor("#55070B10"), Color.parseColor("#00070B10") }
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

        btnMusic = createCircleIconButton("music", 38, "#33FFFFFF", "#FFFFFF");
        btnMusic.setOnClickListener(v -> toggleMusicBar());
        LinearLayout.LayoutParams musicLp = new LinearLayout.LayoutParams(dp(38), dp(38));
        musicLp.rightMargin = dp(8);
        topBar.addView(btnMusic, musicLp);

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

        // Floating auto-hide shared in-call Music Bar
        musicBar = new LinearLayout(this);
        musicBar.setOrientation(LinearLayout.VERTICAL);
        musicBar.setPadding(dp(12), dp(10), dp(12), dp(10));
        musicBar.setBackground(roundBgStroke("#EB0F172A", "#6610B981", 1.1f, 16f));
        musicBar.setElevation(dp(11));
        musicBar.setVisibility(View.GONE);

        LinearLayout musicTopRow = new LinearLayout(this);
        musicTopRow.setOrientation(LinearLayout.HORIZONTAL);
        musicTopRow.setGravity(Gravity.CENTER_VERTICAL);

        musicStatusText = new TextView(this);
        musicStatusText.setText("साझा संगीत · रोकिएको");
        musicStatusText.setTextColor(Color.parseColor("#E2E8F0"));
        musicStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        musicStatusText.setTypeface(Typeface.DEFAULT_BOLD);
        musicStatusText.setSingleLine(true);
        musicStatusText.setEllipsize(TextUtils.TruncateAt.END);
        musicTopRow.addView(musicStatusText, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        btnMusicPrev = createCircleIconButton("prev_track", 34, "#26FFFFFF", "#FFFFFF");
        btnMusicPrev.setOnClickListener(v -> { scheduleMusicBarAutoHide(); playRandomMusicTrack(true); });
        LinearLayout.LayoutParams mpLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        mpLp.rightMargin = dp(8);
        musicTopRow.addView(btnMusicPrev, mpLp);

        btnMusicPlay = createCircleIconButton("resume", 36, "#10B981", "#052E16");
        btnMusicPlay.setOnClickListener(v -> { scheduleMusicBarAutoHide(); toggleMusicPlayback(); });
        LinearLayout.LayoutParams mplLp = new LinearLayout.LayoutParams(dp(36), dp(36));
        mplLp.rightMargin = dp(8);
        musicTopRow.addView(btnMusicPlay, mplLp);

        btnMusicNext = createCircleIconButton("next_track", 34, "#26FFFFFF", "#FFFFFF");
        btnMusicNext.setOnClickListener(v -> { scheduleMusicBarAutoHide(); playRandomMusicTrack(true); });
        musicTopRow.addView(btnMusicNext, new LinearLayout.LayoutParams(dp(34), dp(34)));

        musicBar.addView(musicTopRow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout musicVolRow = new LinearLayout(this);
        musicVolRow.setOrientation(LinearLayout.HORIZONTAL);
        musicVolRow.setGravity(Gravity.CENTER_VERTICAL);
        musicVolRow.setPadding(0, dp(8), 0, 0);

        TextView musicVolLabel = new TextView(this);
        musicVolLabel.setText("संगीत भोल्युम");
        musicVolLabel.setTextColor(Color.parseColor("#94A3B8"));
        musicVolLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        musicVolRow.addView(musicVolLabel);

        musicVolumeSeek = new SeekBar(this);
        musicVolumeSeek.setMax(100);
        musicVolumeSeek.setProgress(musicVolume);
        musicVolumeSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (fromUser) {
                    musicVolume = Math.max(0, Math.min(100, progress));
                    evalMusicJs("if (window.__gmSetVol) window.__gmSetVol(" + musicVolume + ");");
                    scheduleMusicBarAutoHide();
                }
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) { cancelMusicBarAutoHide(); }
            @Override public void onStopTrackingTouch(SeekBar seekBar) { scheduleMusicBarAutoHide(); }
        });
        LinearLayout.LayoutParams volSeekLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        volSeekLp.leftMargin = dp(10);
        musicVolRow.addView(musicVolumeSeek, volSeekLp);

        musicBar.addView(musicVolRow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout.LayoutParams musicBarLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        musicBarLp.topMargin = dp(76);
        musicBarLp.leftMargin = dp(14);
        musicBarLp.rightMargin = dp(14);
        rootLayout.addView(musicBar, musicBarLp);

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

        // Bottom control dock (responsive sizing + WindowInsetsCompat nav-bar clearance)
        bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER);
        insetBottomPx = dp(24);
        bottomBar.setPadding(dp(10), dp(12), dp(10), insetBottomPx + dp(10));
        GradientDrawable botGrad = new GradientDrawable(
            GradientDrawable.Orientation.BOTTOM_TOP,
            new int[] { Color.parseColor("#D9070B10"), Color.parseColor("#66070B10"), Color.parseColor("#00070B10") }
        );
        bottomBar.setBackground(botGrad);

        bottomDockPill = new LinearLayout(this);
        bottomDockPill.setOrientation(LinearLayout.HORIZONTAL);
        bottomDockPill.setGravity(Gravity.CENTER);
        bottomDockPill.setBackground(roundBgStroke("#B30B1220", "#29FFFFFF", 1f, 34f));

        DisplayMetrics dm = getResources().getDisplayMetrics();
        float screenWidthDp = (dm != null && dm.density > 0f) ? (dm.widthPixels / dm.density) : 360f;
        // Budget for 6 buttons + inner margins + outer screen margins on phones from 320dp to tablets
        float usableDp = Math.max(292f, Math.min(440f, screenWidthDp - 24f));
        int sideMarginDp = usableDp < 350f ? 3 : 5;
        int pillPadH = usableDp < 350f ? 6 : 10;
        int pillPadV = 8;
        // Total margin space = 12 * sideMarginDp + 2 * pillPadH
        float availForBtns = usableDp - (12f * sideMarginDp) - (2f * pillPadH);
        int baseSizeDp = Math.max(40, Math.min(50, (int) Math.floor((availForBtns - 8f) / 6f)));
        int flipSizeDp = Math.max(38, baseSizeDp - 2);
        int hangupSizeDp = Math.max(44, Math.min(56, baseSizeDp + 4));
        dockButtonStripHeightPx = dp(hangupSizeDp + pillPadV * 2 + 24);
        bottomDockPill.setPadding(dp(pillPadH), dp(pillPadV), dp(pillPadH), dp(pillPadV));

        btnMute = createCircleIconButton("mic", baseSizeDp, "#33FFFFFF", "#FFFFFF");
        btnMute.setOnClickListener(v -> {
            toggleMute();
            if (controlsVisible && "video".equals(mode) && connected) scheduleControlsAutoHide();
        });

        btnSpeaker = createCircleIconButton("speaker", baseSizeDp, "#33FFFFFF", "#FFFFFF");
        btnSpeaker.setOnClickListener(v -> {
            toggleSpeaker();
            if (controlsVisible && "video".equals(mode) && connected) scheduleControlsAutoHide();
        });

        btnCamera = createCircleIconButton("cam", baseSizeDp, "#33FFFFFF", "#FFFFFF");
        btnCamera.setOnClickListener(v -> {
            toggleCamera();
            if (controlsVisible && "video".equals(mode) && connected) scheduleControlsAutoHide();
        });

        btnFlip = createCircleIconButton("flip", flipSizeDp, "#33FFFFFF", "#FFFFFF");
        btnFlip.setOnClickListener(v -> {
            flipCamera();
            if (controlsVisible && "video".equals(mode) && connected) scheduleControlsAutoHide();
        });

        btnScreen = createCircleIconButton("screen", baseSizeDp, "#33FFFFFF", "#FFFFFF");
        btnScreen.setOnClickListener(v -> {
            toggleScreenShare();
            if (controlsVisible && "video".equals(mode) && connected) scheduleControlsAutoHide();
        });

        btnHangup = createCircleIconButton("hangup", hangupSizeDp, "#EF4444", "#FFFFFF");
        btnHangup.setOnClickListener(v -> {
            emitSignal("end", null, connected ? "hangup" : "cancelled");
            finishCallInternal(false, "hangup");
        });

        addControlBtn(btnMute, baseSizeDp, sideMarginDp);
        addControlBtn(btnSpeaker, baseSizeDp, sideMarginDp);
        addControlBtn(btnCamera, baseSizeDp, sideMarginDp);
        addControlBtn(btnFlip, flipSizeDp, sideMarginDp);
        addControlBtn(btnScreen, baseSizeDp, sideMarginDp);
        addControlBtn(btnHangup, hangupSizeDp, sideMarginDp);

        bottomBar.addView(bottomDockPill, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        rootLayout.addView(bottomBar, botLp);

        // Apply real Android system bar / cutout / 3-button navigation bar insets
        ViewCompat.setOnApplyWindowInsetsListener(rootLayout, (v, windowInsets) -> {
            Insets sys = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            insetTopPx = Math.max(sys.top, dp(12));
            insetBottomPx = Math.max(sys.bottom, dp(10));
            insetLeftPx = Math.max(sys.left, 0);
            insetRightPx = Math.max(sys.right, 0);
            applySystemInsetsLayout();
            return windowInsets;
        });

        setContentView(rootLayout);
        ViewCompat.requestApplyInsets(rootLayout);
    }

    private void applySystemInsetsLayout() {
        if (topBar != null) {
            topBar.setPadding(insetLeftPx + dp(14), insetTopPx + dp(8), insetRightPx + dp(14), dp(14));
        }
        if (bottomBar != null) {
            bottomBar.setPadding(insetLeftPx + dp(8), dp(10), insetRightPx + dp(8), insetBottomPx + dp(12));
        }
        if (waitingBanner != null && waitingBanner.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams wlp = (FrameLayout.LayoutParams) waitingBanner.getLayoutParams();
            wlp.topMargin = insetTopPx + dp(68);
            wlp.leftMargin = insetLeftPx + dp(14);
            wlp.rightMargin = insetRightPx + dp(14);
            waitingBanner.setLayoutParams(wlp);
        }
        if (musicBar != null && musicBar.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams mlp = (FrameLayout.LayoutParams) musicBar.getLayoutParams();
            mlp.topMargin = insetTopPx + dp(68);
            mlp.leftMargin = insetLeftPx + dp(14);
            mlp.rightMargin = insetRightPx + dp(14);
            musicBar.setLayoutParams(mlp);
        }
        if (noticeBanner != null && noticeBanner.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams nlp = (FrameLayout.LayoutParams) noticeBanner.getLayoutParams();
            nlp.topMargin = insetTopPx + dp(72);
            nlp.leftMargin = insetLeftPx + dp(18);
            nlp.rightMargin = insetRightPx + dp(18);
            noticeBanner.setLayoutParams(nlp);
        }
        if (localPipCard != null && localPipCard.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams plp = (FrameLayout.LayoutParams) localPipCard.getLayoutParams();
            int minBottom = insetBottomPx + Math.max(dockButtonStripHeightPx, dp(88));
            if (plp.bottomMargin < minBottom) {
                plp.bottomMargin = minBottom;
            }
            int minRight = insetRightPx + dp(14);
            if (plp.rightMargin < minRight) {
                plp.rightMargin = minRight;
            }
            localPipCard.setLayoutParams(plp);
        }
    }

    private void addControlBtn(View v, int sizeDp, int marginDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.leftMargin = dp(marginDp);
        lp.rightMargin = dp(marginDp);
        bottomDockPill.addView(v, lp);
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
                int minBottom = insetBottomPx + dp(20);
                int maxBottom = Math.max(minBottom, rootLayout.getHeight() - v.getHeight() - insetTopPx - dp(72));
                int maxRight = Math.max(insetRightPx + dp(10), rootLayout.getWidth() - v.getWidth() - insetLeftPx - dp(10));
                int nextRight = Math.max(insetRightPx + dp(8), Math.min(maxRight, Math.round(pipStartMarginX - dx)));
                int nextBottom = Math.max(minBottom, Math.min(maxBottom, Math.round(pipStartMarginY - dy)));
                lp.rightMargin = nextRight;
                lp.bottomMargin = nextBottom;
                v.setLayoutParams(lp);
                return true;
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                if (!pipMoved) {
                    flipCamera();
                } else {
                    int maxRight = Math.max(insetRightPx + dp(14), rootLayout.getWidth() - v.getWidth() - insetLeftPx - dp(14));
                    int snapRight = (lp.rightMargin > maxRight / 2) ? maxRight : (insetRightPx + dp(14));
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
        if (controlsHideRunnable != null) {
            mainHandler.removeCallbacks(controlsHideRunnable);
            controlsHideRunnable = null;
        }
        int vis = controlsVisible ? View.VISIBLE : View.GONE;
        topBar.setVisibility(vis);
        bottomBar.setVisibility(vis);
        if (!controlsVisible && noticeBanner != null && !waitingCallId.isEmpty()) {
            // Keep waiting banner visible if another call is ringing
        }
        // Keep local PiP visible gently above nav bar when controls are hidden during video call
        if (localPipCard != null && localPipCard.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams plp = (FrameLayout.LayoutParams) localPipCard.getLayoutParams();
            int targetBottom = controlsVisible
                ? (insetBottomPx + Math.max(dockButtonStripHeightPx, dp(88)))
                : (insetBottomPx + dp(18));
            plp.bottomMargin = targetBottom;
            localPipCard.setLayoutParams(plp);
        }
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
                if (localPipCard != null && localPipCard.getLayoutParams() instanceof FrameLayout.LayoutParams) {
                    FrameLayout.LayoutParams plp = (FrameLayout.LayoutParams) localPipCard.getLayoutParams();
                    plp.bottomMargin = insetBottomPx + dp(18);
                    localPipCard.setLayoutParams(plp);
                }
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
        boolean isBt = "bluetooth".equals(activeAudioRoute);
        boolean isWired = "wired".equals(activeAudioRoute);
        boolean isSpk = "speaker".equals(activeAudioRoute) && !isBt && !isWired;
        String spkIcon = isBt ? "bluetooth" : (isWired ? "headset" : (isSpk ? "speaker" : "earpiece"));
        String spkBg = (isBt || isWired) ? "#2563EB" : (isSpk ? "#10B981" : "#33FFFFFF");
        updateIconBtn(btnSpeaker, spkIcon, spkBg, "#FFFFFF");
        updateIconBtn(btnCamera, cameraOff ? "cam_off" : "cam", cameraOff ? "#FFFFFF" : "#33FFFFFF", cameraOff ? "#0F172A" : "#FFFFFF");
        updateIconBtn(btnScreen, screenSharing ? "screen_off" : "screen", screenSharing ? "#10B981" : "#33FFFFFF", "#FFFFFF");
        if (btnHold != null) {
            updateIconBtn(btnHold, localHeld ? "resume" : "hold", localHeld ? "#F59E0B" : "#33FFFFFF", localHeld ? "#0F172A" : "#FFFFFF");
        }
        updateMusicUi();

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
                .setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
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
            logCallWarn("startWebRtcCall", t);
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

        final PeerConnection[] pcRef = new PeerConnection[1];
        peerConnection = factory.createPeerConnection(config, new PeerConnection.Observer() {
            @Override
            public void onSignalingChange(PeerConnection.SignalingState state) {}

            @Override
            public void onIceConnectionChange(PeerConnection.IceConnectionState state) {
                mainHandler.post(() -> {
                    if (pcRef[0] != null && peerConnection != pcRef[0]) return;
                    handleIceConnectionState(state);
                });
            }

            @Override
            public void onConnectionChange(PeerConnection.PeerConnectionState state) {
                mainHandler.post(() -> {
                    if (pcRef[0] != null && peerConnection != pcRef[0]) return;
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
                    mainHandler.post(() -> {
                        if (pcRef[0] != null && peerConnection != pcRef[0]) return;
                        flushOutgoingIceBatch();
                    });
                }
            }

            @Override
            public void onIceCandidate(IceCandidate candidate) {
                if (candidate == null || ending) return;
                mainHandler.post(() -> {
                    if (pcRef[0] != null && peerConnection != pcRef[0]) return;
                    queueOutgoingIce(candidate);
                });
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
                if (receiver == null || receiver.track() == null) return;
                if (receiver.track() instanceof VideoTrack) {
                    final VideoTrack vt = (VideoTrack) receiver.track();
                    mainHandler.post(() -> {
                        peerAnswered = true;
                        stopOutgoingRingback();
                        attachRemoteVideoTrack(vt);
                    });
                } else if (receiver.track() instanceof org.webrtc.AudioTrack) {
                    try { receiver.track().setEnabled(true); } catch (Throwable ignored) {}
                    mainHandler.post(() -> {
                        peerAnswered = true;
                        stopOutgoingRingback();
                    });
                }
            }

            @Override
            public void onTrack(RtpTransceiver transceiver) {
                if (transceiver == null || transceiver.getReceiver() == null || transceiver.getReceiver().track() == null) return;
                if (transceiver.getReceiver().track() instanceof VideoTrack) {
                    final VideoTrack vt = (VideoTrack) transceiver.getReceiver().track();
                    mainHandler.post(() -> {
                        peerAnswered = true;
                        stopOutgoingRingback();
                        attachRemoteVideoTrack(vt);
                    });
                } else if (transceiver.getReceiver().track() instanceof org.webrtc.AudioTrack) {
                    try { transceiver.getReceiver().track().setEnabled(true); } catch (Throwable ignored) {}
                    mainHandler.post(() -> {
                        peerAnswered = true;
                        stopOutgoingRingback();
                    });
                }
            }
        });
        pcRef[0] = peerConnection;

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
        startCameraCaptureInternal(useFront, false);
    }

    private boolean startCameraCaptureInternal(boolean useFront, boolean isResumeAttempt) {
        try {
            stopCameraCaptureInternal();
            CameraVideoCapturer capturer = createCameraCapturer(useFront);
            if (capturer == null) {
                if (!isResumeAttempt) {
                    cameraOff = true;
                    showNotice("क्यामेरा उपलब्ध छैन — अडियो मोडमा कल हुँदैछ।");
                }
                return false;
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
            if (activityInForeground) {
                try { CallForegroundService.upgradeForCamera(getApplicationContext()); } catch (Throwable ignored) {}
            }
            if (localRenderer != null) {
                localRenderer.setMirror(useFront);
                localRenderer.requestLayout();
            }
            if (localVideoTrack != null) {
                localVideoTrack.setEnabled(!cameraOff && !localHeld);
            }
            cameraResumeRetries = 0;
            return true;
        } catch (Throwable t) {
            logCallWarn("startCameraCaptureInternal(resume=" + isResumeAttempt + ")", t);
            stopCameraCaptureInternal();
            // Do NOT permanently kill camera on transient Android 12-15/OEM resume contention
            if (!isResumeAttempt) {
                cameraOff = true;
                showNotice("क्यामेरा सुरु गर्न सकिएन।");
            }
            return false;
        }
    }

    private void scheduleCameraResume(long delayMs) {
        if (cameraResumeRunnable != null) {
            mainHandler.removeCallbacks(cameraResumeRunnable);
            cameraResumeRunnable = null;
        }
        if (ending || !"video".equals(mode) || cameraOff || screenSharing) return;
        cameraResumeRunnable = () -> {
            cameraResumeRunnable = null;
            if (ending || !activityInForeground || !"video".equals(mode) || cameraOff || screenSharing) return;
            if (!webrtcStarted || eglBase == null || localVideoSource == null) return;
            if (cameraCapturer != null) {
                pausedCameraForBackground = false;
                refreshVideoSurfacesAndTracks();
                return;
            }
            boolean ok = startCameraCaptureInternal(frontCamera, true);
            if (ok) {
                pausedCameraForBackground = false;
                refreshVideoSurfacesAndTracks();
                try {
                    JSONObject payload = new JSONObject();
                    payload.put("cameraOff", false);
                    payload.put("mode", mode);
                    emitSignal("cam_state", payload, "");
                } catch (Throwable ignored) {}
            } else if (cameraResumeRetries < 4) {
                long nextDelay = cameraResumeRetries == 0 ? 550L : (cameraResumeRetries == 1 ? 1100L : 1800L);
                cameraResumeRetries += 1;
                scheduleCameraResume(nextDelay);
            } else {
                cameraResumeRetries = 0;
                showNotice("क्यामेरा फेरि सुरु गर्न क्यामेरा बटन थिच्नुहोस्।");
            }
        };
        mainHandler.postDelayed(cameraResumeRunnable, Math.max(80L, delayMs));
    }

    private void refreshVideoSurfacesAndTracks() {
        try {
            if (remoteVideoTrack != null && remoteRenderer != null) {
                remoteVideoTrack.setEnabled(true);
                try { remoteVideoTrack.removeSink(remoteRenderer); } catch (Throwable ignored) {}
                remoteVideoTrack.addSink(remoteRenderer);
                remoteRenderer.requestLayout();
            }
            if (localVideoTrack != null && localRenderer != null) {
                boolean localShouldShow = ("video".equals(mode) && !cameraOff && !localHeld) || screenSharing;
                localVideoTrack.setEnabled(localShouldShow);
                try { localVideoTrack.removeSink(localRenderer); } catch (Throwable ignored) {}
                localVideoTrack.addSink(localRenderer);
                localRenderer.setMirror(!screenSharing && frontCamera);
                localRenderer.requestLayout();
            }
            updateControlsUi();
            updatePipParams();
        } catch (Throwable t) {
            logCallWarn("refreshVideoSurfacesAndTracks", t);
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
        if (held) stopOutgoingRingback();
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
        try {
            CallForegroundService.updateCallState(getApplicationContext(), held ? "होल्डमा" : "", "video".equals(mode), connected, held);
        } catch (Throwable ignored) {}
        updateControlsUi();
    }

    private void handleAudioInterruption(boolean interrupted, String reason) {
        if (ending) return;
        if (interrupted && "sim_call_answered".equals(reason)) {
            // A real SIM call was answered — end this call cleanly on BOTH sides.
            finishCallInternal(true, "external_call");
            return;
        }
        audioInterrupted = interrupted;
        if (interrupted) {
            stopOutgoingRingback();
            if (localAudioTrack != null) localAudioTrack.setEnabled(false);
            showNotice("अन्य कल/अडियोका कारण आवाज रोकिएको छ।");
        } else {
            if (localAudioTrack != null) localAudioTrack.setEnabled(!muted && !localHeld);
            if ("focus_regained".equals(reason)) {
                try { CallAudioController.reapply(getApplicationContext()); } catch (Throwable ignored) {}
                showNotice("कलको आवाज पुनः सुरु भयो।");
            }
        }
        updateControlsUi();
    }

    private void syncAudioStateFromJson(String json) {
        if (json == null || json.isEmpty()) return;
        try {
            JSONObject st = new JSONObject(json);
            String nextRoute = st.optString("activeRoute", activeAudioRoute);
            bluetoothAvail = st.optBoolean("bluetoothAvailable", bluetoothAvail);
            wiredAvail = st.optBoolean("wiredAvailable", wiredAvail);
            if (nextRoute != null && !nextRoute.isEmpty()) {
                activeAudioRoute = nextRoute;
            }
            speakerOn = "speaker".equals(activeAudioRoute) && !st.optBoolean("interrupted", false);
            if (btnSpeaker != null) updateControlsUi();
        } catch (Throwable t) {
            logCallWarn("syncAudioStateFromJson", t);
        }
    }

    private void toggleSpeaker() {
        if (btnSpeaker != null) btnSpeaker.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        try {
            JSONObject st = new JSONObject(CallAudioController.getStateJson(getApplicationContext()));
            boolean btAvail = st.optBoolean("bluetoothAvailable", false);
            boolean wAvail = st.optBoolean("wiredAvailable", false);
            String curRoute = st.optString("activeRoute", activeAudioRoute);
            String nextRoute;
            if (btAvail && wAvail) {
                if ("bluetooth".equals(curRoute)) nextRoute = "wired";
                else if ("wired".equals(curRoute)) nextRoute = "speaker";
                else if ("speaker".equals(curRoute)) nextRoute = "earpiece";
                else nextRoute = "bluetooth";
            } else if (btAvail) {
                if ("bluetooth".equals(curRoute)) nextRoute = "speaker";
                else if ("speaker".equals(curRoute)) nextRoute = "earpiece";
                else nextRoute = "bluetooth";
            } else if (wAvail) {
                if ("wired".equals(curRoute)) nextRoute = "speaker";
                else nextRoute = "wired";
            } else {
                nextRoute = "speaker".equals(curRoute) ? "earpiece" : "speaker";
            }
            activeAudioRoute = nextRoute;
            speakerOn = "speaker".equals(nextRoute);
            CallAudioController.setRoute(getApplicationContext(), nextRoute);
            String label = "bluetooth".equals(nextRoute)
                ? "Bluetooth"
                : ("wired".equals(nextRoute)
                    ? "Headset"
                    : ("speaker".equals(nextRoute) ? "Speaker" : "Earpiece"));
            showNotice("अडियो: " + label);
        } catch (Throwable ignored) {
            speakerOn = !speakerOn;
            activeAudioRoute = speakerOn ? "speaker" : "earpiece";
            CallAudioController.setRoute(getApplicationContext(), activeAudioRoute);
        }
        updateControlsUi();
    }

    private void enableCameraAfterPermission() {
        cameraOff = false;
        if (!"video".equals(mode)) {
            mode = "video";
            // Respect connected Bluetooth or wired headphones when upgrading audio -> video
            CallAudioController.setVideoMode(getApplicationContext(), true);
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
            if (callPhase == CallPhase.RECONNECTING) {
                transitionPhase(CallPhase.CONNECTED, "ice_recovered");
            }
            markConnected();
        } else if (state == PeerConnection.IceConnectionState.DISCONNECTED) {
            transitionPhase(CallPhase.RECONNECTING, "ice_disconnected");
            showNotice("नेटवर्क कमजोर भयो — पुनः जडान हुँदैछ…");
            scheduleIceRecovery(false);
        } else if (state == PeerConnection.IceConnectionState.FAILED) {
            transitionPhase(CallPhase.RECONNECTING, "ice_failed");
            scheduleIceRecovery(true);
        }
    }

    private void markConnected() {
        if (ending) return;
        if (callPhase == CallPhase.RECONNECTING) {
            transitionPhase(CallPhase.CONNECTED, "reconnected");
        }
        if (connected) return;
        connected = true;
        peerAnswered = true;
        connectedAtMs = System.currentTimeMillis();
        iceRestartAttempts = 0;
        transitionPhase(CallPhase.CONNECTED, "connected");
        stopOutgoingRingback();
        if (timeoutRunnable != null) mainHandler.removeCallbacks(timeoutRunnable);
        if (recoveryRunnable != null) mainHandler.removeCallbacks(recoveryRunnable);
        TelecomCallManager.setCallActive(callId);
        // Re-sync audio route & unmute voice stream once ICE media starts flowing (prevents first-call quiet/muted state).
        try {
            CallAudioController.reapply(getApplicationContext());
            if (localAudioTrack != null && !audioInterrupted && !localHeld) {
                localAudioTrack.setEnabled(!muted);
            }
            if (audioDeviceModule != null && audioDeviceModule instanceof JavaAudioDeviceModule) {
                ((JavaAudioDeviceModule) audioDeviceModule).setMicrophoneMute(muted || localHeld || audioInterrupted);
                ((JavaAudioDeviceModule) audioDeviceModule).setSpeakerMute(false);
            }
        } catch (Throwable ignored) {}
        try {
            CallForegroundService.updateCallState(getApplicationContext(), "", "video".equals(mode), true, localHeld);
        } catch (Throwable ignored) {}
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
                } catch (Throwable t) { logCallWarn("pc.getStats", t); }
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

    private void sfuProxyRequest(final String method, final String subPath, final JSONObject body, final SfuCallback callback) {
        if (!authToken.isEmpty() && !netExec.isShutdown()) {
            try {
                final String fullUrl = API_ORIGIN + "/api/realtime/sfu" + subPath;
                netExec.execute(() -> {
                    final HttpResult res = performNativeHttp(method, fullUrl, body);
                    mainHandler.post(() -> callback.onResult(res.status, res.data));
                });
                return;
            } catch (Throwable t) {
                logCallWarn("sfuProxyRequest.directSubmit", t);
            }
        }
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
        } catch (Throwable t) {
            logCallWarn("sfuProxyRequest.webviewFallback", t);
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
                        if (sfuActive && peerConnection != null && s == PeerConnection.IceConnectionState.DISCONNECTED) {
                            transitionPhase(CallPhase.RECONNECTING, "sfu_disconnected");
                            showNotice("SFU नेटवर्क कमजोर भयो — पुनः जडान हुँदैछ…");
                        } else if (s == PeerConnection.IceConnectionState.CONNECTED || s == PeerConnection.IceConnectionState.COMPLETED) {
                            markConnected();
                        } else if (s == PeerConnection.IceConnectionState.FAILED) {
                            transitionPhase(CallPhase.RECONNECTING, "sfu_failed");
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
                        mainHandler.post(() -> {
                            peerAnswered = true;
                            stopOutgoingRingback();
                            attachRemoteVideoTrack(vt);
                        });
                    } else if (receiver.track() instanceof org.webrtc.AudioTrack) {
                        try { receiver.track().setEnabled(true); } catch (Throwable ignored) {}
                        mainHandler.post(() -> {
                            peerAnswered = true;
                            stopOutgoingRingback();
                        });
                    }
                }
                @Override public void onTrack(RtpTransceiver transceiver) {
                    if (transceiver == null || transceiver.getReceiver() == null || transceiver.getReceiver().track() == null) return;
                    if (transceiver.getReceiver().track() instanceof VideoTrack) {
                        final VideoTrack vt = (VideoTrack) transceiver.getReceiver().track();
                        mainHandler.post(() -> {
                            peerAnswered = true;
                            stopOutgoingRingback();
                            attachRemoteVideoTrack(vt);
                        });
                    } else if (transceiver.getReceiver().track() instanceof org.webrtc.AudioTrack) {
                        try { transceiver.getReceiver().track().setEnabled(true); } catch (Throwable ignored) {}
                        mainHandler.post(() -> {
                            peerAnswered = true;
                            stopOutgoingRingback();
                        });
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
                                                    scheduleRetiringPcClose(oldPc);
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
                                                } catch (Throwable t) { logCallWarn("emitSfuTracks", t); }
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

    private void scheduleSfuSubscribeRetry(final String remoteSid, final JSONObject payload) {
        if (ending || !sfuActive || remoteSid == null || remoteSid.isEmpty()) return;
        int prev = sfuSubscribeRetries.getOrDefault(remoteSid, 0);
        if (prev >= 3) {
            logCallWarn("sfuSubscribe giving up after retries for " + remoteSid, null);
            return;
        }
        final int nextAttempt = prev + 1;
        sfuSubscribeRetries.put(remoteSid, nextAttempt);
        Runnable old = sfuSubscribeRetryRunnables.remove(remoteSid);
        if (old != null) mainHandler.removeCallbacks(old);
        long delayMs = nextAttempt == 1 ? 1500L : (nextAttempt == 2 ? 3000L : 5000L);
        Runnable retry = () -> {
            sfuSubscribeRetryRunnables.remove(remoteSid);
            if (!ending && sfuActive) {
                logCallInfo("retrying SFU subscribe attempt " + nextAttempt + " for " + remoteSid);
                subscribeToRemoteSfuTracks(payload);
            }
        };
        sfuSubscribeRetryRunnables.put(remoteSid, retry);
        mainHandler.postDelayed(retry, delayMs);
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
            final PeerConnection pc = peerConnection;
            if (ending || !sfuActive || pc == null || sfuSessionId.isEmpty()) {
                finishSfuTask();
                return;
            }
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
                    sfuSubscribeRetries.remove(remoteSid);
                    finishSfuTask();
                    return;
                }
                JSONObject body = new JSONObject();
                body.put("tracks", reqTracks);
                sfuProxyRequest("POST", "/sessions/" + sfuSessionId + "/tracks/new", body, (st, resp) -> {
                    if (ending || peerConnection != pc) {
                        finishSfuTask();
                        return;
                    }
                    if (st < 200 || st >= 300 || resp == null) {
                        logCallWarn("sfuSubscribe HTTP " + st, null);
                        scheduleSfuSubscribeRetry(remoteSid, payload);
                        finishSfuTask();
                        return;
                    }
                    boolean needsReneg = resp.optBoolean("requiresImmediateRenegotiation", false);
                    JSONObject offerSd = resp.optJSONObject("sessionDescription");
                    if (needsReneg && offerSd != null && !offerSd.optString("sdp", "").isEmpty()) {
                        SessionDescription remoteOffer = new SessionDescription(SessionDescription.Type.OFFER, offerSd.optString("sdp", ""));
                        pc.setRemoteDescription(new SimpleSdpObserver() {
                            @Override
                            public void onSetSuccess() {
                                if (ending || peerConnection != pc) {
                                    finishSfuTask();
                                    return;
                                }
                                pc.createAnswer(new SimpleSdpObserver() {
                                    @Override
                                    public void onCreateSuccess(final SessionDescription ans) {
                                        if (ending || peerConnection != pc) {
                                            finishSfuTask();
                                            return;
                                        }
                                        pc.setLocalDescription(new SimpleSdpObserver() {
                                            @Override
                                            public void onSetSuccess() {
                                                if (ending || peerConnection != pc) {
                                                    finishSfuTask();
                                                    return;
                                                }
                                                try {
                                                    JSONObject renegBody = new JSONObject();
                                                    JSONObject sd = new JSONObject();
                                                    sd.put("type", "answer");
                                                    sd.put("sdp", ans.description);
                                                    renegBody.put("sessionDescription", sd);
                                                    sfuProxyRequest("PUT", "/sessions/" + sfuSessionId + "/renegotiate", renegBody, (s2, r2) -> {
                                                        if (!ending && peerConnection == pc) {
                                                            if (s2 >= 200 && s2 < 300) {
                                                                sfuSubscribedKeys.addAll(addedKeys);
                                                                sfuSubscribeRetries.remove(remoteSid);
                                                            } else {
                                                                logCallWarn("sfuSubscribe renegotiate HTTP " + s2, null);
                                                                scheduleSfuSubscribeRetry(remoteSid, payload);
                                                            }
                                                        }
                                                        finishSfuTask();
                                                    });
                                                } catch (Throwable t) {
                                                    logCallWarn("sfuSubscribe renegotiate build", t);
                                                    scheduleSfuSubscribeRetry(remoteSid, payload);
                                                    finishSfuTask();
                                                }
                                            }
                                            @Override
                                            public void onSetFailure(String e) {
                                                logCallWarn("sfuSubscribe setLocalAnswer: " + e, null);
                                                scheduleSfuSubscribeRetry(remoteSid, payload);
                                                finishSfuTask();
                                            }
                                        }, ans);
                                    }
                                    @Override
                                    public void onCreateFailure(String e) {
                                        logCallWarn("sfuSubscribe createAnswer: " + e, null);
                                        scheduleSfuSubscribeRetry(remoteSid, payload);
                                        finishSfuTask();
                                    }
                                }, new MediaConstraints());
                            }
                            @Override
                            public void onSetFailure(String e) {
                                logCallWarn("sfuSubscribe setRemoteOffer: " + e, null);
                                scheduleSfuSubscribeRetry(remoteSid, payload);
                                finishSfuTask();
                            }
                        }, remoteOffer);
                    } else {
                        sfuSubscribedKeys.addAll(addedKeys);
                        sfuSubscribeRetries.remove(remoteSid);
                        finishSfuTask();
                    }
                });
            } catch (Throwable t) {
                logCallWarn("subscribeToRemoteSfuTracks", t);
                scheduleSfuSubscribeRetry(remoteSid, payload);
                finishSfuTask();
            }
        });
    }

    private void scheduleSfuIceRestart() {
        if (ending || !sfuActive || sfuSessionId.isEmpty() || peerConnection == null) return;
        long now = System.currentTimeMillis();
        if (now - lastSfuRestartAtMs < 5000L) return;
        lastSfuRestartAtMs = now;
        transitionPhase(CallPhase.RECONNECTING, "sfu_ice_restart");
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
                public void onCreateSuccess(final SessionDescription offer) {
                    if (ending || peerConnection != pc) {
                        finishSfuTask();
                        return;
                    }
                    pc.setLocalDescription(new SimpleSdpObserver() {
                        @Override
                        public void onSetSuccess() {
                            if (ending || peerConnection != pc) {
                                finishSfuTask();
                                return;
                            }
                            try {
                                JSONObject body = new JSONObject();
                                JSONObject sd = new JSONObject();
                                sd.put("type", "offer");
                                sd.put("sdp", offer.description);
                                body.put("sessionDescription", sd);
                                sfuProxyRequest("PUT", "/sessions/" + sfuSessionId + "/renegotiate", body, (st, resp) -> {
                                    JSONObject ans = resp != null ? resp.optJSONObject("sessionDescription") : null;
                                    if (!ending && peerConnection == pc && st >= 200 && st < 300 && ans != null && !ans.optString("sdp", "").isEmpty()) {
                                        SessionDescription remoteAns = new SessionDescription(SessionDescription.Type.ANSWER, ans.optString("sdp"));
                                        pc.setRemoteDescription(new SimpleSdpObserver() {
                                            @Override public void onSetSuccess() { finishSfuTask(); }
                                            @Override public void onSetFailure(String e) {
                                                logCallWarn("sfuIceRestart setRemoteAnswer: " + e, null);
                                                finishSfuTask();
                                            }
                                        }, remoteAns);
                                    } else {
                                        if (st < 200 || st >= 300) {
                                            logCallWarn("sfuIceRestart HTTP " + st, null);
                                        }
                                        finishSfuTask();
                                    }
                                });
                            } catch (Throwable t) {
                                logCallWarn("sfuIceRestart build", t);
                                finishSfuTask();
                            }
                        }
                        @Override public void onSetFailure(String e) {
                            logCallWarn("sfuIceRestart setLocalOffer: " + e, null);
                            finishSfuTask();
                        }
                    }, offer);
                }
                @Override public void onCreateFailure(String e) {
                    logCallWarn("sfuIceRestart createOffer: " + e, null);
                    finishSfuTask();
                }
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
        if (now - lastRecoveryAtMs < 4000L || iceRestartAttempts >= 10) return;
        if (recoveryRunnable != null) mainHandler.removeCallbacks(recoveryRunnable);
        long delayMs = immediate ? 250L : ("callee".equals(role) && iceRestartAttempts == 0 ? 3200L : 1800L);
        recoveryRunnable = () -> {
            if (ending || peerConnection == null || sfuActive) return;
            transitionPhase(CallPhase.RECONNECTING, "p2p_ice_restart");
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
        } catch (Throwable t) { logCallWarn("tuneVideoBitrate", t); }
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
        } catch (Throwable t) { logCallWarn("tuneAudioBitrate", t); }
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
        } catch (Throwable t) { logCallWarn("emitOfferSignal", t); }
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
                        if (ending || peerConnection != pc) return;
                        emitOfferSignal(iceRestart, next);
                    }
                    @Override
                    public void onSetFailure(String e) {
                        logCallWarn("createAndSendOffer tuned setLocal failed: " + e, null);
                        if (ending || peerConnection != pc) return;
                        pc.setLocalDescription(new SimpleSdpObserver() {
                            @Override
                            public void onSetSuccess() {
                                if (ending || peerConnection != pc) return;
                                emitOfferSignal(iceRestart, sdp);
                            }
                            @Override
                            public void onSetFailure(String e2) {
                                logCallWarn("createAndSendOffer fallback setLocal failed: " + e2, null);
                            }
                        }, sdp);
                    }
                }, next);
            }
            @Override
            public void onCreateFailure(String e) {
                logCallWarn("createAndSendOffer createOffer failed: " + e, null);
            }
        }, constraints);
    }

    private void applyRemoteOfferAndAnswer(String type, String sdp) {
        if (peerConnection == null || ending || sdp == null || sdp.isEmpty()) return;
        PeerConnection.SignalingState sigState = peerConnection.signalingState();
        if (sigState == PeerConnection.SignalingState.HAVE_LOCAL_OFFER) {
            boolean polite = (!myUid.isEmpty() && !peerUid.isEmpty()) ? (myUid.compareTo(peerUid) > 0) : "callee".equals(role);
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
        } catch (Throwable t) { logCallWarn("emitAnswerSignal", t); }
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
                                if (ending || peerConnection != pc) return;
                                emitAnswerSignal(next);
                            }
                            @Override
                            public void onSetFailure(String e) {
                                logCallWarn("applyRemoteOffer tuned setLocalAnswer failed: " + e, null);
                                if (ending || peerConnection != pc) return;
                                pc.setLocalDescription(new SimpleSdpObserver() {
                                    @Override
                                    public void onSetSuccess() {
                                        if (ending || peerConnection != pc) return;
                                        emitAnswerSignal(answer);
                                    }
                                    @Override
                                    public void onSetFailure(String e2) {
                                        logCallWarn("applyRemoteOffer fallback setLocalAnswer failed: " + e2, null);
                                    }
                                }, answer);
                            }
                        }, next);
                    }
                    @Override
                    public void onCreateFailure(String e) {
                        logCallWarn("applyRemoteOffer createAnswer failed: " + e, null);
                    }
                }, constraints);
            }
            @Override
            public void onSetFailure(String e) {
                logCallWarn("applyRemoteOffer setRemoteOffer failed: " + e, null);
            }
        }, remoteDesc);
    }

    private void handleIncomingSignal(String rawJson) {
        if (ending || rawJson == null || rawJson.isEmpty()) return;
        try {
            JSONObject msg = new JSONObject(rawJson);
            String sigCallId = msg.optString("callId", "");
            if (!sigCallId.isEmpty() && !sigCallId.equals(callId)) return;
            String sigId = msg.optString("signalId", "");
            if (!sigId.isEmpty()) {
                if (seenSignalIds.containsKey(sigId)) return;
                seenSignalIds.put(sigId, Boolean.TRUE);
            }
            String type = msg.optString("type", "");
            if ("ringing".equals(type)) {
                if (peerAnswered || connected) return;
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
            if ("music_sync".equals(type)) {
                handleIncomingMusicSync(msg.optJSONObject("payload"));
                return;
            }
            if ("sfu_tracks".equals(type)) {
                peerAnswered = true;
                stopOutgoingRingback();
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
                    String sdp = p.optString("sdp", "");
                    String offerType = p.optString("type", "offer");
                    if (!sdp.isEmpty()) {
                        waitingForColdOffer = false;
                        if (peerConnection != null && webrtcStarted) {
                            applyRemoteOfferAndAnswer(offerType, sdp);
                        } else {
                            initialOfferType = offerType;
                            initialOfferSdp = sdp;
                        }
                    }
                }
                return;
            }
            if ("answer".equals(type) && peerConnection != null) {
                peerAnswered = true;
                stopOutgoingRingback();
                final PeerConnection pc = peerConnection;
                if (pc.signalingState() != PeerConnection.SignalingState.HAVE_LOCAL_OFFER) {
                    return;
                }
                JSONObject p = msg.optJSONObject("payload");
                if (p != null) {
                    SessionDescription remote = new SessionDescription(SessionDescription.Type.ANSWER, p.optString("sdp", ""));
                    pc.setRemoteDescription(new SimpleSdpObserver() {
                        @Override
                        public void onSetSuccess() {
                            if (ending || peerConnection != pc) return;
                            hasRemoteDescription = true;
                            flushPendingRemoteIce();
                        }
                        @Override
                        public void onSetFailure(String e) {
                            logCallWarn("handleIncomingAnswer setRemote failed: " + e, null);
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
        } catch (Throwable t) { logCallWarn("handleIncomingSignal", t); }
    }

    private void addRemoteIceJson(JSONObject c) {
        String cand = c.optString("candidate", "");
        if (cand.isEmpty()) return;
        String sdpMid = c.optString("sdpMid", "");
        int sdpMLineIndex = c.optInt("sdpMLineIndex", 0);
        IceCandidate ice = new IceCandidate(sdpMid, sdpMLineIndex, cand);
        if (peerConnection != null && hasRemoteDescription) {
            try { peerConnection.addIceCandidate(ice); } catch (Throwable t) { logCallWarn("addIceCandidate", t); }
        } else {
            pendingIceQueue.add(ice);
        }
    }

    private void flushPendingRemoteIce() {
        if (peerConnection == null || !hasRemoteDescription) return;
        for (IceCandidate c : pendingIceQueue) {
            try { peerConnection.addIceCandidate(c); } catch (Throwable t) { logCallWarn("flushRemoteIce", t); }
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
        } catch (Throwable t) { logCallWarn("flushOutgoingIceBatch", t); }
    }

    private void emitSignal(final String type, final Object payload, final String reason) {
        if (!authToken.isEmpty() && !chatId.isEmpty() && !peerUid.isEmpty() && !netExec.isShutdown()) {
            try {
                final JSONObject body = new JSONObject();
                body.put("toUid", peerUid);
                body.put("type", type);
                body.put("callId", callId);
                body.put("mode", mode);
                if (payload != null) body.put("payload", payload);
                if (reason != null && !reason.isEmpty()) body.put("reason", reason);
                final String url = API_ORIGIN + "/api/call-hub/" + Uri.encode(chatId) + "/signal";
                netExec.execute(() -> {
                    final HttpResult res = performNativeHttp("POST", url, body);
                    if (res.status == 0) {
                        mainHandler.post(() -> emitSignalViaWebView(type, payload, reason));
                        return;
                    }
                    if ("offer".equals(type)) {
                        mainHandler.post(() -> {
                            if (ending) return;
                            if (res.status >= 200 && res.status < 300) {
                                String glareResolved = res.data.optString("glareResolved", "");
                                if ("accept_peer".equals(glareResolved)) {
                                    JSONObject peerOffer = res.data.optJSONObject("peerOffer");
                                    if (peerOffer != null) {
                                        stopOutgoingRingback();
                                        try {
                                            JSONObject ev = new JSONObject();
                                            ev.put("callId", callId);
                                            ev.put("peerUid", peerUid);
                                            ev.put("state", "glare_switch");
                                            ev.put("mode", mode);
                                            ev.put("peerOffer", peerOffer);
                                            MainActivity.emitFromNativeCall("khelghar:native-call-state", ev.toString());
                                        } catch (Throwable t) { logCallWarn("emitGlareSwitch", t); }
                                        finishCallInternal(false, "glare_merged");
                                        return;
                                    }
                                }
                                boolean recipientOnline = res.data.optBoolean("recipientOnline", true);
                                String ringMode = res.data.optString("ringMode", "");
                                if (!recipientOnline) {
                                    showNotice("साथी अहिले अफलाइन हुनुहुन्छ।");
                                    finishCallInternal(false, "offline");
                                } else if ("live".equals(ringMode) && !peerAnswered && !connected) {
                                    peerRinging = true;
                                    transitionPhase(CallPhase.RINGING, "peer_live");
                                    if (!connected && topStatusText != null) {
                                        topStatusText.setText("घण्टी बज्दैछ…");
                                        avatarStatusText.setText("घण्टी बज्दैछ…");
                                    }
                                }
                            } else {
                                logCallWarn("emitSignal.offer HTTP " + res.status, null);
                                showNotice("कल सिग्नल पठाउन सकिएन।");
                                finishCallInternal(false, "signal_error");
                            }
                        });
                    } else if (res.status >= 400) {
                        logCallWarn("emitSignal(" + type + ") HTTP " + res.status, null);
                    }
                });
                return;
            } catch (Throwable t) {
                logCallWarn("emitSignal.direct(" + type + ")", t);
            }
        }
        emitSignalViaWebView(type, payload, reason);
    }

    private void emitSignalViaWebView(String type, Object payload, String reason) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", type);
            ev.put("callId", callId);
            ev.put("toUid", peerUid);
            ev.put("mode", mode);
            if (payload != null) ev.put("payload", payload);
            if (reason != null && !reason.isEmpty()) ev.put("reason", reason);
            MainActivity.emitFromNativeCall("khelghar:native-call-signal", ev.toString());
        } catch (Throwable t) {
            logCallWarn("emitSignalViaWebView(" + type + ")", t);
        }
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
        } catch (Throwable t) { logCallWarn("emitState", t); }
    }

    private void showCallWaitingUi(String wCallId, String wChatId, String wPeerUid, String wCallerName, String wMode) {
        if (ending || wCallId == null || wCallId.isEmpty() || wCallId.equals(callId)) return;
        // Never show call waiting banner when the incoming call is from the exact same peer we are already calling/talking to (glare)
        if (wPeerUid != null && !wPeerUid.isEmpty() && wPeerUid.equals(peerUid)) return;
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
        if (ringbackRunning || ending || connected || peerAnswered || localHeld) return;
        ringbackRunning = true;
        try {
            // Use gentle clear ringback volume on voice stream without muting/corrupting call audio path
            ringbackTone = new ToneGenerator(AudioManager.STREAM_VOICE_CALL, 60);
        } catch (Throwable ignored) {
            ringbackTone = null;
        }
        ringbackRunnable = new Runnable() {
            @Override
            public void run() {
                if (!ringbackRunning || ending || connected || peerAnswered || localHeld) {
                    stopOutgoingRingback();
                    return;
                }
                if (peerRinging && ringbackTone != null) {
                    try {
                        ringbackTone.startTone(ToneGenerator.TONE_SUP_RINGTONE, 1000);
                    } catch (Throwable ignored) {}
                    mainHandler.postDelayed(this, 3400L);
                } else {
                    mainHandler.postDelayed(this, 500L);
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
        } catch (Throwable t) { logCallWarn("registerNetworkCallback", t); }
    }

    private void unregisterNetworkChangeCallback() {
        try {
            if (connectivityManager != null && networkCallback != null) {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            }
        } catch (Throwable t) { logCallWarn("unregisterNetworkCallback", t); }
        networkCallback = null;
        connectivityManager = null;
    }

    private void minimizeNativeCall() {
        if ("video".equals(mode) || peerScreenSharing) {
            enterNativePiP();
            return;
        }
        emitState("minimized", "");
        moveTaskToBack(true);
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
        if (musicBar != null) musicBar.setVisibility(!inPiP && musicBarVisible ? View.VISIBLE : View.GONE);
        noticeBanner.setVisibility(View.GONE);
        if (!inPiP && !ending && webrtcStarted) {
            refreshVideoSurfacesAndTracks();
        }
    }

    private void finishCallInternal(boolean notifyPeer, String reason) {
        if (!transitionPhase(CallPhase.ENDING, reason)) return;
        if (notifyPeer) emitSignal("end", null, reason);
        emitState("ended", reason);
        releaseAllResources();
        transitionPhase(CallPhase.ENDED, reason);
        finish();
    }

    private void releaseAllResources() {
        if (activeInstance == this) activeInstance = null;
        if (callId.equals(activeCallIdStatic)) activeCallIdStatic = "";
        activityInForeground = false;
        pendingSignals.clear();
        if (pollFuture != null) {
            try { pollFuture.cancel(true); } catch (Throwable ignored) {}
            pollFuture = null;
        }
        try { pollExec.shutdownNow(); } catch (Throwable ignored) {}
        if (turnWaitFallbackRunnable != null) {
            mainHandler.removeCallbacks(turnWaitFallbackRunnable);
            turnWaitFallbackRunnable = null;
        }
        if (cameraResumeRunnable != null) {
            mainHandler.removeCallbacks(cameraResumeRunnable);
            cameraResumeRunnable = null;
        }
        stopOutgoingRingback();
        unregisterNetworkChangeCallback();
        if (timerRunnable != null) mainHandler.removeCallbacks(timerRunnable);
        if (timeoutRunnable != null) mainHandler.removeCallbacks(timeoutRunnable);
        if (recoveryRunnable != null) mainHandler.removeCallbacks(recoveryRunnable);
        if (statsRunnable != null) mainHandler.removeCallbacks(statsRunnable);
        if (outgoingIceFlushRunnable != null) mainHandler.removeCallbacks(outgoingIceFlushRunnable);
        if (hideNoticeRunnable != null) mainHandler.removeCallbacks(hideNoticeRunnable);
        if (controlsHideRunnable != null) mainHandler.removeCallbacks(controlsHideRunnable);
        cancelMusicBarAutoHide();
        destroyMusicWebView();
        try { CallAudioController.setInAppMusicPlaying(false); } catch (Throwable ignored) {}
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
            } catch (Throwable t) {
                logCallWarn("sfuCloseOnRelease", t);
            }
        }
        for (Runnable r : sfuSubscribeRetryRunnables.values()) {
            if (r != null) mainHandler.removeCallbacks(r);
        }
        sfuSubscribeRetryRunnables.clear();
        sfuSubscribeRetries.clear();
        sfuPublishedMids.clear();
        sfuSubscribedKeys.clear();
        sfuQueue.clear();
        pendingSfuCallbacks.clear();
        disposeRetiringPcNow();

        try { stopScreenCapturerOnly(); } catch (Throwable t) { logCallWarn("stopScreenCapturerOnly", t); }
        try { stopCameraCaptureInternal(); } catch (Throwable t) { logCallWarn("stopCameraCaptureInternal", t); }
        try { ScreenCaptureService.stopProjectionForegroundOnly(getApplicationContext()); } catch (Throwable t) { logCallWarn("stopProjectionFg", t); }
        try { if (remoteVideoTrack != null) remoteVideoTrack.removeSink(remoteRenderer); } catch (Throwable t) { logCallWarn("removeRemoteSink", t); }
        try { if (localVideoTrack != null) localVideoTrack.removeSink(localRenderer); } catch (Throwable t) { logCallWarn("removeLocalSink", t); }
        try { if (peerConnection != null) peerConnection.close(); } catch (Throwable t) { logCallWarn("pc.close", t); }
        try { if (peerConnection != null) peerConnection.dispose(); } catch (Throwable t) { logCallWarn("pc.dispose", t); }
        peerConnection = null;
        try { if (localVideoTrack != null) localVideoTrack.dispose(); } catch (Throwable t) { logCallWarn("localVideoTrack.dispose", t); }
        try { if (localVideoSource != null) localVideoSource.dispose(); } catch (Throwable t) { logCallWarn("localVideoSource.dispose", t); }
        try { if (localAudioTrack != null) localAudioTrack.dispose(); } catch (Throwable t) { logCallWarn("localAudioTrack.dispose", t); }
        try { if (localAudioSource != null) localAudioSource.dispose(); } catch (Throwable t) { logCallWarn("localAudioSource.dispose", t); }
        try { if (remoteRenderer != null) remoteRenderer.release(); } catch (Throwable t) { logCallWarn("remoteRenderer.release", t); }
        try { if (localRenderer != null) localRenderer.release(); } catch (Throwable t) { logCallWarn("localRenderer.release", t); }
        try { if (audioDeviceModule != null) audioDeviceModule.release(); } catch (Throwable t) { logCallWarn("audioDeviceModule.release", t); }
        try { if (factory != null) factory.dispose(); } catch (Throwable t) { logCallWarn("factory.dispose", t); }
        try { if (eglBase != null) eglBase.release(); } catch (Throwable t) { logCallWarn("eglBase.release", t); }
        localVideoTrack = null; localVideoSource = null;
        localAudioTrack = null; localAudioSource = null;
        remoteVideoTrack = null; audioDeviceModule = null;
        factory = null; eglBase = null;

        try { netExec.shutdown(); } catch (Throwable t) { logCallWarn("netExec.shutdown", t); }
        try { TelecomCallManager.endCall(callId); } catch (Throwable t) { logCallWarn("telecom.endCall", t); }
        try { CallAudioController.deactivate(getApplicationContext()); } catch (Throwable t) { logCallWarn("audio.deactivate", t); }
        try { CallForegroundService.stop(getApplicationContext()); } catch (Throwable t) { logCallWarn("fg.stop", t); }
        clearActiveCallState();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityInForeground = true;
        if (!ending) {
            try { CallForegroundService.ensureForegroundPromoted(getApplicationContext()); } catch (Throwable ignored) {}
            if (!fgsWarningShown) {
                mainHandler.postDelayed(() -> {
                    if (!ending && !isFinishing() && isActivityInForeground() && !fgsWarningShown && !CallForegroundService.isForegroundPromoted()) {
                        fgsWarningShown = true;
                        showNotice("पृष्ठभूमि कल सुरक्षा सक्रिय हुन सकेन — अर्को एपमा जाँदा कल काटिन सक्छ।");
                    }
                }, 1500L);
            }
            if (webrtcStarted) {
                refreshVideoSurfacesAndTracks();
            }
            if ((pausedCameraForBackground || cameraCapturer == null) && "video".equals(mode) && !cameraOff && !screenSharing && webrtcStarted && eglBase != null && localVideoSource != null) {
                cameraResumeRetries = 0;
                // Wait briefly for Android 12-15/OEM window focus & camera daemon transition before restarting capture
                scheduleCameraResume(250L);
            }
            if (!audioInterrupted) {
                CallAudioController.reapply(getApplicationContext());
            }
            if (webrtcStarted && peerConnection != null) {
                try {
                    PeerConnection.IceConnectionState iceSt = peerConnection.iceConnectionState();
                    if (iceSt == PeerConnection.IceConnectionState.DISCONNECTED || iceSt == PeerConnection.IceConnectionState.FAILED) {
                        scheduleIceRecovery(true);
                    }
                } catch (Throwable ignored) {}
            }
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
    }

    @Override
    protected void onStop() {
        activityInForeground = false;
        if (cameraResumeRunnable != null) {
            mainHandler.removeCallbacks(cameraResumeRunnable);
            cameraResumeRunnable = null;
        }
        if (!ending && !inPiP && !launchingScreenShare && !isChangingConfigurations()) {
            // Release camera while backgrounded so Android 14+/OEMs never kill the active call process!
            if (("video".equals(mode) && !cameraOff && !screenSharing) || (cameraCapturer != null && !screenSharing)) {
                pausedCameraForBackground = true;
                stopCameraCaptureInternal();
            }
        }
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        // Never kill an active call on configuration recreation (rotation/fold/theme change)
        if (isChangingConfigurations()) {
            super.onDestroy();
            return;
        }
        if (transitionPhase(CallPhase.ENDING, "destroyed")) {
            emitState("ended", "destroyed");
            releaseAllResources();
            transitionPhase(CallPhase.ENDED, "destroyed");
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
            } else if ("bluetooth".equals(icon)) {
                path.moveTo(cx - u * 0.42f, cy - u * 0.36f);
                path.lineTo(cx + u * 0.46f, cy + u * 0.42f);
                path.lineTo(cx, cy + u * 0.88f);
                path.lineTo(cx, cy - u * 0.88f);
                path.lineTo(cx + u * 0.46f, cy - u * 0.42f);
                path.lineTo(cx - u * 0.42f, cy + u * 0.36f);
                c.drawPath(path, paint);
            } else if ("headset".equals(icon)) {
                rect.set(cx - u * 0.76f, cy - u * 0.78f, cx + u * 0.76f, cy + u * 0.66f);
                c.drawArc(rect, 180f, 180f, false, paint);
                rect.set(cx - u * 0.86f, cy + u * 0.02f, cx - u * 0.44f, cy + u * 0.68f);
                c.drawRoundRect(rect, u * 0.18f, u * 0.18f, paint);
                rect.set(cx + u * 0.44f, cy + u * 0.02f, cx + u * 0.86f, cy + u * 0.68f);
                c.drawRoundRect(rect, u * 0.18f, u * 0.18f, paint);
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
            } else if ("music".equals(icon)) {
                paint.setStyle(Paint.Style.STROKE);
                c.drawLine(cx - u * 0.25f, cy + u * 0.56f, cx - u * 0.25f, cy - u * 0.62f, paint);
                c.drawLine(cx + u * 0.56f, cy + u * 0.38f, cx + u * 0.56f, cy - u * 0.80f, paint);
                c.drawLine(cx - u * 0.25f, cy - u * 0.62f, cx + u * 0.56f, cy - u * 0.80f, paint);
                paint.setStyle(Paint.Style.FILL);
                c.drawCircle(cx - u * 0.45f, cy + u * 0.56f, u * 0.24f, paint);
                c.drawCircle(cx + u * 0.36f, cy + u * 0.38f, u * 0.24f, paint);
            } else if ("prev_track".equals(icon)) {
                paint.setStyle(Paint.Style.FILL);
                rect.set(cx - u * 0.68f, cy - u * 0.64f, cx - u * 0.44f, cy + u * 0.64f);
                c.drawRoundRect(rect, u * 0.08f, u * 0.08f, paint);
                path.moveTo(cx + u * 0.58f, cy - u * 0.62f);
                path.lineTo(cx - u * 0.36f, cy);
                path.lineTo(cx + u * 0.58f, cy + u * 0.62f);
                path.close();
                c.drawPath(path, paint);
            } else if ("next_track".equals(icon)) {
                paint.setStyle(Paint.Style.FILL);
                path.moveTo(cx - u * 0.58f, cy - u * 0.62f);
                path.lineTo(cx + u * 0.36f, cy);
                path.lineTo(cx - u * 0.58f, cy + u * 0.62f);
                path.close();
                c.drawPath(path, paint);
                rect.set(cx + u * 0.44f, cy - u * 0.64f, cx + u * 0.68f, cy + u * 0.64f);
                c.drawRoundRect(rect, u * 0.08f, u * 0.08f, paint);
            } else if ("minimize".equals(icon)) {
                c.drawLine(cx - u * 0.55f, cy - u * 0.12f, cx, cy + u * 0.44f, paint);
                c.drawLine(cx + u * 0.55f, cy - u * 0.12f, cx, cy + u * 0.44f, paint);
            } else if ("hangup".equals(icon)) {
                rect.set(cx - u * 0.96f, cy - u * 0.24f, cx + u * 0.96f, cy + u * 0.88f);
                c.drawArc(rect, 205f, 130f, false, paint);
            }
        }
    }

    private void updateMusicUi() {
        if (btnMusic != null) {
            updateIconBtn(btnMusic, "music", musicPlaying ? "#10B981" : (musicBarVisible ? "#4D10B981" : "#33FFFFFF"), musicPlaying ? "#052E16" : "#FFFFFF");
        }
        if (btnMusicPlay != null) {
            updateIconBtn(btnMusicPlay, musicPlaying ? "hold" : "resume", musicPlaying ? "#F59E0B" : "#10B981", "#052E16");
        }
        if (musicStatusText != null) {
            if (!musicInitialized || !musicReady) {
                musicStatusText.setText(musicInitialized ? "साझा संगीत · लोड हुँदैछ…" : "साझा संगीत · तयार");
            } else if (musicPlaying) {
                musicStatusText.setText("साझा संगीत · बज्दैछ");
            } else {
                musicStatusText.setText("साझा संगीत · रोकिएको");
            }
        }
    }

    private void toggleMusicBar() {
        if (btnMusic != null) btnMusic.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        if (musicBarVisible) {
            hideMusicBar();
            return;
        }
        ensureMusicWebView();
        musicBarVisible = true;
        if (musicBar != null && !inPiP) musicBar.setVisibility(View.VISIBLE);
        updateMusicUi();
        scheduleMusicBarAutoHide();
    }

    private void hideMusicBar() {
        cancelMusicBarAutoHide();
        musicBarVisible = false;
        if (musicBar != null) musicBar.setVisibility(View.GONE);
        updateMusicUi();
    }

    private void cancelMusicBarAutoHide() {
        if (musicBarHideRunnable != null) {
            mainHandler.removeCallbacks(musicBarHideRunnable);
            musicBarHideRunnable = null;
        }
    }

    private void scheduleMusicBarAutoHide() {
        cancelMusicBarAutoHide();
        musicBarHideRunnable = () -> {
            musicBarHideRunnable = null;
            if (musicBarVisible) {
                musicBarVisible = false;
                if (musicBar != null) musicBar.setVisibility(View.GONE);
                updateMusicUi();
            }
        };
        mainHandler.postDelayed(musicBarHideRunnable, MUSIC_BAR_AUTO_HIDE_MS);
    }

    private int pickRandomMusicIndex(int exclude) {
        int count = musicTrackCount;
        if (count <= 1) return 0;
        int next = (int) (Math.random() * count);
        if (next == exclude) next = (next + 1) % count;
        return next;
    }

    private void ensureMusicWebView() {
        if (musicInitialized || ending || rootLayout == null) return;
        musicInitialized = true;
        try {
            musicWebView = new WebView(this);
            WebSettings s = musicWebView.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setAllowFileAccess(false);
            s.setAllowContentAccess(false);
            musicWebView.setWebViewClient(new WebViewClient());
            musicWebView.addJavascriptInterface(new MusicJsBridge(), "GCallMusic");
            musicWebView.setAlpha(0f);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(1, 1, Gravity.TOP | Gravity.LEFT);
            rootLayout.addView(musicWebView, 0, lp);

            String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head>"
                + "<body style='margin:0;padding:0;background:transparent;'>"
                + "<iframe id='sc' width='1' height='1' scrolling='no' frameborder='no' allow='autoplay' src='" + MUSIC_PLAYER_URL + "'></iframe>"
                + "<script src='https://w.soundcloud.com/player/api.js'></script>"
                + "<script>"
                + "(function(){"
                + "var w=null,ready=false,pending=null,vol=" + musicVolume + ",count=0;"
                + "function bind(){"
                + "if(w||!window.SC||!window.SC.Widget){setTimeout(bind,200);return;}"
                + "var el=document.getElementById('sc');if(!el){setTimeout(bind,200);return;}"
                + "w=window.SC.Widget(el);"
                + "var E=window.SC.Widget.Events;"
                + "w.bind(E.READY,function(){"
                + "ready=true;try{w.setVolume(vol);}catch(e){}"
                + "try{w.getSounds(function(arr){count=Array.isArray(arr)?arr.length:0;if(window.GCallMusic)window.GCallMusic.onReady(count);});}catch(e){if(window.GCallMusic)window.GCallMusic.onReady(0);}"
                + "if(pending){var p=pending;pending=null;window.__gmApply(p.idx,p.pos,p.play);}"
                + "});"
                + "w.bind(E.PLAY,function(){try{w.getCurrentSoundIndex(function(i){w.getPosition(function(pos){if(window.GCallMusic)window.GCallMusic.onPlay(Number(i)||0,Number(pos)||0);});});}catch(e){if(window.GCallMusic)window.GCallMusic.onPlay(0,0);}});"
                + "w.bind(E.PAUSE,function(){try{w.getCurrentSoundIndex(function(i){w.getPosition(function(pos){if(window.GCallMusic)window.GCallMusic.onPause(Number(i)||0,Number(pos)||0);});});}catch(e){if(window.GCallMusic)window.GCallMusic.onPause(0,0);}});"
                + "w.bind(E.FINISH,function(){if(window.GCallMusic)window.GCallMusic.onFinish();});"
                + "}"
                + "window.__gmSetVol=function(v){vol=Math.max(0,Math.min(100,Number(v)||0));if(ready&&w){try{w.setVolume(vol);}catch(e){}}};"
                + "window.__gmPause=function(){if(ready&&w){try{w.pause();}catch(e){}}else{pending=null;}};"
                + "window.__gmPauseReport=function(){if(ready&&w){try{w.getCurrentSoundIndex(function(i){w.getPosition(function(pos){try{w.pause();}catch(e){}if(window.GCallMusic)window.GCallMusic.onLocalPause(Number(i)||0,Number(pos)||0);});});}catch(e){try{w.pause();}catch(ex){}if(window.GCallMusic)window.GCallMusic.onLocalPause(-1,0);}}else{pending=null;if(window.GCallMusic)window.GCallMusic.onLocalPause(-1,0);}};"
                + "window.__gmPlay=function(){if(ready&&w){try{w.setVolume(vol);w.play();}catch(e){}}};"
                + "window.__gmApply=function(idx,pos,doPlay){"
                + "if(!ready||!w){pending={idx:idx,pos:pos,play:doPlay};return;}"
                + "try{w.setVolume(vol);}catch(e){}"
                + "var applyPos=function(){if(pos>0){try{w.seekTo(pos);}catch(e){}}if(doPlay){try{w.play();}catch(e){}}else{try{w.pause();}catch(e){}}};"
                + "if(idx>=0){try{w.skip(idx);setTimeout(applyPos,350);}catch(e){applyPos();}}else{applyPos();}"
                + "};"
                + "bind();"
                + "})();"
                + "</script></body></html>";
            musicWebView.loadDataWithBaseURL("https://w.soundcloud.com/", html, "text/html", "UTF-8", null);
        } catch (Throwable t) {
            logCallWarn("ensureMusicWebView", t);
            musicInitialized = false;
        }
        updateMusicUi();
    }

    private void evalMusicJs(String js) {
        if (musicWebView == null || ending) return;
        mainHandler.post(() -> {
            try {
                if (musicWebView != null && !ending) {
                    musicWebView.evaluateJavascript(js, null);
                }
            } catch (Throwable t) {
                logCallWarn("evalMusicJs", t);
            }
        });
    }

    private void sendMusicSyncSignal(String action, int trackIndex, long positionMs, boolean playing) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("action", action);
            payload.put("trackIndex", trackIndex);
            payload.put("positionMs", Math.max(0L, positionMs));
            payload.put("playing", playing);
            payload.put("sentAt", System.currentTimeMillis());
            emitSignal("music_sync", payload, "");
        } catch (Throwable t) {
            logCallWarn("sendMusicSyncSignal", t);
        }
    }

    private void toggleMusicPlayback() {
        ensureMusicWebView();
        if (musicPlaying) {
            musicPlaying = false;
            try { CallAudioController.setInAppMusicPlaying(false); } catch (Throwable ignored) {}
            evalMusicJs("if (window.__gmPauseReport) window.__gmPauseReport(); else if (window.__gmPause) window.__gmPause();");
            updateMusicUi();
            return;
        }
        musicPlaying = true;
        try { CallAudioController.setInAppMusicPlaying(true); } catch (Throwable ignored) {}
        if (!musicReady) {
            try {
                pendingMusicRemote = new JSONObject()
                    .put("action", "track")
                    .put("trackIndex", musicTrackIndex)
                    .put("positionMs", musicLastPositionMs)
                    .put("playing", true)
                    .put("localOrigin", true);
            } catch (Throwable ignored) {}
        } else {
            if (musicTrackIndex < 0) {
                musicTrackIndex = pickRandomMusicIndex(-1);
                musicLastPositionMs = 0L;
            }
            evalMusicJs("if (window.__gmApply) window.__gmApply(" + musicTrackIndex + "," + musicLastPositionMs + ",true);");
            sendMusicSyncSignal("track", musicTrackIndex, musicLastPositionMs, true);
        }
        updateMusicUi();
    }

    private void playRandomMusicTrack(boolean forcePlayIfStopped) {
        ensureMusicWebView();
        int nextIdx = pickRandomMusicIndex(musicTrackIndex);
        musicTrackIndex = nextIdx;
        musicLastPositionMs = 0L;
        boolean shouldPlay = forcePlayIfStopped || musicPlaying;
        musicPlaying = shouldPlay;
        try { CallAudioController.setInAppMusicPlaying(shouldPlay); } catch (Throwable ignored) {}
        if (!musicReady) {
            try {
                pendingMusicRemote = new JSONObject()
                    .put("action", "track")
                    .put("trackIndex", nextIdx)
                    .put("positionMs", 0L)
                    .put("playing", shouldPlay);
            } catch (Throwable ignored) {}
        } else {
            evalMusicJs("if (window.__gmApply) window.__gmApply(" + nextIdx + ",0," + (shouldPlay ? "true" : "false") + ");");
        }
        sendMusicSyncSignal("track", nextIdx, 0L, shouldPlay);
        updateMusicUi();
    }

    private void handleIncomingMusicSync(JSONObject payload) {
        if (payload == null || ending) return;
        final String action = payload.optString("action", "");
        if (!"play".equals(action) && !"pause".equals(action) && !"track".equals(action) && !"seek".equals(action)) return;
        final int idx = payload.optInt("trackIndex", musicTrackIndex);
        long pos = Math.max(0L, payload.optLong("positionMs", 0L));
        long sentAt = payload.optLong("sentAt", 0L);
        final boolean shouldPlay = "play".equals(action) || ("track".equals(action) && payload.optBoolean("playing", false));
        if (shouldPlay && sentAt > 0L) {
            long drift = System.currentTimeMillis() - sentAt;
            if (drift > 0L && drift < 2500L) pos += drift;
        }
        final long finalPos = pos;
        musicRemoteGuardUntilMs = SystemClock.elapsedRealtime() + 2500L;
        ensureMusicWebView();

        if ("pause".equals(action)) {
            musicPlaying = false;
            musicLastPositionMs = finalPos;
            if (idx >= 0) musicTrackIndex = idx;
            try { CallAudioController.setInAppMusicPlaying(false); } catch (Throwable ignored) {}
            evalMusicJs("if (window.__gmPause) window.__gmPause();");
            updateMusicUi();
            return;
        }
        if ("seek".equals(action)) {
            musicLastPositionMs = finalPos;
            if (musicReady) {
                evalMusicJs("if (window.__gmApply) window.__gmApply(-1," + finalPos + "," + (musicPlaying ? "true" : "false") + ");");
            }
            return;
        }
        // play or track
        musicTrackIndex = idx;
        musicLastPositionMs = finalPos;
        musicPlaying = shouldPlay;
        try { CallAudioController.setInAppMusicPlaying(shouldPlay); } catch (Throwable ignored) {}
        if (!musicReady) {
            pendingMusicRemote = payload;
        } else {
            evalMusicJs("if (window.__gmApply) window.__gmApply(" + idx + "," + finalPos + "," + (shouldPlay ? "true" : "false") + ");");
        }
        updateMusicUi();
    }

    private void destroyMusicWebView() {
        try {
            if (musicWebView != null) {
                musicWebView.stopLoading();
                if (musicWebView.getParent() instanceof ViewGroup) {
                    ((ViewGroup) musicWebView.getParent()).removeView(musicWebView);
                }
                musicWebView.destroy();
                musicWebView = null;
            }
        } catch (Throwable t) {
            logCallWarn("destroyMusicWebView", t);
        }
        musicInitialized = false;
        musicReady = false;
        musicPlaying = false;
        pendingMusicRemote = null;
    }

    private final class MusicJsBridge {
        @JavascriptInterface
        public void onReady(final int count) {
            mainHandler.post(() -> {
                if (ending) return;
                musicReady = true;
                if (count > 0) musicTrackCount = count;
                if (pendingMusicRemote != null) {
                    JSONObject p = pendingMusicRemote;
                    pendingMusicRemote = null;
                    int idx = p.optInt("trackIndex", -1);
                    boolean localOrigin = p.optBoolean("localOrigin", false);
                    long pos = Math.max(0L, p.optLong("positionMs", 0L));
                    boolean doPlay = "play".equals(p.optString("action", "")) || p.optBoolean("playing", false);
                    if (idx < 0 && doPlay) {
                        idx = pickRandomMusicIndex(-1);
                        musicTrackIndex = idx;
                        pos = 0L;
                        musicLastPositionMs = 0L;
                    }
                    if (doPlay) {
                        try { CallAudioController.setInAppMusicPlaying(true); } catch (Throwable ignored) {}
                    }
                    evalMusicJs("if (window.__gmApply) window.__gmApply(" + idx + "," + pos + "," + (doPlay ? "true" : "false") + ");");
                    if (localOrigin) {
                        sendMusicSyncSignal("track", idx, pos, doPlay);
                    }
                }
                updateMusicUi();
            });
        }

        @JavascriptInterface
        public void onLocalPause(final int idx, final long posMs) {
            mainHandler.post(() -> {
                if (ending) return;
                musicPlaying = false;
                if (idx >= 0) musicTrackIndex = idx;
                musicLastPositionMs = Math.max(0L, posMs);
                try { CallAudioController.setInAppMusicPlaying(false); } catch (Throwable ignored) {}
                sendMusicSyncSignal("pause", musicTrackIndex, musicLastPositionMs, false);
                updateMusicUi();
            });
        }

        @JavascriptInterface
        public void onPlay(final int idx, final long posMs) {
            mainHandler.post(() -> {
                if (ending) return;
                musicPlaying = true;
                if (idx >= 0) musicTrackIndex = idx;
                musicLastPositionMs = Math.max(0L, posMs);
                try { CallAudioController.setInAppMusicPlaying(true); } catch (Throwable ignored) {}
                updateMusicUi();
            });
        }

        @JavascriptInterface
        public void onPause(final int idx, final long posMs) {
            mainHandler.post(() -> {
                if (ending) return;
                if (SystemClock.elapsedRealtime() < musicRemoteGuardUntilMs) return;
                musicPlaying = false;
                if (idx >= 0) musicTrackIndex = idx;
                musicLastPositionMs = Math.max(0L, posMs);
                try { CallAudioController.setInAppMusicPlaying(false); } catch (Throwable ignored) {}
                updateMusicUi();
            });
        }

        @JavascriptInterface
        public void onFinish() {
            mainHandler.post(() -> {
                if (ending) return;
                if (SystemClock.elapsedRealtime() < musicRemoteGuardUntilMs) return;
                if (musicTrackCount > 1) {
                    musicRemoteGuardUntilMs = SystemClock.elapsedRealtime() + 2000L;
                    int nextIdx = pickRandomMusicIndex(musicTrackIndex);
                    musicTrackIndex = nextIdx;
                    musicLastPositionMs = 0L;
                    musicPlaying = true;
                    try { CallAudioController.setInAppMusicPlaying(true); } catch (Throwable ignored) {}
                    evalMusicJs("if (window.__gmApply) window.__gmApply(" + nextIdx + ",0,true);");
                    sendMusicSyncSignal("track", nextIdx, 0L, true);
                    updateMusicUi();
                } else {
                    musicPlaying = false;
                    try { CallAudioController.setInAppMusicPlaying(false); } catch (Throwable ignored) {}
                    updateMusicUi();
                }
            });
        }
    }
}
`;
}
