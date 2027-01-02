import StoreKitTest
import WebKit
import XCTest
@testable import PrenupApp

/// Runs the real app in the iPhone simulator and works through it the way a customer would.
/// The vault server is switched off in every test, so nothing is sent to the live one.
@MainActor
final class PrenupTests: XCTestCase {
    private var app: WebViewController!

    override func setUp() async throws {
        continueAfterFailure = false
        let window = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first }.first)
        app = try XCTUnwrap(window.rootViewController as? WebViewController)
        app.dismiss(animated: false)
        try await until("the page loads") { try await self.bool("return typeof cfg !== 'undefined' && !!cfg && !!window.PrenupVault") }
        try await reset(lang: "en")
    }

    // MARK: helpers

    @discardableResult
    private func js(_ code: String, _ args: [String: Any] = [:]) async throws -> Any? {
        try await withCheckedThrowingContinuation { c in
            var answered = false                         // all on the main thread
            DispatchQueue.main.asyncAfter(deadline: .now() + 25) {
                if !answered { answered = true; c.resume(throwing: NSError(domain: "The page didn't answer: " + code.prefix(120), code: 1)) }
            }
            app.web.callAsyncJavaScript(code, arguments: args, in: nil, in: .page) { r in
                guard !answered else { return }
                answered = true
                switch r {
                case .success(let v): c.resume(returning: v is NSNull ? nil : v)
                case .failure(let e): c.resume(throwing: e)
                }
            }
        }
    }
    private func bool(_ code: String) async throws -> Bool { (try await js(code) as? Bool) ?? false }
    private func text(_ code: String) async throws -> String { (try await js(code) as? String) ?? "" }

    private func until(_ what: String, seconds: Double = 30, _ check: () async throws -> Bool) async throws {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if (try? await check()) == true { return }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        XCTFail("Waited \(Int(seconds)) seconds for: \(what)")
    }

    private func reset(lang: String, look: String = "light") async throws {
        try await js("""
          window.VAULT_CONFIG = {};
          await PrenupVault.eraseLocal();
          localStorage.clear(); localStorage.setItem('prenupTheme', look); localStorage.setItem('prenupLang', l);
          theme = look; lang = l; answers = {}; flow = { stage: 'welcome', step: 1, paid: false }; save(); show();
        """, ["l": lang, "look": look])
    }

    private func fill() async throws {
        try await js("""
          Object.assign(answers, { state: 'WA', county: 'King', agreementType: 'prenup', marriageDate: '2027-06-12',
            aName: 'Jordan Sample', aAddress: '100 Main St, Seattle, WA 98101', aIncome: '80000', aAssets: 'Checking account, $5,000', aDebts: 'None',
            bName: 'Riley Example', bAddress: '200 Oak Ave, Seattle, WA 98102', bIncome: '70000', bAssets: 'Car, $9,000', bDebts: 'None',
            premaritalProperty: 'separate', maritalIncome: 'state', appreciation: 'owner', shortMarriage: 'no', debts: 'own', support: 'law', death: 'keep' });
          save();
        """)
    }

    private func picture(_ name: String) async throws {
        try await Task.sleep(nanoseconds: 700_000_000)
        guard let window = app.view.window else { return }
        let png = UIGraphicsImageRenderer(bounds: window.bounds).pngData { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) }
        let shot = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
        if let folder = ProcessInfo.processInfo.environment["SHOTS_DIR"] {
            try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
            try? png.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png"))
        }
    }

    private func license() -> Data {
        let raw = "@\n\u{1e}\rANSI 636045090002DL00410200ZW02410020DLDAQWDL123456789\nDCSSAMPLE\nDACJORDAN\nDADLEE\nDBB01021990\nDBC1\nDAG100 MAIN ST\nDAISEATTLE\nDAJWA\nDAK981010000\nDCGUSA\r"
        let f = CIFilter(name: "CIPDF417BarcodeGenerator")!
        f.setValue(raw.data(using: .isoLatin1)!, forKey: "inputMessage")
        let bars = f.outputImage!.transformed(by: CGAffineTransform(scaleX: 4, y: 4))
        let cg = CIContext().createCGImage(bars, from: bars.extent)!
        let size = CGSize(width: bars.extent.width + 160, height: bars.extent.height + 160)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.9) { c in
            UIColor.white.setFill()
            c.fill(CGRect(origin: .zero, size: size))
            UIImage(cgImage: cg).draw(at: CGPoint(x: 80, y: 80))
        }
    }

    // MARK: tests

    /// The page fills the screen between the clock and the bottom bar, and never sits under the notch.
    func testFitsTheScreen() async throws {
        app.view.layoutIfNeeded()
        let safe = app.view.safeAreaLayoutGuide.layoutFrame
        // The clock and camera are at the top, or at the side on iPhone Duo's outer screen.
        let all = app.view.bounds
        print("FIT: screen \(all.size) safe \(safe) page \(app.web.frame)")
        XCTAssertGreaterThan(max(safe.minY, safe.minX, all.maxX - safe.maxX), 20)
        XCTAssertEqual(app.web.frame, safe)
        for stage in ["welcome", "start", "id", "pay"] {
            try await fill()
            try await js("go(s)", ["s": stage])
            let spill = try await js("return document.documentElement.scrollWidth - innerWidth") as? Int
            XCTAssertEqual(spill, 0, "\(stage) is wider than the screen")
            let sizes = try await text("const r = (q) => { const b = [...document.querySelectorAll(q)].find((x) => x.offsetParent); if (!b) return '-'; const c = b.getBoundingClientRect(); return [c.left, c.top, c.right, c.bottom].map(Math.round).join(' '); }; return `page ${innerWidth}x${innerHeight} header ${r('header')} card ${r('.card,#welcome,#page')} button ${r('button.primary,.btn.primary,#startBtn,#payBtn')}`")
            print("FIT: \(stage) \(sizes)")
        }
    }

    func testPageHasWhatItNeeds() async throws {
        let secure = try await bool("return isSecureContext && !!crypto.subtle && !!navigator.mediaDevices && !!navigator.mediaDevices.getUserMedia")
        XCTAssertTrue(secure, "camera and encryption need a secure page")
        let mode = try await text("return PAY_MODE")
        XCTAssertEqual(mode, "play")
        let stored = try await bool("await PrenupVault.all(); return true")
        XCTAssertTrue(stored)
    }

    func testNoOtherStoreIsMentioned() async throws {
        let found = try await text("""
          const bad = [];
          for (const l of ['en', 'es']) for (const [k, v] of Object.entries(I18N[l])) {
            let s = v; if (typeof v === 'function') { try { s = v('x', 'y', 'z'); } catch (e) { s = ''; } }
            if (/google|play store|android/i.test(JSON.stringify(s))) bad.push(l + '.' + k);
          }
          if (/google|play store|android/i.test(document.body.innerText)) bad.push('page');
          return bad.join(', ');
        """)
        XCTAssertEqual(found, "")
    }

    func testReadsBarcodeOnTheBackOfAnID() async throws {
        let image = license()
        let raw = await IDReader.barcode(in: image)
        XCTAssertNotNil(raw, "Apple's reader didn't read the barcode")
        let name = try await text("""
          const blob = await (await fetch('data:image/jpeg;base64,' + b64)).blob();
          const p = await LicenseScan.decodeImageFile(blob);
          if (!p) return 'nothing read';
          return [p.first, p.last, p.dob, p.street, p.city, p.state, p.zip].join('|');
        """, ["b64": image.base64EncodedString()])
        XCTAssertEqual(name, "Jordan|Sample|1990-01-02|100 Main St|Seattle|WA|98101")
    }
    private func text(_ code: String, _ args: [String: Any]) async throws -> String { (try await js(code, args) as? String) ?? "" }

    func testReadsTheFrontOfAnID() async throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: CGSize(width: 1200, height: 760), format: format).jpegData(withCompressionQuality: 0.9) { c in
            UIColor.white.setFill()
            c.fill(CGRect(x: 0, y: 0, width: 1200, height: 760))
            for (i, line) in ["WASHINGTON", "LN SAMPLE", "FN JORDAN LEE", "DOB 01/02/1990", "100 MAIN ST", "SEATTLE, WA 98101"].enumerated() {
                (line as NSString).draw(at: CGPoint(x: 80, y: 60 + i * 105), withAttributes: [.font: UIFont.systemFont(ofSize: 60, weight: .medium)])
            }
        }
        let got = try await text("""
          const p = LicenseScan.parseFront(await readFrontText(await (await fetch('data:image/jpeg;base64,' + b64)).blob()));
          return p ? [p.first, p.last, p.dob, p.city, p.zip].join('|') : 'nothing read';
        """, ["b64": image.base64EncodedString()])
        XCTAssertEqual(got, "Jordan|Sample|1990-01-02|Seattle|98101")
    }

    /// The real Apple payment code against Xcode's pretend App Store: buy the paperwork, then the vault.
    func testBuysPaperworkThenVault() async throws {
        let session = try SKTestSession(configurationFileNamed: "Products")
        session.resetToDefaultState()
        session.disableDialogs = true
        session.clearTransactions()
        try await fill()
        // Known Apple bug: from the command line Xcode's own test store often doesn't answer
        // (developer.apple.com/forums/thread/826971). Then there are no products, or the real ones from App Store
        // Connect, which need a signed-in Apple test account to buy. Those purchases are checked through TestFlight.
        let found = (try? await Product.products(for: Array(Store.productFor.values))) ?? []
        try XCTSkipIf(found.isEmpty, "Apple's test store has no products here, so the Apple purchase itself was NOT tested")
        for p in found.sorted(by: { $0.id < $1.id }) { print("STORE: \(p.id) \(p.displayPrice) \(p.description)") }
        let prenup = try XCTUnwrap(found.first { $0.id == Store.productFor["prenup"] })
        await app.store.load()
        try await js("go('pay')")
        try await until("Apple's price shows") { try await self.text("return document.querySelector('.bigprice')?.textContent || ''") == prenup.displayPrice }
        try await picture("5-pay")
        try XCTSkipIf(!prenup.description.contains("Xcode"), "Apple's price shows, but the Apple purchase itself was NOT tested")
        try await js("$('payBtn').click()")
        try await until("the paperwork is paid") { try await self.bool("return flow.paid === true && flow.stage === 'offer'") }
        try await picture("6-vault-offer")
        try await js("$('offerYes').click()")
        try await until("the vault is bought") { try await self.bool("return flow.vault === true && !!flow.vaultCode") }
        let token = try await text("return JSON.parse(localStorage.getItem('prenupVaultKeysPending') || '[]').map((k) => k.purchase_token).join()")
        XCTAssertTrue(token.hasPrefix("apple:"), "the vault server needs Apple's purchase number, got: \(token)")
        try await until("both purchases are finished with Apple") {
            var left = 0
            for await _ in Transaction.unfinished { left += 1 }
            return left == 0
        }
    }

    func testCanceledPaymentUnlocksNothing() async throws {
        try await fill()
        try await js("go('pay'); $('payBtn').disabled = true; window.onNativePurchase('prenup', 'canceled', '', '')")
        let locked = try await bool("return !flow.paid && !$('payBtn').disabled && $('payErr').textContent.length > 0")
        XCTAssertTrue(locked)
    }

    /// A paid purchase arriving from Apple's side unlocks the paperwork once, and keeps Apple's number for the vault.
    func testPurchaseFromAppleUnlocks() async throws {
        try await fill()
        try await js("go('pay')")
        app.store.onPurchase("prenup", .ok, "55", "apple:55")
        try await until("the paperwork is paid") { try await self.bool("return flow.paid === true && flow.stage === 'offer'") }
        app.store.onPurchase("prenup_vaultonly", .ok, "56", "apple:56")
        try await until("the vault is bought, with Apple's number") {
            try await self.text("return flow.vault === true && flow.vaultCode ? JSON.parse(localStorage.getItem('prenupVaultKeysPending') || '[]').map((k) => k.purchase_token).join() : ''") == "apple:56"
        }
    }

    /// Pay button -> iPhone -> no products set up yet -> practice payment (test copies only).
    func testPracticePaymentInTestCopies() async throws {
        let (real, had) = (app.store.find, app.store.products)
        defer { app.store.find = real; app.store.products = had }
        app.store.find = { _ in [] }
        app.store.products = [:]
        try await fill()
        try await js("go('pay'); $('payBtn').click()")
        try await until("the practice sheet") { try await self.bool("return !!document.querySelector('.sheetbuy')") }
        try await picture("practice-payment")
        try await js("document.querySelector('.sheetbuy').click()")
        try await until("paid") { try await self.bool("return flow.paid === true") }
    }

    func testMakesThePDFAndOpensSaveAndShare() async throws {
        try await fill()
        let size = try await js("const b = await PrenupPdf.pdfBlob(answers, STATIC.stateRules.WA, { lang: 'en', ...pdfExtras() }); return b.size") as? Int
        XCTAssertGreaterThan(size ?? 0, 5000)
        try await js("window.__r = null; saveFile(new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'prenuptial-agreement.pdf').then(() => { window.__r = 'saved'; }, () => { window.__r = 'not saved'; })")
        try await until("the Save screen") { self.app.presentedViewController is UIDocumentPickerViewController }
        let picker = try XCTUnwrap(app.presentedViewController as? UIDocumentPickerViewController)
        picker.delegate?.documentPickerWasCancelled?(picker)
        app.dismiss(animated: false)
        try await until("the page hears it wasn't saved") { try await self.text("return window.__r || ''") == "not saved" }
        try await js("flow.paid = true; flow.vaultOffer1Seen = flow.vaultOfferSeen = true; go('done'); sendCopy('en')")
        try await until("the Share screen") { self.app.presentedViewController is UIActivityViewController }
        app.dismiss(animated: false)
    }

    /// Apple doesn't allow typing a code to unlock something: buying the vault opens it, with no code box anywhere.
    func testVaultOpensWithoutACode() async throws {
        let hidden = try await bool("return $('returnBtn').classList.contains('hidden')")
        XCTAssertTrue(hidden)
        try await fill()
        try await js("flow.paid = true; flow.paidAt = '2027-01-01'; go('offer')")
        app.store.onPurchase("prenup_vaultonly", .ok, "56", "apple:56")
        try await until("the vault is bought") { try await self.bool("return flow.vault === true && !!flow.vaultCode") }
        try await picture("vault-ready")
        try await js("$('codeOk').click(); $('codeNext').click(); flow.codeEndOk = true; go('done')")
        let noBox = try await bool("return !!$('vSave') && !$('vCode')")
        XCTAssertTrue(noBox, "the vault form must not ask for a code")
        try await js("$('vDobA').value = '1990-01-02'; $('vDobB').value = '1991-03-04'; $('vEither').checked = true; $('vAgree').checked = true; $('vSave').click()")
        try await until("the vault details are saved") { try await self.bool("return !!(flow.vaultInfo && flow.vaultInfo.agreed && flow.vaultInfo.codeOk)") }
        let found = try await text("""
          const bad = [];
          for (const l of ['en', 'es']) for (const [k, v] of Object.entries(I18N[l])) {
            if (['returnLink', 'returnText', 'vaultCodeIn', 'vaultCodeHint', 'vaultBadCode'].includes(k)) continue; // only on screens iPhone never shows
            let s = v; if (typeof v === 'function') { try { s = v('x', 'y', 'z'); } catch (e) { s = ''; } }
            if (/vault code|código de (la )?bóveda/i.test(JSON.stringify(s))) bad.push(l + '.' + k);
          }
          return bad.join(', ');
        """)
        XCTAssertEqual(found, "")
    }

    /// The app shows Apple's price, also during a sale, and no typed-in price before Apple has answered.
    func testShowsTheStoresPrice() async throws {
        try await fill()
        try await js("onNativePrices({}); go('pay')")
        let none = try await bool("return !/\\$\\s?\\d/.test(document.querySelector('header').textContent + $('welcome').textContent + document.querySelector('#page .nav').textContent) && !document.querySelector('.bigprice')")
        XCTAssertTrue(none, "a price shows before the store has given one")
        try await js("onNativePrices({ prenup: '$9.99', postnup: '$12.99', prenup_vaultonly: '$8.99', postnup_vaultonly: '$11.99' })")
        let pay = try await text("return $('page').textContent")
        XCTAssertTrue(pay.contains("$9.99"))
        XCTAssertFalse(pay.contains("19.99"))
        try await js("flow.paid = true; go('offer')")
        let offer = try await text("return $('page').textContent")
        XCTAssertTrue(offer.contains("$8.99"))
        XCTAssertFalse(offer.contains("19.99"))
    }

    /// Every step has a skip button. Skipping them all still makes the agreement, with blanks to fill in by hand.
    func testSkipsEveryStep() async throws {
        try await js("Object.assign(answers, { state: 'WA', agreementType: 'prenup' }); save(); go('start')")
        try await picture("skip-state")
        try await js("$('skip').click()")
        let noCounty = try await bool("return flow.stage === 'start' && flow.startStep === 1 && !answers.county")
        XCTAssertTrue(noCounty)
        try await js("go('id'); $('idNext').click(); $('idNext').click()")
        let atPay = try await text("return flow.stage")
        XCTAssertEqual(atPay, "pay")
        try await js("flow.paid = true; flow.vaultOffer1Seen = flow.vaultOfferSeen = true; go('q', firstQ() + 1)")
        try await picture("skip-question")
        try await js("go('q', firstQ()); for (let i = 0; i < 20 && flow.stage === 'q'; i++) $('skip').click()")
        let ready = try await bool("return flow.stage === 'done' && !!$('blankNote') && !$('sgStart')")
        XCTAssertTrue(ready, "skipping everything should reach the finished agreement, with signing on paper")
        let size = try await js("const b = await PrenupPdf.pdfBlob(answers, STATIC.stateRules.WA, { lang: 'en', ...pdfExtras() }); return b.size") as? Int
        XCTAssertGreaterThan(size ?? 0, 5000)
        try await picture("skip-done")
    }

    func testBackGoesBack() async throws {
        try await js("go('id')")
        app.call("prenupBack")
        try await until("the earlier page") { try await self.text("return flow.stage") == "start" }
    }

    func testPictures() async throws {
        try await picture("1-welcome")
        try await js("go('start')")
        try await picture("2-state")
        try await fill()
        try await js("go('id')")
        try await picture("3-id")
        try await js("flow.paid = true; flow.vaultOffer1Seen = flow.vaultOfferSeen = true; go('q', cfg.questions.length - 3)")
        try await picture("7-questions")
        try await js("go('done')")
        try await picture("8-done")
        try await reset(lang: "es", look: "dark")
        try await picture("es-dark-welcome")
        try await reset(lang: "en", look: "fire")
        try await picture("fire-welcome")
    }
}
