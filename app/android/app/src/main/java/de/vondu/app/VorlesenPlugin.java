package de.vondu.app;

import android.media.AudioAttributes;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Liest Wörter mit der Stimme des Handys vor. Die Gegenseite ist app/huelle/huelle.js,
 * dort sieht es für die App aus wie speechSynthesis im Browser.
 */
@CapacitorPlugin(name = "Vorlesen")
public class VorlesenPlugin extends Plugin {

    private enum Stand { STARTET, BEREIT, FEHLT }

    private TextToSpeech tts;
    private volatile Stand stand = Stand.STARTET;
    private final List<Runnable> wartend = new ArrayList<>();

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), (status) -> getActivity().runOnUiThread(() -> gestartet(status == TextToSpeech.SUCCESS)));
    }

    private void gestartet(boolean ok) {
        if (ok) {
            tts.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
            tts.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String id) {
                        melden(id, "start");
                    }

                    @Override
                    public void onDone(String id) {
                        melden(id, "end");
                    }

                    @Override
                    public void onError(String id) {
                        melden(id, "error");
                    }

                    @Override
                    public void onError(String id, int code) {
                        melden(id, "error");
                    }
                }
            );
        }
        List<Runnable> jetzt;
        synchronized (wartend) {
            stand = ok ? Stand.BEREIT : Stand.FEHLT;
            jetzt = new ArrayList<>(wartend);
            wartend.clear();
        }
        for (Runnable r : jetzt) r.run();
    }

    /** Führt sofort aus oder merkt vor, bis die Stimme des Handys gestartet ist. */
    private void sobaldBereit(Runnable r) {
        synchronized (wartend) {
            if (stand == Stand.STARTET) {
                wartend.add(r);
                return;
            }
        }
        r.run();
    }

    private void melden(String id, String art) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("art", art);
        notifyListeners("ereignis", o);
    }

    private Set<Voice> alle() {
        try {
            return tts.getVoices();
        } catch (Exception e) {
            return null; // manche Hersteller-Stimmen werfen hier
        }
    }

    /** Englische Stimmen, die ohne Internet sprechen. */
    @PluginMethod
    public void stimmen(PluginCall call) {
        sobaldBereit(() -> {
            JSArray liste = new JSArray();
            Set<Voice> alle = stand == Stand.BEREIT ? alle() : null;
            if (alle != null) {
                for (Voice v : alle) {
                    if (!"en".equals(v.getLocale().getLanguage()) || v.isNetworkConnectionRequired()) continue;
                    if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    JSObject o = new JSObject();
                    o.put("name", v.getName());
                    o.put("sprache", v.getLocale().toLanguageTag());
                    liste.put(o);
                }
            }
            JSObject r = new JSObject();
            r.put("stimmen", liste);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void sprechen(PluginCall call) {
        sobaldBereit(() -> {
            if (stand != Stand.BEREIT) {
                call.reject("Keine Stimme auf diesem Gerät");
                return;
            }
            String name = call.getString("stimme", "");
            boolean gesetzt = false;
            Set<Voice> alle = name.isEmpty() ? null : alle();
            if (alle != null) {
                for (Voice v : alle) {
                    if (v.getName().equals(name)) {
                        gesetzt = tts.setVoice(v) == TextToSpeech.SUCCESS;
                        break;
                    }
                }
            }
            if (!gesetzt) tts.setLanguage(Locale.forLanguageTag(call.getString("sprache", "en-US")));
            tts.setSpeechRate(call.getFloat("tempo", 1f));
            tts.setPitch(call.getFloat("hoehe", 1f));
            Bundle b = new Bundle();
            b.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, call.getFloat("laut", 1f));
            int r = tts.speak(call.getString("text", ""), TextToSpeech.QUEUE_ADD, b, call.getString("id"));
            if (r == TextToSpeech.SUCCESS) call.resolve();
            else call.reject("Vorlesen fehlgeschlagen");
        });
    }

    @PluginMethod
    public void stopp(PluginCall call) {
        sobaldBereit(() -> {
            if (stand == Stand.BEREIT) tts.stop();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) tts.shutdown();
    }
}
