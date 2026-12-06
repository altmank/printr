package tools.printr.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Self-update for the Android app (JS side: app/web/src/platform/updates-android.ts).
 *
 * fetchText: GET a URL natively (GitHub's release redirects have no CORS headers, so the WebView can't fetch them).
 * download: APK into cache/updates, sha256 checked, package name and signing key checked against the installed app
 *   (Android refuses an update signed with another key; checking first gives a clear error instead of "App not installed").
 * install: hands the APK to the system installer via the FileProvider; Android shows its own confirm screen.
 * canInstall / openInstallSettings: the per-app "Install unknown apps" permission (Android 8+).
 *
 * Rejection codes: network, verify-failed, permission-denied, io (same as UpdateErrorCode).
 */
@CapacitorPlugin(name = "PrintrUpdate")
public class PrintrUpdatePlugin extends Plugin {
    private static final String APK_MIME = "application/vnd.android.package-archive";
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private File updatesDir() {
        File d = new File(getContext().getCacheDir(), "updates");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "PrintR-Android");
        return c;
    }

    @PluginMethod
    public void fetchText(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("url required", "io"); return; }
        io.execute(() -> {
            HttpURLConnection c = null;
            try {
                c = open(url);
                int status = c.getResponseCode();
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] b = new byte[16384];
                    for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
                    in.close();
                }
                JSObject r = new JSObject();
                r.put("status", status);
                r.put("text", new String(buf.toByteArray(), StandardCharsets.UTF_8));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), "network", e);
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", canInstall());
        call.resolve(r);
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent i = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()))
                : new Intent(Settings.ACTION_SECURITY_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "io", e);
        }
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        String name = call.getString("name", "update");
        if (url == null || sha256 == null) { call.reject("url and sha256 required", "io"); return; }
        io.execute(() -> {
            File dir = updatesDir();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
                f.delete();
            File part = new File(dir, safe(name) + ".part");
            File apk = new File(dir, safe(name) + ".apk");
            HttpURLConnection c = null;
            String digest;
            try {
                c = open(url);
                int status = c.getResponseCode();
                if (status >= 400) throw new java.io.IOException("HTTP " + status);
                long total = c.getContentLengthLong();
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long received = 0, lastEmit = 0;
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                    byte[] b = new byte[65536];
                    for (int n; (n = in.read(b)) > 0; ) {
                        out.write(b, 0, n);
                        md.update(b, 0, n);
                        received += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 100) { lastEmit = now; progress(received, total); }
                    }
                }
                progress(received, total);
                digest = hex(md.digest());
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                call.reject(String.valueOf(e.getMessage()), "network", e);
                return;
            } finally {
                if (c != null) c.disconnect();
            }
            if (!digest.equalsIgnoreCase(sha256)) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                call.reject("sha256 mismatch: got " + digest, "verify-failed");
                return;
            }
            if (!part.renameTo(apk)) { call.reject("could not rename download", "io"); return; }
            String bad = checkSigner(apk);
            if (bad != null) {
                //noinspection ResultOfMethodCallIgnored
                apk.delete();
                call.reject(bad, "verify-failed");
                return;
            }
            JSObject r = new JSObject();
            r.put("path", apk.getAbsolutePath());
            call.resolve(r);
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null) { call.reject("path required", "io"); return; }
        if (!canInstall()) { call.reject("install unknown apps is not allowed for PrintR", "permission-denied"); return; }
        try {
            Context ctx = getContext();
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", new File(path));
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, APK_MIME);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "io", e);
        }
    }

    private void progress(long received, long total) {
        JSObject p = new JSObject();
        p.put("received", received);
        p.put("total", total > 0 ? total : null);
        notifyListeners("progress", p);
    }

    /** Null when the APK is this app signed with the installed app's key, else the reason. */
    private String checkSigner(File apk) {
        PackageManager pm = getContext().getPackageManager();
        String self = getContext().getPackageName();
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        try {
            PackageInfo got = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
            if (got == null) return "not a valid APK";
            if (!self.equals(got.packageName)) return "APK is " + got.packageName + ", not " + self;
            PackageInfo mine = pm.getPackageInfo(self, flags);
            if (!Arrays.equals(signers(mine), signers(got)))
                return "APK is signed with a different key than the installed app (install it manually after uninstalling)";
            return null;
        } catch (Exception e) {
            return "could not read APK: " + e.getMessage();
        }
    }

    @SuppressWarnings("deprecation")
    private static byte[][] signers(PackageInfo p) {
        Signature[] s;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && p.signingInfo != null) {
            s = p.signingInfo.hasMultipleSigners() ? p.signingInfo.getApkContentsSigners() : p.signingInfo.getSigningCertificateHistory();
        } else {
            s = p.signatures;
        }
        if (s == null) return new byte[0][];
        byte[][] out = new byte[s.length][];
        for (int i = 0; i < s.length; i++) out[i] = s[i].toByteArray();
        // Compare the current signer only: a rotated key keeps the old one in its history.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && p.signingInfo != null && !p.signingInfo.hasMultipleSigners() && out.length > 0)
            return new byte[][] { out[out.length - 1] };
        return out;
    }

    private static String safe(String s) {
        return s.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format("%02x", x));
        return sb.toString();
    }
}
