package com.mandm.parcelflow.rider.navigation;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.google.android.libraries.navigation.ArrivalEvent;
import com.google.android.libraries.navigation.CustomControlPosition;
import com.google.android.libraries.navigation.NavigationApi;
import com.google.android.libraries.navigation.Navigator;
import com.google.android.libraries.navigation.RoutingOptions;
import com.google.android.libraries.navigation.SupportNavigationFragment;
import com.google.android.libraries.navigation.Waypoint;

/**
 * Turn-by-turn guidance to one delivery stop inside the app (Google Navigation SDK).
 * Started by {@link RiderNavigationPlugin}; returns status "arrived", "closed" or "error" (with an error code).
 */
public class NavigationActivity extends AppCompatActivity {

    public static final String EXTRA_LAT = "lat";
    public static final String EXTRA_LNG = "lng";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_SIMULATE = "simulate";
    public static final String RESULT_STATUS = "status";
    public static final String RESULT_ERROR = "error";

    private static final int REQ_LOCATION = 4101;
    private static final int ORANGE = Color.parseColor("#EA690C");

    private Navigator navigator;
    private Navigator.ArrivalListener arrivalListener;
    private SupportNavigationFragment navFragment;
    private View loadingView;
    private TextView loadingText;
    private View arrivalCard;
    private TextView arrivalText;

