package de.vondu.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(VorlesenPlugin.class);
        registerPlugin(LeistePlugin.class);
        registerPlugin(StandPlugin.class);
        bridgeBuilder.setRouteProcessor(StandPlugin.starten(this));
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Sonst vergrößert die Schriftgröße des Handys nur die Texte, nicht die Kästen darum;
        // die Web-App im Browser macht das auch nicht.
        getBridge().getWebView().getSettings().setTextZoom(100);
    }
}
