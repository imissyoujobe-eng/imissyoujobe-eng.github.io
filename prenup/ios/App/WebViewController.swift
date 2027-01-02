import StoreKit
import UIKit
import WebKit

/// Prenuptials Now!: the question flow and PDF maker in a web view, with the iPhone doing the ID reading, voice typing,
/// payments, saving, printing and sharing. The page reaches these through window.PrenupApp (bridge.js).
final class WebViewController: UIViewController {
    private(set) var web: WKWebView!
    let store = Store()
    private let bottomStrip = UIView()
    private var watching: [NSKeyValueObservation] = []
    private var savingFolder: URL?
    private let appStoreID = (Bundle.main.object(forInfoDictionaryKey: "AppStoreID") as? String) ?? ""

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Brand")
        makeWebView()
        connectStore()
        web.load(URLRequest(url: SiteFiles.home))
    }

    private func makeWebView() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(SiteFiles(), forURLScheme: SiteFiles.scheme)
        config.allowsInlineMediaPlayback = true             // live camera view inside the page
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "PrenupApp"
        let link = MessageLink(self)
        config.userContentController.add(link, name: "prenup")
        config.userContentController.addScriptMessageHandler(link, contentWorld: .page, name: "barcode")
        if let url = Bundle.main.url(forResource: "bridge", withExtension: "js"), let js = try? String(contentsOf: url, encoding: .utf8) {
            let id = appStoreID.filter(\.isNumber)
            config.userContentController.addUserScript(WKUserScript(source: js.replacingOccurrences(of: "__STORE_ID__", with: id),
                                                                    injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.allowsLinkPreview = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif

        for v in [bottomStrip, web!] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor), web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            // iPhone Duo has its camera and clock at the side of the outer screen, so the sides count too.
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor), web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            bottomStrip.topAnchor.constraint(equalTo: safe.bottomAnchor), bottomStrip.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bottomStrip.leadingAnchor.constraint(equalTo: view.leadingAnchor), bottomStrip.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
        // The strip behind the clock follows the look they picked (light, dark, fire); the one at the bottom matches the page.
        watching = [
            web.observe(\.themeColor) { [weak self] web, _ in if let c = web.themeColor { self?.view.backgroundColor = c } },
            web.observe(\.underPageBackgroundColor, options: .initial) { [weak self] web, _ in self?.bottomStrip.backgroundColor = web.underPageBackgroundColor }
        ]
        // Swipe from the left edge = Back, like other iPhone apps.
        let swipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swipedBack))
        swipe.edges = .left
        web.addGestureRecognizer(swipe)
    }

    @objc private func swipedBack(_ g: UIScreenEdgePanGestureRecognizer) {
        if g.state == .recognized { call("prenupBack") }
    }

    /// Calls window.<function>(args) in the page, if it's there.
    func call(_ function: String, _ args: [Any?] = []) {
        web.callAsyncJavaScript("if (window[fn]) window[fn](...args)", arguments: ["fn": function, "args": args.map { $0 ?? NSNull() }],
                                in: nil, in: .page, completionHandler: nil)
    }

    // MARK: payment

    private func connectStore() {
        store.onPurchase = { [weak self] type, status, order, token in self?.call("onNativePurchase", [type, status.rawValue, order, token]) }
        store.onPractice = { [weak self] type in self?.call("prenupPracticePay", [type]) }
        store.onPrices = { [weak self] prices in
            self?.web.callAsyncJavaScript("window.PrenupApp.setPrices(p)", arguments: ["p": prices], in: nil, in: .page, completionHandler: nil)
        }
        store.start()
    }

    // MARK: messages from the page

    func handle(_ name: String, _ args: [Any]) {
        func arg(_ i: Int) -> String { i < args.count ? (args[i] as? String) ?? "" : "" }
        func data(_ i: Int) -> Data? { Data(base64Encoded: arg(i), options: .ignoreUnknownCharacters) }
        switch name {
        case "buy": Task { await store.buy(arg(0)) }
        case "finishPurchase": Task { await store.finish(arg(0)) }
        case "checkPurchases": Task { store.sendPrices(); await store.deliverUnfinished() }
        case "share": share([arg(0)]) { _ in }
        case "shareFile": shareFile(data(0), name: arg(1), text: arg(3))
        case "saveFile": save(data(0), name: arg(1))
        case "printPdf": printPDF(data(0), name: arg(1))
        case "rate": rate()
        case "copy": UIPasteboard.general.string = arg(0)
        case "listen": listen(field: arg(0), spanish: arg(1).hasPrefix("es"))
        case "readText":
            let image = data(0)
            Task {
                var text: String?
                if let image { text = await IDReader.text(in: image) }
                call("onNativeText", [text])
            }
        default: break
        }
    }

    // MARK: save, print, share

    /// A file in its own temporary folder, so the person sees a clean file name. Deleted once it's been handed over.
    private func temporaryFile(_ data: Data?, name: String) -> URL? {
        guard let data else { return nil }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._- ")
        var safe = String(String.UnicodeScalarView(name.unicodeScalars.map { allowed.contains($0) ? $0 : "_" }))
        if safe.isEmpty || safe.hasPrefix(".") { safe = "agreement.pdf" }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(safe)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file, options: .completeFileProtection)
            return file
        } catch { return nil }
    }

    private func save(_ data: Data?, name: String) {
        guard let file = temporaryFile(data, name: name) else { return call("onNativeSaved", [false]) }
        savingFolder = file.deletingLastPathComponent()
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        picker.delegate = self
        present(picker, animated: true)
    }

    private func saved(_ ok: Bool) {
        if let folder = savingFolder { try? FileManager.default.removeItem(at: folder) }
        savingFolder = nil
        call("onNativeSaved", [ok])
    }

    private func shareFile(_ data: Data?, name: String, text: String) {
        guard let file = temporaryFile(data, name: name) else { return call("onNativeShared", [false]) }
        share(text.isEmpty ? [file] : [file, text]) { [weak self] ok in
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
            self?.call("onNativeShared", [ok])
        }
    }

    /// done(true) only when they really sent it somewhere, not when they closed the share screen.
    private func share(_ items: [Any], done: @escaping (Bool) -> Void) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { activity, completed, _, _ in
            if completed || activity == nil { done(completed) }   // a canceled app goes back to the share screen
        }
        sheet.popoverPresentationController?.sourceView = view
        present(sheet, animated: true)
    }

    private func printPDF(_ data: Data?, name: String) {
        guard let data, UIPrintInteractionController.isPrintingAvailable, UIPrintInteractionController.canPrint(data) else {
            return call("onNativePrinted", [false])
        }
        let printer = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = name
        info.outputType = .general
        printer.printInfo = info
        printer.printingItem = data
        let shown = printer.present(animated: true) { [weak self] _, completed, _ in self?.call("onNativePrinted", [completed]) }
        if !shown { call("onNativePrinted", [false]) }
    }

    // MARK: rate, voice

    private func rate() {
        if let url = URL(string: "https://apps.apple.com/app/id\(appStoreID)?action=write-review"), !appStoreID.isEmpty {
            UIApplication.shared.open(url)
        } else if let scene = view.window?.windowScene {
            SKStoreReviewController.requestReview(in: scene)
        }
    }

    private func listen(field: String, spanish: Bool) {
        Task {
            guard await SpeechSheet.allowed() else { return askForMicrophone(spanish) }
            guard presentedViewController == nil else { return }
            present(SpeechSheet(spanish: spanish) { [weak self] text in self?.call("onNativeSpeech", [field, text]) }, animated: true)
        }
    }

    private func askForMicrophone(_ es: Bool) {
        let alert = UIAlertController(title: es ? "El micrófono está bloqueado" : "The microphone is blocked",
                                      message: es ? "Para hablar en lugar de escribir, permita el micrófono y el reconocimiento de voz en Configuración."
                                                  : "To talk instead of typing, allow the microphone and speech recognition in Settings.",
                                      preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: es ? "Ahora no" : "Not now", style: .cancel))
        alert.addAction(UIAlertAction(title: es ? "Abrir Configuración" : "Open Settings", style: .default) { _ in
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        })
        present(alert, animated: true)
    }
}

