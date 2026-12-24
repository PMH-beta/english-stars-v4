package de.vondu.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Hält die App auf dem Stand der Web-App, ohne neue Installation.
 *
 * Im Paket liegt ein vollständiger Stand. Auf der Webseite steht app/stand.json (app/stand.mjs):
 * Versionsnummer und zu jeder Datei ihre Git-Prüfsumme. Ist sie neuer, werden nur die Dateien
 * geladen, die sich vom Paket unterscheiden; die übrigen kommen weiter aus dem Paket.
 *
 * Geladen wird nach inhalt/<Prüfsumme>, die Zuordnung Pfad → Prüfsumme steht in karten/<Version>.json.
 * Gilt erst nach wechseln(), also nie mitten im Spiel. Meldet sich ein neuer Stand nicht mit
 * bestaetigen(), geht es zurück zum vorigen, und dieser Stand wird nicht noch einmal genommen.
 *
 * Bewusst ohne Android-Klassen, damit der Ablauf am Rechner prüfbar ist.
 */
final class Stand {

    private static final int VERSUCHE = 2;

    private final File ordner, inhalt, karten, zustandDatei;
    private final String adresse;
    private final int huelle;
    private final JSONObject paket;
    private JSONObject zustand;
    private volatile Map<String, String> karte = new HashMap<>();

    /**
     * @param ordner      eigener Ordner für nachgeladene Dateien
     * @param adresse     Webadresse der App mit / am Ende
     * @param huelle      Nummer der eingebauten Android-Funktionen (app/package.json)
     * @param paketKennung ändert sich mit jeder Installation; dann zählt wieder das Paket
     * @param paket       app/stand.json aus dem Paket
     */
    Stand(File ordner, String adresse, int huelle, String paketKennung, JSONObject paket) {
        this.ordner = ordner;
        this.inhalt = new File(ordner, "inhalt");
        this.karten = new File(ordner, "karten");
        this.zustandDatei = new File(ordner, "zustand.json");
        this.adresse = adresse;
        this.huelle = huelle;
        this.paket = paket;
        this.zustand = lesen(zustandDatei);
        if (!paketKennung.equals(zustand.optString("paket"))) {
            loeschen(ordner);
            zustand = new JSONObject();
            setzen("paket", paketKennung);
        }
        inhalt.mkdirs();
        karten.mkdirs();
    }

    /** Einmal je Start, bevor die Seite lädt. */
    synchronized void starten() {
        if (!wert("naechster").isEmpty()) {
            aufNaechsten();
        } else if (!bestaetigt()) {
            int n = zustand.optInt("versuche") + 1;
            setzen("versuche", n);
            if (n >= VERSUCHE) zurueck();
        }
        karte = karteLesen(wert("aktiv"));
        if (karte == null) {
            setzen("aktiv", "");
            setzen("bestaetigt", true);
            karte = new HashMap<>();
        }
        sichern();
    }

    /** Nachgeladene Datei zu einem Pfad wie „src/main.js“, sonst null: dann gilt das Paket. */
    File datei(String pfad) {
        String id = karte.get(pfad);
        return id == null ? null : new File(inhalt, id);
    }

    synchronized String version() {
        return wert("aktiv").isEmpty() ? paket.optString("version") : wert("aktiv");
    }

    synchronized boolean bestaetigt() {
        return wert("aktiv").isEmpty() || zustand.optBoolean("bestaetigt", true);
    }

    /** Der neue Stand ist sauber gestartet. */
    synchronized void bestaetigen() {
        if (bestaetigt()) return;
        setzen("bestaetigt", true);
        setzen("versuche", 0);
        setzen("vorher", "");
        sichern();
        aufraeumen();
    }

    /** Fertig geladenen Stand übernehmen. Danach muss die Seite neu laden. */
    synchronized boolean wechseln() {
        if (wert("naechster").isEmpty()) return false;
        aufNaechsten();
        Map<String, String> neu = karteLesen(wert("aktiv"));
        if (neu == null) zurueck();
        karte = neu != null ? neu : karteOderLeer(wert("aktiv"));
        sichern();
        return true;
    }