    private double lat;
    private double lng;
    private String title;
    private boolean simulate;
    private boolean triedDriving;
    private boolean done;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        lat = in.getDoubleExtra(EXTRA_LAT, Double.NaN);
        lng = in.getDoubleExtra(EXTRA_LNG, Double.NaN);
        title = in.getStringExtra(EXTRA_TITLE);
        if (title == null || title.trim().isEmpty()) title = "Delivery stop";
        simulate = in.getBooleanExtra(EXTRA_SIMULATE, false);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        buildLayout(in.getStringExtra(EXTRA_SUBTITLE));

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                finishWith(arrivalCard.getVisibility() == View.VISIBLE ? "arrived" : "closed", null);
            }
        });

        if (Double.isNaN(lat) || Double.isNaN(lng)) {
            finishWith("error", "no_destination");
            return;
        }
        if (hasLocationPermission()) {
            startNavigator();
        } else {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION },
                REQ_LOCATION
            );
        }
    }

    // ---- layout (built in code so the plugin needs no resource files) ----

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private GradientDrawable rounded(int color, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(radiusDp));
        return d;
    }

    private TextView button(String label, boolean primary) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setGravity(Gravity.CENTER);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(primary ? Color.WHITE : Color.parseColor("#171717"));
        GradientDrawable bg = rounded(primary ? ORANGE : Color.WHITE, 14);
        if (!primary) bg.setStroke(dp(1), Color.parseColor("#E5E7EB"));
        b.setBackground(bg);
        b.setMinHeight(dp(48));
        b.setPadding(dp(18), 0, dp(18), 0);
        b.setClickable(true);
        b.setFocusable(true);
        return b;
    }

    private void buildLayout(String subtitle) {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);

        FrameLayout mapHost = new FrameLayout(this);
        mapHost.setId(View.generateViewId());
        root.addView(mapHost, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // "Finding the route" cover until guidance starts.
        LinearLayout loading = new LinearLayout(this);
        loading.setOrientation(LinearLayout.VERTICAL);
        loading.setGravity(Gravity.CENTER);
        loading.setBackgroundColor(Color.WHITE);
        loading.setClickable(true);
        ProgressBar spinner = new ProgressBar(this);
        spinner.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(ORANGE));
        loading.addView(spinner, new LinearLayout.LayoutParams(dp(40), dp(40)));
        loadingText = new TextView(this);
        loadingText.setText("Finding the route to " + title + "…");
        loadingText.setTextColor(Color.parseColor("#525252"));
        loadingText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        loadingText.setGravity(Gravity.CENTER);
        loadingText.setPadding(dp(32), dp(16), dp(32), 0);
        loading.addView(loadingText);
        loadingView = loading;
        root.addView(loading, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Arrival card, shown over the map at the end.
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(Color.WHITE, 24));
        card.setElevation(dp(12));
        card.setPadding(dp(20), dp(20), dp(20), dp(20));
        TextView heading = new TextView(this);
        heading.setText("You've arrived");
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        heading.setTextColor(Color.parseColor("#171717"));
        card.addView(heading);
        arrivalText = new TextView(this);
        arrivalText.setText(subtitle != null && !subtitle.isEmpty() ? title + " · " + subtitle : title);
        arrivalText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        arrivalText.setTextColor(Color.parseColor("#525252"));
        arrivalText.setPadding(0, dp(4), 0, dp(16));
        card.addView(arrivalText);
        TextView deliver = button("Record the delivery", true);
        deliver.setOnClickListener(v -> finishWith("arrived", null));
        card.addView(deliver, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        card.setVisibility(View.GONE);
        arrivalCard = card;
        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        cardLp.setMargins(dp(12), 0, dp(12), dp(12));
        root.addView(card, cardLp);

        // Keep the map and the card clear of the status and navigation bars (Android 15+ draws edge to edge).
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            mapHost.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) card.getLayoutParams();
            lp.bottomMargin = dp(12) + bars.bottom;
            card.setLayoutParams(lp);
            return insets;
        });

        setContentView(root);

        navFragment = SupportNavigationFragment.newInstance();
        getSupportFragmentManager().beginTransaction().replace(mapHost.getId(), navFragment).commitNow();

        TextView end = button("End", false);
        end.setOnClickListener(v -> finishWith("closed", null));
        try {
            navFragment.setCustomControl(end, CustomControlPosition.BOTTOM_START_BELOW);
        } catch (RuntimeException ignored) {
            // The back button still ends navigation.
        }
    }

    // ---- navigation ----

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_LOCATION) return;
        if (hasLocationPermission()) startNavigator();
        else finishWith("error", "location_denied");
    }

    private void startNavigator() {
        // Shows Google's navigation terms the first time; the rider must accept them.
        NavigationApi.getNavigator(this, new NavigationApi.NavigatorListener() {
            @Override
            public void onNavigatorReady(Navigator nav) {
                if (done) return;
                navigator = nav;
                route(RoutingOptions.TravelMode.TWO_WHEELER);
            }

            @Override
            public void onError(int errorCode) {
                finishWith("error", navigatorError(errorCode));
            }
        });
    }

    private static String navigatorError(int code) {
        if (code == NavigationApi.ErrorCode.NOT_AUTHORIZED) return "not_authorized";
        if (code == NavigationApi.ErrorCode.TERMS_NOT_ACCEPTED) return "terms_not_accepted";
        if (code == NavigationApi.ErrorCode.NETWORK_ERROR) return "network_error";
        if (code == NavigationApi.ErrorCode.LOCATION_PERMISSION_MISSING) return "location_denied";
        return "navigator_" + code;
    }

    private void route(int travelMode) {
        Waypoint stop = Waypoint.builder().setLatLng(lat, lng).setTitle(title).build();
        RoutingOptions options = new RoutingOptions().travelMode(travelMode);
        navigator.setDestination(stop, options).setOnResultListener(status -> {
            if (done) return;
            if (status == Navigator.RouteStatus.OK) {
                beginGuidance();
            } else if (travelMode == RoutingOptions.TravelMode.TWO_WHEELER && !triedDriving
                && (status == Navigator.RouteStatus.NO_ROUTE_FOUND || status == Navigator.RouteStatus.WAYPOINT_ERROR)) {
                // Motorbike routing isn't offered everywhere: fall back to car routes.
                triedDriving = true;
                route(RoutingOptions.TravelMode.DRIVING);
            } else {
                finishWith("error", "route_" + status.name().toLowerCase());
            }
        });
    }

    private void beginGuidance() {
        navigator.setAudioGuidance(Navigator.AudioGuidance.VOICE_ALERTS_AND_GUIDANCE);
        arrivalListener = this::onArrived;
        navigator.addArrivalListener(arrivalListener);
        navigator.startGuidance();
        if (simulate) navigator.getSimulator().simulateLocationsAlongExistingRoute();
        loadingView.setVisibility(View.GONE);
    }

    private void onArrived(ArrivalEvent event) {
        if (done) return;
        stopNavigator();
        arrivalCard.setVisibility(View.VISIBLE);
    }

    private void stopNavigator() {
        if (navigator == null) return;
        try {
            if (arrivalListener != null) navigator.removeArrivalListener(arrivalListener);
            arrivalListener = null;
            if (simulate) navigator.getSimulator().unsetUserLocation();
            navigator.stopGuidance();
            navigator.clearDestinations();
        } catch (RuntimeException ignored) {
            // Already stopped.
        }
    }

    private void finishWith(String status, String error) {
        if (done) return;
        done = true;
        stopNavigator();
        Intent data = new Intent();
        data.putExtra(RESULT_STATUS, status);
        if (error != null) data.putExtra(RESULT_ERROR, error);
        setResult(RESULT_OK, data);
        finish();
    }

    @Override
    protected void onDestroy() {
        if (!done) stopNavigator();
        super.onDestroy();
    }
}
