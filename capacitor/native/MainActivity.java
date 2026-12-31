package com.tsenayrode.winemanager;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;

import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Activité principale de Wine Manager (Capacitor).
 *
 * 1) Bouton retour du téléphone : il demande d’abord à l’application web de refermer la
 *    fenêtre superposée ouverte (window.wmRetour, défini dans app.js). S’il n’y en a pas,
 *    le comportement Android par défaut s’applique (sortie de l’application).
 * 2) Mise à jour de l’APK depuis les Paramètres : l’objet JavaScript window.WMUpdate
 *    (interface « WMUpdate ») télécharge la nouvelle APK dans le cache en arrière-plan,
 *    signale sa progression à window.wmMajApkEtat, puis ouvre l’écran d’installation
 *    d’Android (FileProvider, autorisation REQUEST_INSTALL_PACKAGES). Les données de
 *    l’application sont conservées puisque le package et la clé de signature ne changent pas.
 * Fichier installé par scripts/apply-android.js.
 */
public class MainActivity extends BridgeActivity {

    private static final String JS_RETOUR =
        "(function(){try{return !!(window.wmRetour&&window.wmRetour());}catch(e){return false;}})()";
    private static final String JS_ETAT = "window.wmMajApkEtat && window.wmMajApkEtat(%s);";