    /** Hat sich der neue Stand nicht gemeldet, zurück zum vorigen. Danach muss die Seite neu laden. */
    synchronized boolean zurueckWennStumm() {
        if (bestaetigt()) return false;
        zurueck();
        karte = karteOderLeer(wert("aktiv"));
        sichern();
        return true;
    }

    /**
     * Fragt die Webseite und lädt einen neueren Stand. Antwort: „aktuell“, „bereit“ (geladen, wechseln()
     * übernimmt ihn), „store“ (braucht neue Android-Funktionen, also ein neues Paket) oder „gesperrt“.
     */
    String pruefen() throws IOException, JSONException {
        JSONObject neu = new JSONObject(new String(holen("app/stand.json?t=" + System.currentTimeMillis()), StandardCharsets.UTF_8));
        String version = neu.getString("version");
        if (!version.matches("v\\d+\\.\\d+\\.\\d+")) throw new IOException("Versionsnummer: " + version);
        synchronized (this) {
            if (!neuer(version, version())) return "aktuell";
            if (version.equals(wert("gesperrt"))) return "gesperrt";
            if (neu.optInt("huelle", 1) > huelle) return "store";
            if (version.equals(wert("naechster"))) return "bereit";
        }
        JSONObject dateien = neu.getJSONObject("dateien"), imPaket = paket.getJSONObject("dateien"), anders = new JSONObject();
        Map<String, String> fehlt = new HashMap<>();
        for (Iterator<String> i = dateien.keys(); i.hasNext();) {
            String pfad = i.next(), id = dateien.getString(pfad);
            if (!id.matches("[0-9a-f]{40}")) throw new IOException("Prüfsumme: " + pfad);
            if (id.equals(imPaket.optString(pfad))) continue;
            anders.put(pfad, id);
            if (!new File(inhalt, id).isFile()) fehlt.put(id, pfad);
        }
        laden(fehlt, version);
        synchronized (this) {
            schreiben(new File(karten, version + ".json"), anders.toString().getBytes(StandardCharsets.UTF_8));
            setzen("naechster", version);
            sichern();
        }
        aufraeumen();
        return "bereit";
    }

    // ── Laden ──────────────────────────────────────────────────────────────

    private void laden(Map<String, String> fehlt, String version) throws IOException {
        ExecutorService helfer = Executors.newFixedThreadPool(6);
        try {
            List<Future<?>> alle = new ArrayList<>();
            for (Map.Entry<String, String> e : fehlt.entrySet()) {
                alle.add(
                    helfer.submit(() -> {
                        byte[] daten = holen(e.getValue() + "?stand=" + version);
                        // Webseite noch nicht ganz umgestellt oder Übertragung gestört: beim nächsten Mal
                        if (!pruefsumme(daten).equals(e.getKey())) throw new IOException("passt nicht zum Stand: " + e.getValue());
                        schreiben(new File(inhalt, e.getKey()), daten);
                        return null;
                    })
                );
            }
            for (Future<?> f : alle) f.get();
        } catch (ExecutionException e) {
            throw new IOException(e.getCause());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException(e);
        } finally {
            helfer.shutdownNow();
        }
    }

    private byte[] holen(String pfad) throws IOException {
        HttpURLConnection v = (HttpURLConnection) new URL(adresse + pfad).openConnection();
        v.setConnectTimeout(8000);
        v.setReadTimeout(20000);
        v.setUseCaches(false);
        try {
            if (v.getResponseCode() != 200) throw new IOException("HTTP " + v.getResponseCode() + ": " + pfad);
            try (InputStream in = v.getInputStream()) {
                return alles(in);
            }
        } finally {
            v.disconnect();
        }
    }

