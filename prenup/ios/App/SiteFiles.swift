import UniformTypeIdentifiers
import WebKit

/// Serves the web app from the copy built into the app (the www folder), so it works with no internet.
/// Only the document vault is reached over the internet.
final class SiteFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "prenupapp"
    static let host = "localhost"
    static let home = URL(string: "\(scheme)://\(host)/index.html")!

    static func isOurs(_ url: URL?) -> Bool { url?.scheme == scheme && url?.host == host }

    private let root = Bundle.main.bundleURL.appendingPathComponent("www", isDirectory: true).standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        let file = root.appendingPathComponent(path).standardizedFileURL
        let data = file.path.hasPrefix(root.path + "/") ? try? Data(contentsOf: file) : nil
        let type = Self.type(of: file.pathExtension)
        let response = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type, "Content-Length": String(data?.count ?? 0), "Cache-Control": "no-cache"
        ])!
        task.didReceive(response)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private static func type(of ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        default: return UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}