    // Vrai pendant le téléchargement d’une mise à jour (évite deux téléchargements simultanés).
    private volatile boolean majEnCours = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().addJavascriptInterface(new MajApk(), "WMUpdate");
            }
        } catch (Exception ignored) {}
    }

    /** Au retour dans l’application (reprise) : l’application web revérifie discrètement les mises à jour. */
    @Override
    public void onResume() {
        super.onResume();
        try {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript("window.wmVerifierMaj && window.wmVerifierMaj();", null);
            }
        } catch (Exception ignored) {}
    }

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

    /** Envoie un état de la mise à jour à l’application web : window.wmMajApkEtat({...}). */
    private void envoyerEtat(JSONObject etat) {
        try {
            if (bridge == null || bridge.getWebView() == null) return;
            final String js = String.format(JS_ETAT, etat.toString());
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        bridge.getWebView().evaluateJavascript(js, null);
                    } catch (Exception ignored) {}
                }
            });
        } catch (Exception ignored) {}
    }

    private void envoyerErreur(String code, String detail) {
        try {
            JSONObject o = new JSONObject();
            o.put("etat", "erreur");
            o.put("code", code == null ? "inconnu" : code);
            if (detail != null) o.put("detail", detail);
            envoyerEtat(o);
        } catch (Exception ignored) {}
    }

    /** Version nettoyée pour un nom de fichier sûr (lettres, chiffres, point, tiret, souligné). */
    private static String nomVersion(String version) {
        String v = version == null ? "" : version.replaceAll("[^A-Za-z0-9._-]", "");
        return v.length() == 0 ? "maj" : v;
    }

    /** Fichier local de l’APK pour une version donnée, dans le cache (getCacheDir()/maj/). */
    private File fichierApk(String version) {
        return new File(new File(getCacheDir(), "maj"), "WineManager-" + nomVersion(version) + ".apk");
    }

    /** Vrai si le fichier est une APK plausible : taille suffisante et en-tête ZIP PK\x03\x04. */
    private static boolean apkValide(File apk) {
        try {
            if (apk == null || !apk.isFile() || apk.length() < 50000) return false;
            java.io.FileInputStream fis = new java.io.FileInputStream(apk);
            try {
                byte[] tete = new byte[4];
                int n = fis.read(tete);
                return n == 4 && tete[0] == 'P' && tete[1] == 'K' && tete[2] == 3 && tete[3] == 4;
            } finally {
                try { fis.close(); } catch (Exception ignored) {}
            }
        } catch (Exception e) {
            return false;
        }
    }

    /** Pont JavaScript window.WMUpdate : app.js appelle window.WMUpdate.installer(url, version). */
    public class MajApk {
        @JavascriptInterface
        public void installer(final String url, final String version) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                envoyerErreur("adresse", null);
                return;
            }
            if (majEnCours) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("etat", "attente");
                    envoyerEtat(o);
                } catch (Exception ignored) {}
                return;
            }
            // APK déjà téléchargée et valide (ex. après avoir accordé l’autorisation d’installation) :
            // on rouvre directement l’écran d’installation sans re-télécharger.
            try {
                final File deja = fichierApk(version);
                if (apkValide(deja) && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls())) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            lancerInstallation(deja);
                        }
                    });
                    return;
                }
            } catch (Exception ignored) {}
            majEnCours = true;
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    telecharger(url, version);
                }
            }, "wm-maj-apk");
            t.start();
        }
    }

    /** Télécharge l’APK dans le cache (getCacheDir()/maj/) puis demande l’installation. */
    private void telecharger(String url, String version) {
        HttpURLConnection cnx = null;
        InputStream in = null;
        FileOutputStream fos = null;
        File cible = null;
        boolean terminee = false;
        try {
            File dossier = new File(getCacheDir(), "maj");
            if (!dossier.exists() && !dossier.mkdirs()) {
                envoyerErreur("dossier", null);
                return;
            }
            // Une seule APK téléchargée à la fois : on efface les anciennes.
            File[] anciens = dossier.listFiles();
            if (anciens != null) {
                for (File f : anciens) {
                    if (f.isFile()) {
                        if (!f.delete()) {
                            // sans effet : le nouveau fichier portera un autre nom si besoin
                        }
                    }
                }
            }
            final File apk = new File(dossier, "WineManager-" + nomVersion(version) + ".apk");
            cible = apk;

            URL u = new URL(url);
            cnx = (HttpURLConnection) u.openConnection();
            cnx.setInstanceFollowRedirects(true);
            cnx.setConnectTimeout(20000);
            cnx.setReadTimeout(30000);
            cnx.setRequestProperty("User-Agent", "WineManager-Android");
            cnx.setRequestProperty("Accept", "application/vnd.android.package-archive, */*");
            int code = cnx.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                envoyerErreur("http", "GitHub a repondu " + code);
                return;
            }
            long total = -1;
            try {
                String cl = cnx.getHeaderField("Content-Length");
                if (cl != null) total = Long.parseLong(cl.trim());
            } catch (Exception ignored) {}
            if (total <= 0) total = cnx.getContentLength();

            in = cnx.getInputStream();
            fos = new FileOutputStream(apk);
            byte[] tampon = new byte[65536];
            long recu = 0;
            int dernierPct = -1;
            int n;
            while ((n = in.read(tampon)) > 0) {
                fos.write(tampon, 0, n);
                recu += n;
                if (total > 0) {
                    int pct = (int) (recu * 100 / total);
                    if (pct > 100) pct = 100;
                    if (pct != dernierPct) {
                        dernierPct = pct;
                        JSONObject o = new JSONObject();
                        o.put("etat", "telechargement");
                        o.put("pct", pct);
                        o.put("recu", recu);
                        o.put("total", total);
                        envoyerEtat(o);
                    }
                }
            }
            fos.flush();
            fos.close();
            fos = null;
            in.close();
            in = null;
            cnx.disconnect();
            cnx = null;
            // Intégrité : taille minimale, total annoncé respecté, en-tête ZIP d’une APK.
            if (recu < 50000 || (total > 0 && recu != total) || !apkValide(apk)) {
                apk.delete();
                envoyerErreur("incomplet", null);
                return;
            }
            terminee = true;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    lancerInstallation(apk);
                }
            });
        } catch (Exception e) {
            // Supprime le fichier partiel pour ne jamais proposer une APK tronquée.
            if (cible != null && !terminee) {
                try { cible.delete(); } catch (Exception ignored) {}
            }
            String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            envoyerErreur("telechargement", msg);
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) {}
            try { if (fos != null) fos.close(); } catch (Exception ignored) {}
            if (cnx != null) { try { cnx.disconnect(); } catch (Exception ignored) {} }
            majEnCours = false;
        }
    }

    /** Ouvre l’écran d’installation Android pour l’APK téléchargée (ou demande l’autorisation). */
    private void lancerInstallation(File apk) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                JSONObject o = new JSONObject();
                o.put("etat", "permission");
                envoyerEtat(o);
                Intent reglages = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                reglages.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(reglages);
                return;
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            JSONObject o = new JSONObject();
            o.put("etat", "installation");
            envoyerEtat(o);
            startActivity(i);
        } catch (Exception e) {
            envoyerErreur("installation", e.getMessage());
        }
    }
}
