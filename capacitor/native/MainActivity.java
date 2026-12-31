package com.tsenayrode.winemanager;

import android.webkit.ValueCallback;

import com.getcapacitor.BridgeActivity;

/**
 * Activité principale de Wine Manager (Capacitor).
 *
 * Bouton retour du téléphone : il demande d’abord à l’application web de refermer la
 * fenêtre superposée ouverte (window.wmRetour, défini dans app.js). S’il n’y en a pas,
 * le comportement Android par défaut s’applique (sortie de l’application).
 * Fichier installé par scripts/apply-android.js.
 */
public class MainActivity extends BridgeActivity {

    private static final String JS_RETOUR =
        "(function(){try{return !!(window.wmRetour&&window.wmRetour());}catch(e){return false;}})()";

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (bridge == null || bridge.getWebView() == null) {
            super.onBackPressed();
            return;
        }
        bridge.getWebView().evaluateJavascript(JS_RETOUR, new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (!"true".equals(value)) {
                    MainActivity.super.onBackPressed();
                }
            }
        });
    }
}
