import Foundation
import Capacitor
import WebKit

/**
 Keep in step with RemoteShellPolicy.java and src/native/remote-ui.ts.
 iOS injects the Capacitor bridge into every main frame. This policy is what
 stops any other origin from being loaded, and therefore from calling the bridge.
 */
enum RemoteShellRules {
    enum Decision {
        case allow
        case block
        case defer
    }

    static func originKey(_ raw: String?) -> String? {
        guard let raw, !raw.isEmpty, !raw.contains("@"), !raw.contains("\\"),
              let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              var host = url.host?.lowercased() else {
            return nil
        }
        if url.user != nil || url.password != nil { return nil }
        if !["http", "https", "capacitor", "beacon"].contains(scheme) { return nil }
        if host.hasPrefix("["), host.hasSuffix("]") {
            host = String(host.dropFirst().dropLast())
        }
        let hostPart = host.contains(":") ? "[\(host)]" : host
        if let port = url.port {
            if (scheme == "http" && port == 80) || (scheme == "https" && port == 443) {
                return "\(scheme)://\(hostPart)"
            }
            return "\(scheme)://\(hostPart):\(port)"
        }
        return "\(scheme)://\(hostPart)"
    }

    static func pairedHttp(_ raw: String?) -> String? {
        guard let key = originKey(raw), key.hasPrefix("http://") || key.hasPrefix("https://") else {
            return nil
        }
        return key
    }

    static func isShell(_ key: String) -> Bool {
        return ["https://localhost", "http://localhost", "capacitor://localhost", "beacon://localhost"].contains(key)
    }

    static func navigation(url raw: String?, paired: String?, local: String?) -> Decision {
        guard let raw, !raw.isEmpty, !raw.contains("@"), !raw.contains("\\"),
              let url = URL(string: raw),
              let scheme = url.scheme?.lowercased() else {
            return .block
        }
        if scheme == "data" || scheme == "blob" { return .defer }
        if url.user != nil || url.password != nil { return .block }
        guard let key = originKey(raw) else { return .block }
        if isShell(key) || (local != nil && key == originKey(local)) { return .allow }
        if let paired, key == paired {
            if paired.hasPrefix("https://") { return .allow }
            return .block
        }
        if scheme == "http" { return .block }
        if scheme == "https" { return .defer }
        return .block
    }
}

/**
 Loads one paired https Beacon origin inside the WebView, or returns to the
 bundled shell. An http pairing, and cleartext for any other host, is refused.
 */
@objc(RemoteShellPlugin)
public class RemoteShellPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RemoteShellPlugin"
    public let jsName = "RemoteShell"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadBundled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeLoadFailure", returnType: CAPPluginReturnPromise)
    ]

    private var pairedOrigin: String?
    private var loadFailed = false

    @objc func prepare(_ call: CAPPluginCall) {
        guard let origin = RemoteShellRules.pairedHttp(call.getString("origin")),
              origin.hasPrefix("https://") else {
            call.reject("remote UI requires https")
            return
        }
        pairedOrigin = origin
        // WKUserScript has no origin filter, so the bridge script is already
        // in every main frame. Refusing other navigations is the boundary.
        call.resolve(["injected": true])
    }

    @objc func load(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"),
              let url = URL(string: urlString),
              RemoteShellRules.navigation(url: urlString, paired: pairedOrigin, local: bridge?.config.localURL.absoluteString) == .allow,
              pairedOrigin != nil else {
            call.reject("url is not the paired Beacon origin")
            return
        }
        DispatchQueue.main.async { [weak self] in
            _ = self?.webView?.load(URLRequest(url: url))
        }
        call.resolve()
    }

    @objc func loadBundled(_ call: CAPPluginCall) {
        guard let url = bridge?.config.localURL else {
            call.reject("bundled UI is unavailable")
            return
        }
        DispatchQueue.main.async { [weak self] in
            _ = self?.webView?.load(URLRequest(url: url))
        }
        call.resolve()
    }

    @objc func consumeLoadFailure(_ call: CAPPluginCall) {
        let failed = loadFailed
        loadFailed = false
        call.resolve(["failed": failed])
    }

    @objc override public func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        let raw = navigationAction.request.url?.absoluteString
        let local = bridge?.config.localURL.absoluteString
        switch RemoteShellRules.navigation(url: raw, paired: pairedOrigin, local: local) {
        case .allow:
            return NSNumber(value: false)
        case .block:
            return NSNumber(value: true)
        case .defer:
            return nil
        }
    }
}
