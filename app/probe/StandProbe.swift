// Prüft Stand.swift ohne App: swiftc Stand.swift StandProbe.swift -o probe && ./probe
// Baut einen kleinen Webserver aus python3, der einen Ordner ausliefert.
import Foundation

@main
struct Probe {
    static var gut = 0, rot = 0
    static let platte = FileManager.default
    static let web = platte.temporaryDirectory.appendingPathComponent("web-\(UUID().uuidString)")
    static let ordner = platte.temporaryDirectory.appendingPathComponent("stand-\(UUID().uuidString)")
    static var seite: [String: Data] = [:]

    static func ok(_ t: String, _ b: Bool, _ w: Any = "") {
        if b { gut += 1 } else { rot += 1 }
        print((b ? "  ok     " : "  FEHLER ") + t + (b ? "" : " -> \(w)"))
    }
    static func liste(_ v: String, _ huelle: Int = 1) -> [String: Any] {
        ["version": v, "huelle": huelle, "dateien": seite.mapValues { Stand.pruefsumme($0) }]
    }
    static func lege(_ pfad: String, _ daten: Data) {
        let z = web.appendingPathComponent(pfad)
        try! platte.createDirectory(at: z.deletingLastPathComponent(), withIntermediateDirectories: true)
        try! daten.write(to: z)
    }
    static func online(_ v: String, _ huelle: Int = 1) {
        for (p, d) in seite { lege(p, d) }
        lege("app/stand.json", try! JSONSerialization.data(withJSONObject: liste(v, huelle)))
    }
    static func lies(_ s: Stand, _ p: String) -> String {
        s.datei(p).map { (try? String(contentsOf: $0, encoding: .utf8)) ?? "weg" } ?? "paket"
    }
    static func pruefe(_ s: Stand) async -> String {
        do { return try await s.pruefen() } catch { return "Fehler: \(error.localizedDescription)" }
    }
    static func anzahl(_ o: String) -> Int { ((try? platte.contentsOfDirectory(atPath: ordner.appendingPathComponent(o).path)) ?? []).count }

