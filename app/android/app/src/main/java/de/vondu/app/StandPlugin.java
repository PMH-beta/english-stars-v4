package de.vondu.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.ProcessedRoute;
import com.getcapacitor.RouteProcessor;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Verbindet Stand (neue Stände ohne Installation) mit der Seite. Gegenseite: src/modules/pwa.js. */
@CapacitorPlugin(name = "Stand")
public class StandPlugin extends Plugin {

    private static final String WEB = "https://pmh-beta.github.io/english-stars-v4/";
    /** So lange darf ein neuer Stand bis zum ersten Lebenszeichen brauchen. */
    private static final long GEDULD_MS = 30000;

    private static Stand stand;
    private final ExecutorService helfer = Executors.newSingleThreadExecutor();
    private final Handler uhr = new Handler(Looper.getMainLooper());
    private final Runnable stummPruefen = () -> {
        if (stand != null && stand.zurueckWennStumm()) {
            Logger.warn("Stand", "Neuer Stand meldet sich nicht, zurück zu " + stand.version());
            getBridge().reload();
        }
    };

    /** Vor dem Start der Seite (MainActivity): sagt Capacitor, welche Datei gilt. */
    static RouteProcessor starten(Context c) {
        try (InputStream in = c.getAssets().open("public/app/stand.json")) {
            JSONObject paket = new JSONObject(new String(Stand.alles(in), StandardCharsets.UTF_8));
            String kennung = String.valueOf(c.getPackageManager().getPackageInfo(c.getPackageName(), 0).lastUpdateTime);
            stand = new Stand(new File(c.getFilesDir(), "stand"), WEB, BuildConfig.HUELLE, kennung, paket);
            stand.starten();
        } catch (Exception e) {
            Logger.error("Stand", "Es gilt der Stand aus dem Paket", e);
            stand = null;
        }
        return StandPlugin::weg;
    }

    private static ProcessedRoute weg(String basis, String pfad) {
        ProcessedRoute r = new ProcessedRoute();
        File f = stand == null ? null : stand.datei(pfad.startsWith("/") ? pfad.substring(1) : pfad);
        // Die Startseite fragt Capacitor mit Basis an und öffnet sie dann direkt; alles andere läuft
        // über die Datei-Adresse, weil „kein Paket“ dort für alle gleichzeitigen Anfragen gälte.
        boolean startseite = !basis.isEmpty();
        r.setAsset(f == null || !startseite);
        r.setPath(f == null ? basis + pfad : startseite ? f.getPath() : Bridge.CAPACITOR_FILE_START + f.getPath());
        return r;
    }

    @Override
    protected void handleOnResume() {
        uhr.removeCallbacks(stummPruefen);
        if (stand != null && !stand.bestaetigt()) uhr.postDelayed(stummPruefen, GEDULD_MS);
    }

    @Override
    protected void handleOnPause() {
        uhr.removeCallbacks(stummPruefen);
    }

    @PluginMethod
    public void pruefen(PluginCall call) {
        if (stand == null) {
            call.reject("nicht verfügbar");
            return;
        }
        helfer.execute(() -> {
            try {
                JSObject r = new JSObject();
                r.put("status", stand.pruefen());
                call.resolve(r);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void bestaetigen(PluginCall call) {
        uhr.removeCallbacks(stummPruefen);
        if (stand != null) stand.bestaetigen();
        call.resolve();
    }

    @PluginMethod
    public void wechseln(PluginCall call) {
        boolean neu = stand != null && stand.wechseln();
        call.resolve();
        if (!neu) return;
        uhr.removeCallbacks(stummPruefen);
        uhr.postDelayed(stummPruefen, GEDULD_MS);
        getBridge().reload();
    }
}
