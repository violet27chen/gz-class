package com.guangzhi.schedule;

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
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.DisplayCutout;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 顶部挖孔黑色灵动岛悬浮胶囊服务（全安卓品牌通用：iQOO / OPPO / 小米 / 华为 / 三星）
 * - 紧凑态：纯黑圆润胶囊环绕顶部前置摄像头挖孔，左侧显示教室/状态点，右侧实时跳动倒计时；
 * - 展开态：点击胶囊平滑展开黑金/深空青大卡片，显示课程全称、地点、时间段，支持一键「打开课表 / 收起 / 关闭」；
 * - 生命周期：课前 30 分钟自动上岛 -> 上课自动切换为上课中下课倒计时 -> 下课自动收起并停止服务（不常驻耗电）。
 */
public final class DynamicIslandService extends Service {
    public static final String ACTION_SHOW = "com.guangzhi.schedule.ISLAND_SHOW";
    public static final String ACTION_STOP = "com.guangzhi.schedule.ISLAND_STOP";

    private static final String FGS_CHANNEL_ID = "gz_dynamic_island_fgs_v1";
    private static final int FGS_NOTIF_ID = 3099;

    private WindowManager wm;
    private WindowManager.LayoutParams lp;
    private FrameLayout rootWrap;
    private LinearLayout compactView;
    private LinearLayout expandedView;

    private TextView compactDot;
    private TextView compactLeft;
    private TextView compactTimer;

    private TextView expBadge;
    private TextView expTitle;
    private TextView expMeta;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean expanded = false;
    private String courseName = "即将上课";
    private String courseRoom = "";
    private String coursePeriod = "";
    private String courseRange = "";
    private long startMs = 0L;
    private long endMs = 0L;
    private boolean isTest = false;

    private final Runnable tickTask = new Runnable() {
        @Override
        public void run() {
            updateCountdownUi();
            handler.postDelayed(this, 1000L);
        }
    };

    public static boolean canDraw(Context ctx) {
        if (Build.VERSION.SDK_INT < 23) return true;
        try {
            return Settings.canDrawOverlays(ctx);
        } catch (Exception e) {
            return false;
        }
    }