    static func main() async {
        let port = Int.random(in: 20000..<40000), server = Process()
        try! platte.createDirectory(at: web, withIntermediateDirectories: true)
        server.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        server.arguments = ["python3", "-m", "http.server", "\(port)", "--bind", "127.0.0.1", "--directory", web.path]
        server.standardError = FileHandle.nullDevice; server.standardOutput = FileHandle.nullDevice
        try! server.run()
        defer { server.terminate() }
        let adr = "http://127.0.0.1:\(port)/"
        for _ in 0..<50 { if (try? await URLSession.shared.data(from: URL(string: adr)!)) != nil { break }; try? await Task.sleep(nanoseconds: 200_000_000) }

        seite = ["index.html": Data("seite1".utf8), "src/a.js": Data("a1".utf8), "src/b.js": Data("b1".utf8), "bild groß.png": Data(count: 200_000)]
        let paket = liste("v4.0.9"); online("v4.0.9")
        func neu(_ kennung: String = "inst1") -> Stand { let s = Stand(ordner: ordner, adresse: adr, huelle: 1, paketKennung: kennung, paket: paket); s.starten(); return s }
        ok("Prüfsumme wie Git", Stand.pruefsumme(Data("hello\n".utf8)) == "ce013625030ba8dba906f756967f9e9ca394464a")
        var s = neu(), r = await pruefe(s)
        ok("frisch: Paket gilt", lies(s, "src/a.js") == "paket" && s.bestaetigt); ok("gleicher Stand: aktuell", r == "aktuell", r)
        seite["src/a.js"] = Data("a2".utf8); seite["neu ä.js"] = Data("neu".utf8); online("v4.0.10"); r = await pruefe(s)
        ok("neuer Stand (10 nach 9): bereit", r == "bereit", r); ok("nur Geändertes geladen", anzahl("inhalt") == 2, anzahl("inhalt")); ok("gilt noch nicht", lies(s, "src/a.js") == "paket")
        r = await pruefe(s); ok("nochmal prüfen: weiter bereit", r == "bereit", r)
        ok("wechseln", s.wechseln() && lies(s, "src/a.js") == "a2" && lies(s, "neu ä.js") == "neu" && lies(s, "src/b.js") == "paket" && s.version == "v4.0.10", s.version); ok("wartet auf Lebenszeichen", !s.bestaetigt); s.bestaetigen()
        s = neu(); ok("nach Neustart weiter neuer Stand", lies(s, "src/a.js") == "a2" && s.bestaetigt)
        seite["src/b.js"] = Data("b3 kaputt".utf8); online("v4.0.11"); r = await pruefe(s); ok("nächster Stand", r == "bereit", r)
        s = neu(); ok("gilt beim nächsten Start", s.version == "v4.0.11" && lies(s, "src/b.js") == "b3 kaputt", s.version)
        s = neu(); ok("einmal ohne Lebenszeichen: noch ein Versuch", s.version == "v4.0.11", s.version)
        s = neu(); ok("zweimal: zurück zum vorigen", s.version == "v4.0.10" && lies(s, "src/b.js") == "paket" && lies(s, "src/a.js") == "a2" && s.bestaetigt, s.version)
        r = await pruefe(s); ok("kaputter Stand kommt nicht wieder", r == "gesperrt", r)
        seite["src/b.js"] = Data("b4".utf8); online("v4.0.12"); r = await pruefe(s); _ = s.wechseln(); ok("reparierter Stand kommt", s.version == "v4.0.12" && lies(s, "src/b.js") == "b4", r)
        ok("stumm: sofort zurück", s.zurueckWennStumm() && s.version == "v4.0.10" && lies(s, "src/a.js") == "a2", s.version); ok("bestätigt: Uhr tut nichts", !s.zurueckWennStumm())
        seite["src/a.js"] = Data("a13".utf8); online("v4.0.13"); lege("src/a.js", Data("noch alt".utf8)); r = await pruefe(s)
        ok("Webseite halb umgestellt: abgelehnt", r.hasPrefix("Fehler") && s.version == "v4.0.10" && !s.wechseln(), r); online("v4.0.13"); r = await pruefe(s); ok("danach klappt es", r == "bereit", r); _ = s.wechseln(); s.bestaetigen()
        ok("Altes aufgeräumt", anzahl("inhalt") == 3 && anzahl("karten") == 1, "\(anzahl("inhalt"))/\(anzahl("karten"))")
        online("v4.0.14", 2); r = await pruefe(s); ok("braucht neue App-Funktionen: Store", r == "store", r); online("v4.0.5"); r = await pruefe(s); ok("älterer Stand: nie zurückstufen", r == "aktuell", r)
        lege("app/stand.json", Data("<html>Fehlerseite</html>".utf8)); r = await pruefe(s); ok("Unsinn statt Liste: bleibt", r.hasPrefix("Fehler") && s.version == "v4.0.13", r)
        lege("app/stand.json", Data(#"{"version":"v9.0.0/../x","dateien":{}}"#.utf8)); r = await pruefe(s); ok("Versionsname mit Pfad: abgelehnt", r.hasPrefix("Fehler"), r)
        try? platte.removeItem(at: web.appendingPathComponent("app/stand.json")); r = await pruefe(s); ok("Webseite weg: bleibt", r.hasPrefix("Fehler"), r)
        ok("Pfad nach außen: Paket", s.datei("../../zustand.json") == nil)
        let eine = try! platte.contentsOfDirectory(at: ordner.appendingPathComponent("inhalt"), includingPropertiesForKeys: nil)[0]; try! platte.removeItem(at: eine)
        s = neu(); ok("Datei verschwunden: Paket gilt", s.version == "v4.0.9" && lies(s, "src/a.js") == "paket", s.version)
        online("v4.0.15"); r = await pruefe(s); _ = s.wechseln(); s.bestaetigen(); s = neu("inst2"); ok("neues Paket: Paket gilt", s.version == "v4.0.9" && anzahl("inhalt") == 0, s.version)
        print("\(gut) ok, \(rot) Fehler")
        server.terminate()
        exit(rot == 0 ? 0 : 1)
    }
}
