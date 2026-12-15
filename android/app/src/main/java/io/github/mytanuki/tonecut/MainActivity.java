package io.github.mytanuki.tonecut;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Restored after process death / recreation: the system hands back the ORIGINAL
        // launching intent. Neutralise it so a share that was already delivered is not
        // delivered again (ToneCutPlugin.load() reads getIntent()).
        if (savedInstanceState != null && getIntent() != null) {
            setIntent(new Intent(getIntent()).setAction(null));
        }
        // App-local plugins must be registered BEFORE super.onCreate().
        registerPlugin(ToneCutPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // WebView remote debugging only in debuggable (debug) builds.
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);
    }
}
