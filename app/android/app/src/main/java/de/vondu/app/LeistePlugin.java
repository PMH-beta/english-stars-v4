package de.vondu.app;

import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.ColorUtils;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Die Seite läuft unter den Handyleisten durch (style.css „Store-App“); hier werden nur Uhr, Akku und
 * Tasten passend zum Grund hell oder dunkel gestellt (app/huelle/huelle.js sagt, was darunter liegt).
 *
 * Mit einer alten WebView (unter 140) stellt Capacitor die Seite stattdessen zwischen die Leisten. Dann
 * malt die Fläche dahinter die Leisten wie bei der Web-App: oben die Farbe des Screens, unten Schwarz.
 */
@CapacitorPlugin(name = "Leiste")
public class LeistePlugin extends Plugin {

    private final Flaeche flaeche = new Flaeche();
    private int oben = Color.parseColor("#C9B8FF"), unten = oben;

    @Override
    public void load() {
        getBridge()
            .getWebView()
            .addOnLayoutChangeListener((v, l, t, r, b, al, at, ar, ab) -> flaeche.invalidateSelf());
        anwendenDanach();
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void farbe(PluginCall call) {
        final int o, u;
        try {
            o = Color.parseColor(call.getString("oben", ""));
            u = Color.parseColor(call.getString("unten", ""));
        } catch (IllegalArgumentException e) {
            return;
        }
        getActivity().runOnUiThread(() -> {
            oben = o;
            unten = u;
            anwenden();
        });
    }

    private void anwenden() {
        Window fenster = getActivity().getWindow();
        View wurzel = fenster.getDecorView();
        if (wurzel.getBackground() != flaeche) wurzel.setBackground(flaeche);
        flaeche.invalidateSelf();
        if (Build.VERSION.SDK_INT >= 29) fenster.setNavigationBarContrastEnforced(false);
        WindowInsetsControllerCompat leisten = WindowCompat.getInsetsController(fenster, wurzel);
        leisten.setAppearanceLightStatusBars(hell(oben));
        leisten.setAppearanceLightNavigationBars(!dazwischen() && hell(unten));
    }

    private static boolean hell(int farbe) {
        return ColorUtils.calculateLuminance(farbe) > 0.3;
    }

    /** Alte WebView: Die Seite steht zwischen den Leisten, Capacitor rückt sie dafür ein. */
    private boolean dazwischen() {
        return getActivity().getWindow().getDecorView().getPaddingTop() > 0;
    }

    /** SystemBars setzt Farbe und Stil beim Start und bei jedem Wechsel (hell/dunkel) selbst: danach drankommen. */
    private void anwendenDanach() {
        View wurzel = getActivity().getWindow().getDecorView();
        wurzel.post(() -> wurzel.post(this::anwenden));
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration neu) {
        anwendenDanach();
    }

    @Override
    protected void handleOnResume() {
        anwendenDanach();
    }

    private final class Flaeche extends Drawable {

        private final Paint farbe = new Paint();

        @Override
        public void draw(Canvas c) {
            int grenze = getActivity().getWindow().getDecorView().getPaddingTop();
            farbe.setColor(dazwischen() ? Color.BLACK : unten);
            c.drawRect(getBounds().left, grenze, getBounds().right, getBounds().bottom, farbe);
            farbe.setColor(oben);
            c.drawRect(getBounds().left, 0, getBounds().right, grenze, farbe);
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(ColorFilter filter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }
}
