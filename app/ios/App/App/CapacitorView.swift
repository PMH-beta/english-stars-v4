import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        VonduViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class VonduViewController: CAPBridgeViewController {
    override func router() -> Router {
        StandRouter()
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StandPlugin())
        bridge?.registerPluginInstance(AppleAnmeldenPlugin())
    }
}