extension WebViewController: UIDocumentPickerDelegate {
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { saved(!urls.isEmpty) }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { saved(false) }
}

extension WebViewController: WKNavigationDelegate, WKUIDelegate {
    /// The app's own pages stay here. Links to the outside (privacy policy, terms, email) open in Safari or Mail.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if SiteFiles.isOurs(action.request.url) { return decisionHandler(.allow) }
        openOutside(action.request.url)
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        openOutside(action.request.url)
        return nil
    }

    private func openOutside(_ url: URL?) {
        guard let url, ["https", "mailto", "tel"].contains(url.scheme ?? "") else { return }
        UIApplication.shared.open(url)
    }

    /// iOS asks the person for the camera itself; this only skips the web view's second question.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(type == .camera && origin.protocol == SiteFiles.scheme && origin.host == SiteFiles.host ? .grant : .deny)
    }

    /// iOS closed the page to free memory: open it again. Answers are saved as they're typed.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.load(URLRequest(url: SiteFiles.home))
    }
}

/// Passes the page's messages on without keeping the view controller alive.
private final class MessageLink: NSObject, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private weak var app: WebViewController?
    init(_ app: WebViewController) { self.app = app }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, SiteFiles.isOurs(message.frameInfo.request.url),
              let body = message.body as? [String: Any], let name = body["name"] as? String else { return }
        app?.handle(name, body["args"] as? [Any] ?? [])
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let b64 = message.body as? String, let image = Data(base64Encoded: b64) else { return replyHandler(nil, nil) }
        Task { @MainActor in replyHandler(await IDReader.barcode(in: image), nil) }
    }
}
