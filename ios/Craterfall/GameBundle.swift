import Foundation
import WebKit

/// Serves the bundled game from the app itself, so it runs fully offline.
final class GameBundle: NSObject, WKURLSchemeHandler {
    static let scheme = "craterfall"
    static let start = URL(string: "\(scheme)://app/ios.html")!

    /// The only pages the game may open, and only in the browser.
    static let pages: [String: URL] = [
        "privacy": URL(string: "https://craterfall.tido.site/privacy")!,
        "support": URL(string: "https://craterfall.tido.site/support")!,
    ]

    let root: URL

    init(root: URL) {
        self.root = root.standardizedFileURL
    }

    func file(for url: URL) -> URL? {
        let path = url.path.isEmpty || url.path == "/" ? "ios.html" : String(url.path.dropFirst())
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { return nil }
        return file
    }

    static func mime(for file: URL) -> String {
        switch file.pathExtension.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "woff2": return "font/woff2"
        case "json": return "application/json"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let file = file(for: url), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let headers = [
            "Content-Type": Self.mime(for: file),
            "Content-Length": String(data.count),
            "Access-Control-Allow-Origin": "*",
        ]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
