import CryptoKit
import Foundation

/// Hält die App auf dem Stand der Web-App, ohne neue Installation.
///
/// Gegenstück zu Stand.java, gleicher Ablauf: Im Paket liegt ein vollständiger Stand. Auf der Webseite
/// steht app/stand.json (app/stand.mjs) mit Versionsnummer und Git-Prüfsumme je Datei. Ist sie neuer,
/// werden nur die Dateien geladen, die sich vom Paket unterscheiden; die übrigen kommen weiter aus dem Paket.
///
/// Geladen wird nach inhalt/<Prüfsumme>, die Zuordnung Pfad → Prüfsumme steht in karten/<Version>.json.
/// Gilt erst nach wechseln(), also nie mitten im Spiel. Meldet sich ein neuer Stand nicht mit
/// bestaetigen(), geht es zurück zum vorigen, und dieser Stand wird nicht noch einmal genommen.
///
/// Bewusst nur mit Foundation, damit der Ablauf ohne App prüfbar ist (app/probe/StandProbe.swift).
final class Stand: @unchecked Sendable {

    struct Fehler: LocalizedError {
        let errorDescription: String?
        init(_ text: String) { errorDescription = text }
    }

    private static let versuche = 2

    private let inhalt: URL, karten: URL, zustandDatei: URL
    private let adresse: String
    private let huelle: Int
    private let paketVersion: String
    private let paketDateien: [String: String]
    private let schloss = NSRecursiveLock()
    private var zustand: [String: Any]
    private var karte: [String: String] = [:]

    /// - Parameters:
    ///   - ordner: eigener Ordner für nachgeladene Dateien
    ///   - adresse: Webadresse der App mit / am Ende
    ///   - huelle: Nummer der eingebauten iPhone-Funktionen (app/package.json)
    ///   - paketKennung: ändert sich mit jedem neuen Paket; dann zählt wieder das Paket
    ///   - paket: app/stand.json aus dem Paket
    init(ordner: URL, adresse: String, huelle: Int, paketKennung: String, paket: [String: Any]) {
        inhalt = ordner.appendingPathComponent("inhalt", isDirectory: true)
        karten = ordner.appendingPathComponent("karten", isDirectory: true)
        zustandDatei = ordner.appendingPathComponent("zustand.json")
        self.adresse = adresse
        self.huelle = huelle
        paketVersion = paket["version"] as? String ?? ""
        paketDateien = paket["dateien"] as? [String: String] ?? [:]
        zustand = Stand.lesen(zustandDatei)
        let platte = FileManager.default
        if zustand["paket"] as? String != paketKennung {
            try? platte.removeItem(at: ordner)
            zustand = ["paket": paketKennung]
        }
        try? platte.createDirectory(at: inhalt, withIntermediateDirectories: true)
        try? platte.createDirectory(at: karten, withIntermediateDirectories: true)
        // Lässt sich jederzeit neu laden, gehört also nicht ins iCloud-Backup (Vorgabe von Apple).
        var o = ordner, w = URLResourceValues()
        w.isExcludedFromBackup = true
        try? o.setResourceValues(w)
    }

    /// Einmal je Start, bevor die Seite lädt.
    func starten() {
        schloss.withLock {
            if !wert("naechster").isEmpty {
                aufNaechsten()
            } else if !bestaetigt {
                let n = (zustand["versuche"] as? Int ?? 0) + 1
                zustand["versuche"] = n
                if n >= Stand.versuche { zurueck() }
            }
            karte = karteOderLeer(wert("aktiv"))
            sichern()
        }
    }

    /// Nachgeladene Datei zu einem Pfad wie „src/main.js“, sonst nil: dann gilt das Paket.
    func datei(_ pfad: String) -> URL? {
        schloss.withLock { karte[pfad].map { inhalt.appendingPathComponent($0) } }
    }

    var version: String {
        schloss.withLock { wert("aktiv").isEmpty ? paketVersion : wert("aktiv") }
    }

