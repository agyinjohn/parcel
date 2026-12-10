package com.mandm.parcelflow.rider;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.mandm.parcelflow.rider.navigation.RiderNavigationPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RiderNavigationPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
