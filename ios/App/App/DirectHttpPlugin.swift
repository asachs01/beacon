import Capacitor
import Foundation

/**
 Native HTTPS for calendar providers. URLSession does not follow redirects,
 so Authorization is never replayed onto a Location the allowlist has not
 accepted. PROPFIND and REPORT are ordinary URLRequest methods on iOS.
 */
@objc(DirectHttpPlugin)
public class DirectHttpPlugin: CAPPlugin, CAPBridgedPlugin, URLSessionTaskDelegate {
    public let identifier = "DirectHttpPlugin"
    public let jsName = "DirectHttp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise)
    ]

    private let allowed: Set<String> = ["GET", "POST", "PUT", "DELETE", "HEAD", "PATCH", "PROPFIND", "REPORT"]

    public func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    @objc func request(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("url_required")
            return
        }
        guard url.scheme?.lowercased() == "https" else {
            call.reject("https_required")
            return
        }
        let method = (call.getString("method") ?? "GET").uppercased()
        guard allowed.contains(method) else {
            call.reject("method_not_allowed")
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 30
        if let headers = call.getObject("headers") {
            for (key, value) in headers {
                if let text = value as? String {
                    request.setValue(text, forHTTPHeaderField: key)
                }
            }
        }
        if let body = call.getString("data"), method != "GET", method != "HEAD", method != "DELETE" {
            request.httpBody = body.data(using: .utf8)
        }

        let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
        let task = session.dataTask(with: request) { data, response, error in
            session.finishTasksAndInvalidate()
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }
            guard let http = response as? HTTPURLResponse else {
                call.reject("direct_http_failed")
                return
            }
            var headers: [String: String] = [:]
            for (key, value) in http.allHeaderFields {
                headers[String(describing: key)] = String(describing: value)
            }
            let payload = data ?? Data()
            let responseType = call.getString("responseType") ?? "text"
            let text = responseType == "base64"
                ? payload.base64EncodedString()
                : (String(data: payload, encoding: .utf8) ?? "")
            call.resolve([
                "status": http.statusCode,
                "headers": headers,
                "data": text,
                "url": http.url?.absoluteString ?? urlString
            ])
        }
        task.resume()
    }
}
