package com.mandm.parcelflow.rider.navigation;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * In-app turn-by-turn navigation for riders.
 *
 * isAvailable() -> { available }   true when the app was built with a Navigation SDK key.
 * start({ lat, lng, title?, subtitle?, simulate? }) -> { status: "arrived" | "closed" | "error", error? }
 *   Resolves when the rider leaves the navigation screen.
 */
@CapacitorPlugin(name = "RiderNavigation")
public class RiderNavigationPlugin extends Plugin {

    private boolean hasApiKey() {
        try {
            ApplicationInfo info = getContext()
                .getPackageManager()
                .getApplicationInfo(getContext().getPackageName(), PackageManager.GET_META_DATA);
            Bundle meta = info.metaData;
            String key = meta == null ? null : meta.getString("com.google.android.geo.API_KEY");
            return key != null && !key.trim().isEmpty();
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject res = new JSObject();
        res.put("available", hasApiKey());
        call.resolve(res);
    }

    @PluginMethod
    public void start(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        if (lat == null || lng == null) {
            call.reject("lat and lng are required");
            return;
        }
        if (!hasApiKey()) {
            JSObject res = new JSObject();
            res.put("status", "error");
            res.put("error", "not_configured");
            call.resolve(res);
            return;
        }
        Intent intent = new Intent(getContext(), NavigationActivity.class);
        intent.putExtra(NavigationActivity.EXTRA_LAT, lat.doubleValue());
        intent.putExtra(NavigationActivity.EXTRA_LNG, lng.doubleValue());
        intent.putExtra(NavigationActivity.EXTRA_TITLE, call.getString("title", ""));
        intent.putExtra(NavigationActivity.EXTRA_SUBTITLE, call.getString("subtitle", ""));
        intent.putExtra(NavigationActivity.EXTRA_SIMULATE, Boolean.TRUE.equals(call.getBoolean("simulate", false)));
        startActivityForResult(call, intent, "onNavigationResult");
    }

    @ActivityCallback
    private void onNavigationResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        JSObject res = new JSObject();
        String status = data == null ? null : data.getStringExtra(NavigationActivity.RESULT_STATUS);
        res.put("status", status == null ? "closed" : status);
        String error = data == null ? null : data.getStringExtra(NavigationActivity.RESULT_ERROR);
        if (error != null) res.put("error", error);
        call.resolve(res);
    }
}