    var bestaetigt: Bool {
        schloss.withLock { wert("aktiv").isEmpty || zustand["bestaetigt"] as? Bool ?? true }
    }

    /// Der neue Stand ist sauber gestartet.
    func bestaetigen() {
        schloss.withLock {
            if bestaetigt { return }
            zustand["bestaetigt"] = true
            zustand["versuche"] = 0
            zustand["vorher"] = ""
            sichern()
            aufraeumen()
        }
    }

    /// Fertig geladenen Stand übernehmen. Danach muss die Seite neu laden.
    func wechseln() -> Bool {
        schloss.withLock {
            if wert("naechster").isEmpty { return false }
            aufNaechsten()
            if karteLesen(wert("aktiv")) == nil { zurueck() }
            karte = karteOderLeer(wert("aktiv"))
            sichern()
            return true
        }
    }

    /// Hat sich der neue Stand nicht gemeldet, zurück zum vorigen. Danach muss die Seite neu laden.
    func zurueckWennStumm() -> Bool {
        schloss.withLock {
            if bestaetigt { return false }
            zurueck()
            karte = karteOderLeer(wert("aktiv"))
            sichern()
            return true
        }
    }

    /// Fragt die Webseite und lädt einen neueren Stand. Antwort: „aktuell“, „bereit“ (geladen, wechseln()
    /// übernimmt ihn), „store“ (braucht neue iPhone-Funktionen, also ein neues Paket) oder „gesperrt“.
    func pruefen() async throws -> String {
        let roh = try await holen("app/stand.json", "t=\(Int(Date().timeIntervalSince1970 * 1000))")
        guard let neu = try JSONSerialization.jsonObject(with: roh) as? [String: Any],
              let version = neu["version"] as? String,
              version.range(of: #"\Av\d+\.\d+\.\d+\z"#, options: .regularExpression) != nil,
              let dateien = neu["dateien"] as? [String: String]
        else { throw Fehler("stand.json ist unlesbar") }
        let schonKlar = schloss.withLock { () -> String? in
            if !Stand.neuer(version, self.version) { return "aktuell" }
            if version == wert("gesperrt") { return "gesperrt" }
            if neu["huelle"] as? Int ?? 1 > huelle { return "store" }
            return version == wert("naechster") ? "bereit" : nil
        }
        if let schonKlar { return schonKlar }

        var anders: [String: String] = [:], fehlt: [String: String] = [:]
        for (pfad, id) in dateien {
            guard id.range(of: #"\A[0-9a-f]{40}\z"#, options: .regularExpression) != nil else { throw Fehler("Prüfsumme: \(pfad)") }
            if id == paketDateien[pfad] { continue }
            anders[pfad] = id
            if !Stand.gibtEs(inhalt.appendingPathComponent(id)) { fehlt[id] = pfad }
        }
        try await laden(fehlt, version)
        let liste = try JSONSerialization.data(withJSONObject: anders)
        try schloss.withLock {
            try liste.write(to: karten.appendingPathComponent(version + ".json"), options: .atomic)
            zustand["naechster"] = version
            sichern()
            aufraeumen()
        }
        return "bereit"
    }

    // MARK: - Laden

    private func laden(_ fehlt: [String: String], _ version: String) async throws {
        var rest = Array(fehlt)
        try await withThrowingTaskGroup(of: Void.self) { gruppe in
            for _ in 0..<min(6, rest.count) {
                let (id, pfad) = rest.removeLast()
                gruppe.addTask { try await self.ladenEine(id, pfad, version) }
            }
            while try await gruppe.next() != nil {
                guard let (id, pfad) = rest.popLast() else { continue }
                gruppe.addTask { try await self.ladenEine(id, pfad, version) }
            }
        }
    }

    private func ladenEine(_ id: String, _ pfad: String, _ version: String) async throws {
        let daten = try await holen(pfad, "stand=" + version)
        // Webseite noch nicht ganz umgestellt oder Übertragung gestört: beim nächsten Mal
        guard Stand.pruefsumme(daten) == id else { throw Fehler("passt nicht zum Stand: \(pfad)") }
        try daten.write(to: inhalt.appendingPathComponent(id), options: .atomic)
    }

    private static let netz: URLSession = {
        let k = URLSessionConfiguration.ephemeral
        k.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        k.timeoutIntervalForRequest = 20
        return URLSession(configuration: k)
    }()

    private func holen(_ pfad: String, _ frage: String) async throws -> Data {
        guard let p = pfad.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: adresse + p + "?" + frage) else { throw Fehler("Adresse: \(pfad)") }
        let (daten, antwort) = try await Stand.netz.data(from: url)
        let code = (antwort as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw Fehler("HTTP \(code): \(pfad)") }
        return daten
    }

    /// Prüfsumme wie in Git: SHA-1 über „blob <Länge>\0“ und den Inhalt.
    static func pruefsumme(_ daten: Data) -> String {
        var d = Insecure.SHA1()
        d.update(data: Data("blob \(daten.count)\0".utf8))
        d.update(data: daten)
        return d.finalize().map { String(format: "%02x", $0) }.joined()
    }

    static func neuer(_ a: String, _ b: String) -> Bool {
        let teile = { (v: String) in v.drop { $0 == "v" }.split(separator: ".").map { Int($0) ?? 0 } }
        return teile(b).lexicographicallyPrecedes(teile(a))
    }

    // MARK: - Zustand und Dateien

    private func aufNaechsten() {
        zustand["vorher"] = wert("aktiv")
        zustand["aktiv"] = wert("naechster")
        zustand["naechster"] = ""
        zustand["bestaetigt"] = false
        zustand["versuche"] = 0
    }

    private func zurueck() {
        zustand["gesperrt"] = wert("aktiv")
        zustand["aktiv"] = wert("vorher")
        zustand["vorher"] = ""
        zustand["bestaetigt"] = true
        zustand["versuche"] = 0
    }

    /// nil, wenn die Karte oder eine ihrer Dateien fehlt.
    private func karteLesen(_ version: String) -> [String: String]? {
        if version.isEmpty { return [:] }
        let datei = karten.appendingPathComponent(version + ".json")
        guard Stand.gibtEs(datei), let k = Stand.lesen(datei) as? [String: String] else { return nil }
        return k.values.allSatisfy { Stand.gibtEs(inhalt.appendingPathComponent($0)) } ? k : nil
    }

    private func karteOderLeer(_ version: String) -> [String: String] {
        if let k = karteLesen(version) { return k }
        zustand["aktiv"] = ""
        zustand["bestaetigt"] = true
        return [:]
    }

    /// Alles weg, was kein Stand mehr braucht.
    private func aufraeumen() {
        var bleibt = Set<String>()
        for v in [wert("aktiv"), wert("naechster"), wert("vorher")] where !v.isEmpty {
            bleibt.insert(v + ".json")
            bleibt.formUnion((karteLesen(v) ?? [:]).values)
        }
        let platte = FileManager.default
        for ordner in [inhalt, karten] {
            for f in (try? platte.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil)) ?? []
            where !bleibt.contains(f.lastPathComponent) {
                try? platte.removeItem(at: f)
            }
        }
    }

    private func wert(_ name: String) -> String { zustand[name] as? String ?? "" }

    /// Klappt es nicht (Speicher voll), gilt der Stand für diesen Start; beim nächsten zählt der alte Zustand.
    private func sichern() {
        guard let daten = try? JSONSerialization.data(withJSONObject: zustand) else { return }
        try? daten.write(to: zustandDatei, options: .atomic)
    }

    private static func lesen(_ datei: URL) -> [String: Any] {
        guard let daten = try? Data(contentsOf: datei) else { return [:] }
        return (try? JSONSerialization.jsonObject(with: daten)) as? [String: Any] ?? [:]
    }

    private static func gibtEs(_ datei: URL) -> Bool { FileManager.default.fileExists(atPath: datei.path) }
}