    /** Prüfsumme wie in Git: SHA-1 über „blob <Länge>\0“ und den Inhalt. */
    static String pruefsumme(byte[] daten) throws IOException {
        try {
            MessageDigest d = MessageDigest.getInstance("SHA-1");
            d.update(("blob " + daten.length + "\0").getBytes(StandardCharsets.UTF_8));
            StringBuilder s = new StringBuilder();
            for (byte b : d.digest(daten)) s.append(String.format("%02x", b));
            return s.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    static boolean neuer(String a, String b) {
        String[] x = a.replaceFirst("^v", "").split("\\."), y = b.replaceFirst("^v", "").split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int d = (i < x.length ? Integer.parseInt(x[i]) : 0) - (i < y.length ? Integer.parseInt(y[i]) : 0);
            if (d != 0) return d > 0;
        }
        return false;
    }

    // ── Zustand und Dateien ────────────────────────────────────────────────

    private void aufNaechsten() {
        setzen("vorher", wert("aktiv"));
        setzen("aktiv", wert("naechster"));
        setzen("naechster", "");
        setzen("bestaetigt", false);
        setzen("versuche", 0);
    }

    private void zurueck() {
        setzen("gesperrt", wert("aktiv"));
        setzen("aktiv", wert("vorher"));
        setzen("vorher", "");
        setzen("bestaetigt", true);
        setzen("versuche", 0);
    }

    /** null, wenn die Karte oder eine ihrer Dateien fehlt. */
    private Map<String, String> karteLesen(String version) {
        Map<String, String> k = new HashMap<>();
        if (version.isEmpty()) return k;
        File f = new File(karten, version + ".json");
        if (!f.isFile()) return null;
        JSONObject o = lesen(f);
        for (Iterator<String> i = o.keys(); i.hasNext();) {
            String pfad = i.next(), id = o.optString(pfad);
            if (!new File(inhalt, id).isFile()) return null;
            k.put(pfad, id);
        }
        return k;
    }

    private Map<String, String> karteOderLeer(String version) {
        Map<String, String> k = karteLesen(version);
        if (k != null) return k;
        setzen("aktiv", "");
        return new HashMap<>();
    }

    /** Alles weg, was kein Stand mehr braucht. */
    private synchronized void aufraeumen() {
        Set<String> bleibt = new HashSet<>();
        for (String v : new String[] { wert("aktiv"), wert("naechster"), wert("vorher") }) {
            if (v.isEmpty()) continue;
            Map<String, String> k = karteLesen(v);
            bleibt.add(v + ".json");
            if (k != null) bleibt.addAll(k.values());
        }
        for (File d : new File[] { inhalt, karten }) {
            File[] alle = d.listFiles();
            if (alle != null) for (File f : alle) if (!bleibt.contains(f.getName())) f.delete();
        }
    }

    private String wert(String name) {
        return zustand.optString(name);
    }

    private void setzen(String name, Object wert) {
        try {
            zustand.put(name, wert);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void sichern() {
        try {
            schreiben(zustandDatei, zustand.toString().getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            // Speicher voll: der Stand gilt für diesen Start, beim nächsten zählt der alte Zustand
        }
    }

    private static JSONObject lesen(File f) {
        try (InputStream in = new FileInputStream(f)) {
            return new JSONObject(new String(alles(in), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return new JSONObject();
        }
    }

    /** Erst daneben schreiben, dann umbenennen: nie eine halbe Datei. */
    private static void schreiben(File ziel, byte[] daten) throws IOException {
        ziel.getParentFile().mkdirs();
        File neu = new File(ziel.getPath() + ".neu");
        try (FileOutputStream out = new FileOutputStream(neu)) {
            out.write(daten);
            out.getFD().sync();
        }
        if (!neu.renameTo(ziel)) {
            ziel.delete();
            if (!neu.renameTo(ziel)) throw new IOException("Umbenennen: " + ziel);
        }
    }

    static byte[] alles(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0;) out.write(b, 0, n);
        return out.toByteArray();
    }

    private static void loeschen(File f) {
        File[] alle = f.listFiles();
        if (alle != null) for (File k : alle) loeschen(k);
        f.delete();
    }
}
