import Capacitor
import UIKit

/// Verbindet Stand (neue Stände ohne Installation) mit der Seite. Gegenseite: src/modules/pwa.js.
@objc(StandPlugin)
public class StandPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StandPlugin"
    public let jsName = "Stand"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pruefen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bestaetigen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "wechseln", returnType: CAPPluginReturnPromise)
    ]

    /// So lange darf ein neuer Stand bis zum ersten Lebenszeichen brauchen.
    private static let geduld = 30.0

    private static var web: String {
        #if DEBUG
        // Nur für die Probe im Simulator (app/probe): ein eigener Server statt der echten Webseite
        if let probe = ProcessInfo.processInfo.environment["VONDU_WEB"] { return probe }
        #endif
        return "https://pmh-beta.github.io/english-stars-v4/"
    }

    /// Entsteht beim ersten Zugriff (StandRouter), also bevor die Seite lädt, und nur einmal je Start.
    static let stand: Stand? = {
        guard let datei = Bundle.main.url(forResource: "stand", withExtension: "json", subdirectory: "public/app"),
              let roh = try? Data(contentsOf: datei),
              let paket = try? JSONSerialization.jsonObject(with: roh) as? [String: Any],
              let ablage = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        else {
            CAPLog.print("⚡️  Stand: Es gilt der Stand aus dem Paket")
            return nil
        }
        let nummer = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""
        let s = Stand(
            ordner: ablage.appendingPathComponent("stand", isDirectory: true),
            adresse: web,
            // Das Paket entsteht aus demselben Stand wie seine stand.json: Ihre Nummer ist die eingebaute.
            huelle: paket["huelle"] as? Int ?? 1,
            paketKennung: nummer + "-" + Stand.pruefsumme(roh),
            paket: paket
        )
        s.starten()
        return s
    }()

    private var stummPruefen: DispatchWorkItem?

    override public func load() {
        let post = NotificationCenter.default
        post.addObserver(self, selector: #selector(uhrStellen), name: UIApplication.didBecomeActiveNotification, object: nil)
        post.addObserver(self, selector: #selector(uhrAus), name: UIApplication.willResignActiveNotification, object: nil)
        uhrStellen()
    }

    deinit { NotificationCenter.default.removeObserver(self) }

    @objc private func uhrAus() {
        stummPruefen?.cancel()
        stummPruefen = nil
    }

    @objc private func uhrStellen() {
        uhrAus()
        guard let stand = StandPlugin.stand, !stand.bestaetigt else { return }
        let w = DispatchWorkItem { [weak self] in
            guard stand.zurueckWennStumm() else { return }
            CAPLog.print("⚡️  Stand: Neuer Stand meldet sich nicht, zurück zu \(stand.version)")
            self?.neuLaden()
        }
        stummPruefen = w
        DispatchQueue.main.asyncAfter(deadline: .now() + StandPlugin.geduld, execute: w)
    }

    private func neuLaden() {
        _ = bridge?.webView?.reloadFromOrigin()
    }

    @objc func pruefen(_ call: CAPPluginCall) {
        guard let stand = StandPlugin.stand else {
            call.reject("nicht verfügbar")
            return
        }
        Task {
            do {
                let status = try await stand.pruefen()
                call.resolve(["status": status])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func bestaetigen(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.uhrAus()
            StandPlugin.stand?.bestaetigen()
            call.resolve()
        }
    }

    @objc func wechseln(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let neu = StandPlugin.stand?.wechseln() ?? false
            call.resolve()
            guard neu else { return }
            self.uhrStellen()
            self.neuLaden()
        }
    }
}

/// Sagt Capacitor zu jeder Anfrage, welche Datei gilt: die nachgeladene oder die aus dem Paket.
struct StandRouter: Router {
    var basePath = ""

    func route(for path: String) -> String {
        let pfad = (path as NSString).pathExtension.isEmpty ? "index.html" : String(path.drop { $0 == "/" })
        return StandPlugin.stand?.datei(pfad)?.path ?? basePath + "/" + pfad
    }
}
