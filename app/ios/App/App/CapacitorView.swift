import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        VonduViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class VonduViewController: CAPBridgeViewController {
    private var ladend: NSKeyValueObservation?

    override func router() -> Router {
        StandRouter()
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StandPlugin())
        bridge?.registerPluginInstance(AppleAnmeldenPlugin())
        startbildHalten()
    }

    /// Lässt das Startbild stehen, bis die Seite da ist. Sonst wäre dazwischen kurz nur die leere Farbe zu sehen.
    private func startbildHalten() {
        guard let seite = bridge?.webView else { return }
        let bild = UIImageView(image: UIImage(named: "Splash"))
        bild.contentMode = .center
        bild.backgroundColor = UIColor(red: 201 / 255, green: 184 / 255, blue: 1, alpha: 1)
        bild.translatesAutoresizingMaskIntoConstraints = false
        seite.addSubview(bild)
        NSLayoutConstraint.activate([
            bild.topAnchor.constraint(equalTo: seite.topAnchor), bild.bottomAnchor.constraint(equalTo: seite.bottomAnchor),
            bild.leadingAnchor.constraint(equalTo: seite.leadingAnchor), bild.trailingAnchor.constraint(equalTo: seite.trailingAnchor)
        ])
        let weg = { [weak self, weak bild] in
            self?.ladend = nil
            UIView.animate(withDuration: 0.15, animations: { bild?.alpha = 0 }, completion: { _ in bild?.removeFromSuperview() })
        }
        ladend = seite.observe(\.isLoading, options: [.new]) { _, neu in
            if neu.newValue == false { DispatchQueue.main.async(execute: weg) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6, execute: weg)   // falls etwas hängt
    }
}
