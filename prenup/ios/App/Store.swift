import StoreKit
import UIKit

/// Apple in-app purchase. Four one-time (consumable) products, set up in App Store Connect with the same
/// names as in Google Play:
///   prenup_agreement ($19.99), postnup_agreement ($22.99): the paperwork
///   prenup_vault_addon ($19.99), postnup_vault_addon ($22.99): the document vault, offered after the paperwork
/// A purchase is finished only after the page has saved it, so a payment is never lost if the app closes mid-way.
@MainActor
final class Store {
    enum Status: String { case ok, canceled, pending, failed, unavailable }

    static let productFor = [
        "prenup": "prenup_agreement", "postnup": "postnup_agreement",
        "prenup_vaultonly": "prenup_vault_addon", "postnup_vaultonly": "postnup_vault_addon"
    ]
    static let typeFor = Dictionary(uniqueKeysWithValues: productFor.map { ($1, $0) })
    static let tokenPrefix = "apple:"

    /// (type, status, order number, token)
    var onPurchase: (String, Status, String, String) -> Void = { _, _, _, _ in }
    var onPrices: ([String: String]) -> Void = { _ in }
    /// The products aren't set up yet and this is a test copy: let the page show its practice payment.
    var onPractice: (String) -> Void = { _ in }

    var products: [String: Product] = [:]
    /// Asks Apple for the products. Tests replace it to act as if there are none.
    var find: ([String]) async throws -> [Product] = { try await Product.products(for: $0) }
    private var updates: Task<Void, Never>?
    private var buying = false

    func start() {
        // Payments approved later (Ask to Buy, bank checks) arrive here.
        updates = Task { [weak self] in
            for await result in Transaction.updates { self?.deliver(result) }
        }
        Task { await load() }
        // A sale can start or end while the app is in the background: ask Apple for the prices again.
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { await self?.load() }
        }
    }

    deinit { updates?.cancel() }

    func load() async {
        guard let found = try? await find(Array(Self.productFor.values)), !found.isEmpty else { return }
        for p in found { products[p.id] = p }
        sendPrices()
    }

    /// {"prenup": "$19.99", ...} in the buyer's own currency.
    func sendPrices() {
        var prices: [String: String] = [:]
        for (id, p) in products { if let type = Self.typeFor[id] { prices[type] = p.displayPrice } }
        if !prices.isEmpty { onPrices(prices) }
    }

    func buy(_ type: String) async {
        guard let id = Self.productFor[type], !buying else { return }
        buying = true
        defer { buying = false }
        if products[id] == nil { await load() }
        guard let product = products[id] else {
            if await Self.isTestCopy() { onPractice(type) } else { onPurchase(type, .unavailable, "", "") }
            return
        }
        do {
            switch try await product.purchase() {
            case .success(let result): deliver(result)
            case .userCancelled: onPurchase(type, .canceled, "", "")
            case .pending: onPurchase(type, .pending, "", "")
            @unknown default: onPurchase(type, .failed, "", "")
            }
        } catch {
            onPurchase(type, .failed, "", "")
        }
    }

    /// Payments that went through but weren't handed to the page yet (app closed mid-payment).
    func deliverUnfinished() async {
        for await result in Transaction.unfinished { deliver(result) }
    }

    /// The page has saved the purchase.
    func finish(_ token: String) async {
        for await result in Transaction.unfinished {
            if case .verified(let t) = result, Self.token(t) == token { await t.finish() }
        }
    }

    private func deliver(_ result: VerificationResult<Transaction>) {
        guard let type = Self.typeFor[result.unsafePayloadValue.productID] else { return }
        guard case .verified(let t) = result else { return onPurchase(type, .failed, "", "") }
        if t.revocationDate != nil { Task { await t.finish() }; return }   // refunded: nothing to hand over
        onPurchase(type, .ok, String(t.id), Self.token(t))
    }

    private static func token(_ t: Transaction) -> String { tokenPrefix + String(t.id) }

    /// True for TestFlight and development copies. Never true for the version people get from the App Store,
    /// so the practice payment can't give the agreement away there.
    static func isTestCopy() async -> Bool {
        #if DEBUG
        return true
        #else
        guard case .verified(let app)? = try? await AppTransaction.shared else { return false }
        return app.environment != .production
        #endif
    }
}
