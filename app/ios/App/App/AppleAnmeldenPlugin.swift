import AuthenticationServices
import Capacitor

/// „Mit Apple anmelden“. Gibt nur das Anmelde-Zeichen von Apple zurück, damit meldet
/// src/modules/auth.js bei Supabase an. Den Namen fragen wir nicht ab, die App braucht ihn nicht.
@objc(AppleAnmeldenPlugin)
public class AppleAnmeldenPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleAnmeldenPlugin"
    public let jsName = "AppleAnmelden"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "anmelden", returnType: CAPPluginReturnPromise)
    ]

    private var offen: CAPPluginCall?

    @objc func anmelden(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.offen?.reject("abgelöst", "abgebrochen")
            self.offen = call
            let anfrage = ASAuthorizationAppleIDProvider().createRequest()
            anfrage.requestedScopes = [.email]
            anfrage.nonce = call.getString("nonce")
            let fenster = ASAuthorizationController(authorizationRequests: [anfrage])
            fenster.delegate = self
            fenster.presentationContextProvider = self
            fenster.performRequests()
        }
    }
}

extension AppleAnmeldenPlugin: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        let zeichen = (authorization.credential as? ASAuthorizationAppleIDCredential)?.identityToken
        if let zeichen, let text = String(data: zeichen, encoding: .utf8) {
            offen?.resolve(["token": text])
        } else {
            offen?.reject("Apple hat kein Anmelde-Zeichen geschickt")
        }
        offen = nil
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let abbruch = (error as? ASAuthorizationError)?.code == .canceled
        offen?.reject(error.localizedDescription, abbruch ? "abgebrochen" : nil, error)
        offen = nil
    }
}
