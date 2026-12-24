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
 * Färbt die Handyleisten wie bei der installierten Web-App: oben die Farbe des Screens
 * (theme-color, app/huelle/huelle.js), unten Schwarz (F-103). Die Seite selbst steht dank
 * SystemBars von Capacitor zwischen den Leisten; hier wird nur die Fläche dahinter gemalt.
 */
@CapacitorPlugin(name = "Leiste")
public class LeistePlugin extends Plugin {

    private final Flaeche flaeche = new Flaeche();

    @Override
    public void load() {
        getBridge()
            .getWebView()
            .addOnLayoutChangeListener((v, l, t, r, b, al, at, ar, ab) -> flaeche.invalidateSelf());
        anwendenDanach();
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void farbe(PluginCall call) {
        final int neu;
        try {
            neu = Color.parseColor(call.getString("farbe", ""));
        } catch (IllegalArgumentException e) {
            return;
        }
        getActivity().runOnUiThread(() -> {
            flaeche.oben.setColor(neu);
            anwenden();
        });
    }

    private void anwenden() {
        Window fenster = getActivity().getWindow();
        View wurzel = fenster.getDecorView();
        if (wurzel.getBackground() != flaeche) wurzel.setBackground(flaeche);
        flaeche.invalidateSelf();
        if (Build.VERSION.SDK_INT >= 29) fenster.setNavigationBarContrastEnforced(false);
        // Uhr und Akku dunkel auf hellem, hell auf dunklem Grund; unten immer hell auf Schwarz.
        WindowInsetsControllerCompat leisten = WindowCompat.getInsetsController(fenster, wurzel);
        leisten.setAppearanceLightStatusBars(ColorUtils.calculateLuminance(flaeche.oben.getColor()) > 0.3);
        leisten.setAppearanceLightNavigationBars(false);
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

    /** Oben ein Streifen in der Höhe der Statusleiste, der Rest schwarz. */
    private final class Flaeche extends Drawable {

        final Paint oben = new Paint();
        private final Paint unten = new Paint();

        Flaeche() {
            oben.setColor(Color.parseColor("#C9B8FF"));
            unten.setColor(Color.BLACK);
        }

        @Override
        public void draw(Canvas c) {
            int grenze = getActivity().getWindow().getDecorView().getPaddingTop();
            c.drawRect(getBounds().left, grenze, getBounds().right, getBounds().bottom, unten);
            c.drawRect(getBounds().left, 0, getBounds().right, grenze, oben);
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
