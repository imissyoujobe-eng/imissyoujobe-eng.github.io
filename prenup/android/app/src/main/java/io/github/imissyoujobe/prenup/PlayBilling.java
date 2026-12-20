package io.github.imissyoujobe.prenup;

import android.app.Activity;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Google Play payment. Four one-time products, set up in Play Console:
 *   prenup_agreement  ($19.99)          postnup_agreement ($22.99)         (the paperwork)
 *   prenup_vault_addon ($19.99)         postnup_vault_addon ($22.99)       (secure document vault, a separate
 *                                                                           purchase offered after the paperwork)
 * A purchase is "consumed" only after the page has saved it (finish(token)), so a couple can buy another
 * agreement later and a payment is never lost if the app closes mid-way.
 * Results go to the page through window.onNativePurchase(type, status, orderId, token) and
 * window.onNativePrices({prenup: "$19.99", postnup: "$22.99"}).
 */
class PlayBilling {
    static final String PRENUP = "prenup_agreement", POSTNUP = "postnup_agreement";
    static final String PRENUP_ADDON = "prenup_vault_addon", POSTNUP_ADDON = "postnup_vault_addon";
    static final String[] ALL = {PRENUP, POSTNUP, PRENUP_ADDON, POSTNUP_ADDON};

    interface Js { void run(String script); }

    private final Activity activity;
    private final Js js;
    private final BillingClient client;
    private final Map<String, ProductDetails> products = new HashMap<>();
    private String pendingType;

    PlayBilling(Activity activity, Js js) {
        this.activity = activity;
        this.js = js;
        client = BillingClient.newBuilder(activity)
                .setListener(this::onPurchasesUpdated)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
                loadProducts();
            }

            @Override
            public void onBillingServiceDisconnected() { }
        });
    }

    /** Page name -> Play product: "prenup", "postnup", "prenup_vaultonly", "postnup_vaultonly". */
    static String productFor(String type) {
        if ("postnup_vaultonly".equals(type)) return POSTNUP_ADDON;
        if ("prenup_vaultonly".equals(type)) return PRENUP_ADDON;
        return "postnup".equals(type) ? POSTNUP : PRENUP;
    }
    static String typeFor(String product) {
        if (POSTNUP_ADDON.equals(product)) return "postnup_vaultonly";
        if (PRENUP_ADDON.equals(product)) return "prenup_vaultonly";
        return POSTNUP.equals(product) ? "postnup" : "prenup";
    }

    private void loadProducts() {
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        for (String id : ALL) {
            list.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id).setProductType(BillingClient.ProductType.INAPP).build());
        }
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(list).build(),
                (r, result) -> {
                    if (r.getResponseCode() != BillingClient.BillingResponseCode.OK || result == null) return;
                    synchronized (products) {
                        for (ProductDetails d : result.getProductDetailsList()) products.put(d.getProductId(), d);
                    }
                    send("window.onNativePrices && window.onNativePrices(" + pricesJson() + ")");
                });
    }

    /** {"prenup":"$19.99","postnup":"$22.99"}, in the buyer's own currency. Empty until Play answers. */
    String pricesJson() {
        JSONObject o = new JSONObject();
        synchronized (products) {
            for (ProductDetails d : products.values()) {
                ProductDetails.OneTimePurchaseOfferDetails offer = d.getOneTimePurchaseOfferDetails();
                if (offer == null) continue;
                try { o.put(typeFor(d.getProductId()), offer.getFormattedPrice()); } catch (Exception ignored) { }
            }
        }
        return o.toString();
    }

    void buy(String type) {
        ProductDetails d;
        synchronized (products) { d = products.get(productFor(type)); }
        if (d == null) { result(type, "unavailable", ""); loadProducts(); return; }
        pendingType = type;
        BillingFlowParams params = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(
                        BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).build()))
                .build();
        BillingResult r = client.launchBillingFlow(activity, params);
        if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) result(type, "unavailable", "");
    }

    private void onPurchasesUpdated(BillingResult r, List<Purchase> purchases) {
        int code = r.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) handle(p);
        } else if (code == BillingClient.BillingResponseCode.USER_CANCELED) {
            result(pendingType, "canceled", "");
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            deliverUnfinished();   // paid earlier but never finished: hand it over now
        } else {
            result(pendingType, "failed", "");
        }
    }

    /** Purchases that were paid but not yet handed to the page (app closed mid-payment, or a pending payment cleared). */
    void deliverUnfinished() {
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                (r, list) -> { if (r.getResponseCode() == BillingClient.BillingResponseCode.OK) for (Purchase p : list) handle(p); });
    }

    private void handle(Purchase p) {
        String type = p.getProducts().isEmpty() ? pendingType : typeFor(p.getProducts().get(0));
        if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) { result(type, "pending", ""); return; }
        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) return;
        // The page unlocks the agreement, saves it, then calls finish(token).
        result(type, "ok", p.getOrderId() == null ? "" : p.getOrderId(), p.getPurchaseToken());
    }

    /** Called by the page once it has saved the purchase: consume it so it can be bought again for another agreement. */
    void finish(String token) {
        if (token == null || token.isEmpty()) return;
        client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build(), (cr, t) -> { });
    }

    private void result(String type, String status, String orderId) { result(type, status, orderId, ""); }

    private void result(String type, String status, String orderId, String token) {
        send("window.onNativePurchase && window.onNativePurchase(" + JSONObject.quote(type == null ? "" : type) + ","
                + JSONObject.quote(status) + "," + JSONObject.quote(orderId) + "," + JSONObject.quote(token) + ")");
    }

    private void send(String script) { activity.runOnUiThread(() -> js.run(script)); }

    void close() { client.endConnection(); }
}