    public static void show(Context ctx, String name, String room, String period, String start, String end,
                            long startMs, long endMs, boolean isTest) {
        if (!canDraw(ctx)) return;
        Intent i = new Intent(ctx, DynamicIslandService.class);
        i.setAction(ACTION_SHOW);
        i.putExtra("name", name);
        i.putExtra("room", room);
        i.putExtra("period", period);
        i.putExtra("range", (start == null ? "" : start) + (end != null && !end.isEmpty() ? "–" + end : ""));
        i.putExtra("startMs", startMs);
        i.putExtra("endMs", endMs);
        i.putExtra("isTest", isTest);
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) { }
    }

    public static void stop(Context ctx) {
        try {
            Intent i = new Intent(ctx, DynamicIslandService.class);
            i.setAction(ACTION_STOP);
            ctx.stopService(i);
        } catch (Exception ignored) { }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startAsForeground();
        if (!canDraw(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            String n = intent.getStringExtra("name");
            courseName = (n == null || n.trim().isEmpty()) ? "即将上课" : n.trim();
            String r = intent.getStringExtra("room");
            courseRoom = r == null ? "" : r.trim();
            String p = intent.getStringExtra("period");
            coursePeriod = p == null ? "" : p.trim();
            String rg = intent.getStringExtra("range");
            courseRange = rg == null ? "" : rg.trim();
            startMs = intent.getLongExtra("startMs", System.currentTimeMillis() + 15L * 60L * 1000L);
            endMs = intent.getLongExtra("endMs", startMs + 90L * 60L * 1000L);
            isTest = intent.getBooleanExtra("isTest", false);
        }

        ensureOverlayView();
        setExpanded(false, false);
        updateCountdownUi();
        animatePopIn();

        handler.removeCallbacks(tickTask);
        handler.postDelayed(tickTask, 1000L);
        return START_NOT_STICKY;
    }

    private void startAsForeground() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel ch = new NotificationChannel(
                        FGS_CHANNEL_ID, "灵动岛运行状态", NotificationManager.IMPORTANCE_MIN);
                ch.setDescription("课前灵动岛胶囊显示期间保持前台运行，下课自动关闭。");
                ch.setShowBadge(false);
                ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            }
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, 3098, open, piFlags);

        Notification.Builder nb = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, FGS_CHANNEL_ID)
                : new Notification.Builder(this).setPriority(Notification.PRIORITY_MIN);
        Notification n = nb.setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle("广职课表 · 灵动岛运行中")
                .setContentText("点击打开课表，下课后自动关闭")
                .setOngoing(true)
                .setContentIntent(pi)
                .build();

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(FGS_NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(FGS_NOTIF_ID, n);
        }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    /**
     * 获取顶部系统状态栏 + 挖孔安全区高度（用于展开态大卡片完整避让系统信息栏）。
     */
    private int getTopSafeOffsetPx() {
        int top = 0;
        if (Build.VERSION.SDK_INT >= 30 && wm != null) {
            try {
                WindowInsets insets = wm.getCurrentWindowMetrics().getWindowInsets();
                top = insets.getInsetsIgnoringVisibility(
                        WindowInsets.Type.statusBars() | WindowInsets.Type.displayCutout()).top;
            } catch (Exception ignored) { }
        }
        if (top <= 0) {
            try {
                int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
                if (resId > 0) top = getResources().getDimensionPixelSize(resId);
            } catch (Exception ignored) { }
        }
        return Math.max(top, dp(32));
    }

    /**
     * 读取前置挖孔摄像头真实物理矩形（Android 11+），让紧凑胶囊精准贴合挖孔居中，
     * 同时把总宽严格收窄在左右系统时间与信号/电量图标之间的空白区域内，避免被状态栏文字挡住。
     */
    private Rect getTopCutoutRect() {
        if (Build.VERSION.SDK_INT >= 30 && wm != null) {
            try {
                DisplayCutout cutout = wm.getCurrentWindowMetrics().getWindowInsets().getDisplayCutout();
                if (cutout != null) {
                    Rect topRect = cutout.getBoundingRectTop();
                    if (topRect != null && !topRect.isEmpty() && topRect.width() < dp(140)) {
                        return topRect;
                    }
                }
            } catch (Exception ignored) { }
        }
        return null;
    }

    private int getCompactPillY() {
        Rect cut = getTopCutoutRect();
        if (cut != null && cut.height() > 0) {
            return Math.max(dp(2), cut.top - dp(2));
        }
        return dp(5);
    }

    private GradientDrawable pillBg(int fillColor, int strokeColor, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        d.setStroke(dp(1), strokeColor);
        return d;
    }

    private void ensureOverlayView() {
        if (rootWrap != null) return;
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (wm == null) return;

        rootWrap = new FrameLayout(this);
        rootWrap.setClipChildren(false);
        rootWrap.setClipToPadding(false);

        // 1. 紧凑黑药丸胶囊：精准贴合顶部居中挖孔，左右严格收窄以避开左侧时间与右侧信号/电量图标
        Rect cutRect = getTopCutoutRect();
        int holeGapW = (cutRect != null && cutRect.width() > 0)
                ? Math.max(dp(22), Math.min(dp(40), cutRect.width() + dp(6)))
                : dp(26);
        int pillPadV = (cutRect != null && cutRect.height() >= dp(24)) ? dp(4) : dp(5);

        compactView = new LinearLayout(this);
        compactView.setOrientation(LinearLayout.HORIZONTAL);
        compactView.setGravity(Gravity.CENTER_VERTICAL);
        compactView.setPadding(dp(9), pillPadV, dp(9), pillPadV);
        compactView.setBackground(pillBg(0xFF070A12, 0xFF283347, 999));
        compactView.setElevation(dp(10));

        compactDot = new TextView(this);
        compactDot.setText("●");
        compactDot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 8);
        compactDot.setTextColor(0xFFFACC15);
        compactDot.setPadding(0, 0, dp(4), 0);
        compactView.addView(compactDot);

        compactLeft = new TextView(this);
        compactLeft.setTextColor(0xFFF8FAFC);
        compactLeft.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        compactLeft.setTypeface(Typeface.DEFAULT_BOLD);
        compactLeft.setSingleLine(true);
        compactLeft.setEllipsize(TextUtils.TruncateAt.END);
        compactLeft.setMaxWidth(dp(54));
        compactView.addView(compactLeft);

        // 精准贴合前置挖孔摄像头宽度（文字分居镜头左右，总宽约 145–165dp，不撞两侧状态栏图标）
        View cameraGap = new View(this);
        compactView.addView(cameraGap, new LinearLayout.LayoutParams(holeGapW, dp(16)));

        compactTimer = new TextView(this);
        compactTimer.setTextColor(0xFFFACC15);
        compactTimer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        compactTimer.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        compactTimer.setSingleLine(true);
        compactTimer.setMaxWidth(dp(56));
        compactView.addView(compactTimer);

        compactView.setOnClickListener(v -> setExpanded(true, true));
        compactView.setOnLongClickListener(v -> { stopSelf(); return true; });

        // 2. 展开大卡片态
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int cardW = Math.min(dm.widthPixels - dp(24), dp(356));

        expandedView = new LinearLayout(this);
        expandedView.setOrientation(LinearLayout.VERTICAL);
        expandedView.setPadding(dp(16), dp(14), dp(16), dp(14));
        expandedView.setBackground(pillBg(0xFF0A0F1D, 0xFFFACC15, 24));
        expandedView.setElevation(dp(14));
        expandedView.setVisibility(View.GONE);

        expBadge = new TextView(this);
        expBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        expBadge.setTypeface(Typeface.DEFAULT_BOLD);
        expBadge.setTextColor(0xFF0F172A);
        expBadge.setPadding(dp(9), dp(3), dp(9), dp(3));
        expBadge.setBackground(pillBg(0xFFFACC15, 0xFFFACC15, 999));
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        expandedView.addView(expBadge, badgeLp);

        expTitle = new TextView(this);
        expTitle.setTextColor(Color.WHITE);
        expTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f);
        expTitle.setTypeface(Typeface.DEFAULT_BOLD);
        expTitle.setMaxLines(2);
        expTitle.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        titleLp.topMargin = dp(8);
        expandedView.addView(expTitle, titleLp);

        expMeta = new TextView(this);
        expMeta.setTextColor(0xFFFDE047);
        expMeta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        expMeta.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams metaLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        metaLp.topMargin = dp(4);
        expandedView.addView(expMeta, metaLp);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.END);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        rowLp.topMargin = dp(12);

        TextView btnOpen = makeActionPill("打开课表", 0xFFFACC15, 0xFF0F172A);
        btnOpen.setOnClickListener(v -> {
            Intent open = new Intent(this, MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            try { startActivity(open); } catch (Exception ignored) { }
            setExpanded(false, true);
        });

        TextView btnFold = makeActionPill("收起", 0xFF1E293B, 0xFFE2E8F0);
        btnFold.setOnClickListener(v -> setExpanded(false, true));

        TextView btnClose = makeActionPill("关闭", 0xFF3F1D2B, 0xFFFCA5A5);
        btnClose.setOnClickListener(v -> stopSelf());

        LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        bLp.leftMargin = dp(8);
        btnRow.addView(btnOpen);
        btnRow.addView(btnFold, bLp);
        btnRow.addView(btnClose, bLp);
        expandedView.addView(btnRow, rowLp);

        rootWrap.addView(compactView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL));
        rootWrap.addView(expandedView, new FrameLayout.LayoutParams(
                cardW, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL));

        int type = Build.VERSION.SDK_INT >= 26
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        lp.y = getCompactPillY();
        if (Build.VERSION.SDK_INT >= 28) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        try {
            wm.addView(rootWrap, lp);
        } catch (Exception e) {
            rootWrap = null;
            stopSelf();
        }
    }

    private TextView makeActionPill(String text, int bg, int fg) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextColor(fg);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setPadding(dp(12), dp(6), dp(12), dp(6));
        tv.setBackground(pillBg(bg, bg, 999));
        return tv;
    }

    private void animatePopIn() {
        if (rootWrap == null) return;
        View target = expanded ? expandedView : compactView;
        target.setScaleX(0.72f);
        target.setScaleY(0.72f);
        target.setAlpha(0f);
        target.animate()
                .scaleX(1f).scaleY(1f).alpha(1f)
                .setDuration(260)
                .setInterpolator(new OvershootInterpolator(1.25f))
                .start();
    }

    private void setExpanded(boolean exp, boolean animate) {
        expanded = exp;
        if (compactView == null || expandedView == null) return;
        compactView.setVisibility(exp ? View.GONE : View.VISIBLE);
        expandedView.setVisibility(exp ? View.VISIBLE : View.GONE);
        if (lp != null && wm != null && rootWrap != null) {
            lp.y = exp ? (getTopSafeOffsetPx() + dp(6)) : getCompactPillY();
            try { wm.updateViewLayout(rootWrap, lp); } catch (Exception ignored) { }
        }
        if (animate) animatePopIn();
    }

    private void updateCountdownUi() {
        if (compactView == null) return;
        long now = System.currentTimeMillis();
        if (!isTest && endMs > 0 && now >= endMs) {
            stopSelf();
            return;
        }
        boolean inClass = now >= startMs;
        long target = inClass ? endMs : startMs;
        long remSec = Math.max(0L, (target - now + 999L) / 1000L);
        if (isTest && remSec <= 0L) {
            stopSelf();
            return;
        }
        long mins = remSec / 60L;
        long secs = remSec % 60L;
        String mmss = String.format("%02d:%02d", mins, secs);

        int accent = inClass ? 0xFF38BDF8 : 0xFFFACC15;
        compactDot.setTextColor(accent);
        compactTimer.setTextColor(accent);
        compactTimer.setText(inClass ? ("余 " + mmss) : mmss);

        String leftLabel = !courseRoom.isEmpty() ? courseRoom : courseName;
        compactLeft.setText(leftLabel);

        expBadge.setBackground(pillBg(accent, accent, 999));
        expBadge.setText(inClass
                ? ("● 正在上课 · 距下课 " + mmss)
                : ("● 即将上课 · 还有 " + mmss + (isTest ? "（测试）" : "")));
        expandedView.setBackground(pillBg(inClass ? 0xFF10132A : 0xFF0A0F1D, accent, 24));
        expTitle.setText(courseName);
        expMeta.setTextColor(inClass ? 0xFFBAE6FD : 0xFFFDE047);

        StringBuilder meta = new StringBuilder();
        meta.append(courseRoom.isEmpty() ? "地点待定" : courseRoom);
        if (!courseRange.isEmpty()) meta.append(" · ").append(courseRange);
        if (!coursePeriod.isEmpty()) meta.append("（").append(coursePeriod).append("）");
        expMeta.setText(meta.toString());
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tickTask);
        if (wm != null && rootWrap != null) {
            try { wm.removeView(rootWrap); } catch (Exception ignored) { }
            rootWrap = null;
        }
        super.onDestroy();
    }
}
