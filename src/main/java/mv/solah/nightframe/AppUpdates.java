package mv.solah.nightframe;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import org.json.*;

final class AppUpdates {
    static final String REPO = "solah438-hub/Nightframe-Android";
    private static final String ASSET = "Nightframe-Android.apk";
    private static final long MAX_APK = 150L * 1024 * 1024;
    private final Context context;
    private final PackageInfo installed;
    private final int flags;
    private volatile Release available;
    private static AppUpdates instance;

    static synchronized AppUpdates get(Context context) throws PackageManager.NameNotFoundException {
        if (instance == null) instance = new AppUpdates(context.getApplicationContext());
        return instance;
    }

    private record Release(String tag, URI url, long size, String sha256) {}

    private AppUpdates(Context context) throws PackageManager.NameNotFoundException {
        this.context = context;
        flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        installed = context.getPackageManager().getPackageInfo(context.getPackageName(), flags);
        String previous = saved().getString("tag", "");
        if (!previous.isEmpty() && !newer(previous, version())) {
            apkFile().delete();
            saved().edit().clear().apply();
        }
    }

    String version() { return installed.versionName; }

    // Releases use vMAJOR.MINOR.PATCH and always advance Android's versionCode.
    static boolean newer(String tag, String installed) {
        if (!tag.matches("v[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}")) return false;
        String[] release = tag.substring(1).split("\\.");
        String[] current = installed.split("\\.");
        for (int part = 0; part < 3; part++) {
            int comparison = Integer.compare(Integer.parseInt(release[part]), Integer.parseInt(current[part]));
            if (comparison != 0) return comparison > 0;
        }
        return false;
    }

    synchronized JSONObject check() throws Exception {
        available = null;
        JSONObject result = new JSONObject().put("state", "current");
        URI endpoint = URI.create("https://api.github.com/repos/" + REPO + "/releases/latest");
        HttpURLConnection connection = open(endpoint, true);
        try {
            int code = connection.getResponseCode();
            if (code == 404) return result.put("state", "none");
            if (code != 200) throw new IOException("GitHub release check failed (HTTP " + code + "). Try again later.");
            JSONObject release;
            try (InputStream in = connection.getInputStream(); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                transfer(in, data, 1024 * 1024);
                release = new JSONObject(data.toString(StandardCharsets.UTF_8.name()));
            }
            String tag = release.optString("tag_name");
            if (release.optBoolean("draft") || release.optBoolean("prerelease") || !newer(tag, version())) return result;
            JSONArray assets = release.getJSONArray("assets");
            String url = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + ASSET;
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.getJSONObject(i);
                long size = asset.optLong("size");
                String digest = asset.optString("digest");
                if (ASSET.equals(asset.optString("name")) && url.equals(asset.optString("browser_download_url"))
                    && size > 0 && size <= MAX_APK && digest.matches("sha256:[a-fA-F0-9]{64}")) {
                    available = new Release(tag, URI.create(url), size, digest.substring(7));
                    return result.put("state", "available").put("version", tag.substring(1))
                        .put("size", size).put("notes", release.optString("body").substring(0, Math.min(1800, release.optString("body").length())));
                }
            }
            throw new IOException("This GitHub release is missing its verified Android APK.");
        } finally { connection.disconnect(); }
    }

    JSONObject downloadInfo() throws JSONException {
        Release release = available;
        if (release == null) throw new IllegalStateException("Check for updates first.");
        return new JSONObject().put("version", release.tag.substring(1)).put("total", release.size);
    }

    private android.content.SharedPreferences saved() {
        return context.getSharedPreferences("updates", Context.MODE_PRIVATE);
    }

    private File apkFile() {
        return new File(new File(context.getFilesDir(), "updates"), ASSET);
    }

    JSONObject readyInfo() throws JSONException {
        String tag = saved().getString("tag", "");
        File apk = apkFile();
        if (!newer(tag, version()) || !apk.isFile() || apk.length() != saved().getLong("size", -1)) return null;
        return new JSONObject().put("state", "ready").put("version", tag.substring(1)).put("total", apk.length());
    }

    synchronized File verifiedDownload() throws Exception {
        File apk = apkFile();
        if (readyInfo() == null || !digest(apk).equalsIgnoreCase(saved().getString("digest", "")))
            throw new IOException("The update is missing or incomplete. Check for updates again.");
        verifyPackage(apk, saved().getString("tag", ""));
        return apk;
    }

    synchronized File download(Progress progress) throws Exception {
        Release release = available;
        if (release == null) throw new IOException("Check for updates first.");
        File directory = apkFile().getParentFile();
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Could not create update storage.");
        File apk = new File(directory, ASSET);
        File partial = new File(directory, release.sha256 + ".partial.apk");
        File[] leftovers = directory.listFiles();
        if (leftovers != null) for (File file : leftovers) {
            if (file.getName().endsWith(".partial.apk") && !file.equals(partial)) file.delete();
        }
        long offset = partial.length();
        if (offset > release.size) {partial.delete();offset=0;}
        if (offset < release.size) {
            HttpURLConnection connection = downloadConnection(release.url, offset, release.size);
            try {
                boolean append = connection.getResponseCode() == 206;
                long start = append ? offset : 0;
                progress.report(start, release.size);
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(partial, append)) {
                    transfer(in, out, release.size - start, (bytes, total) -> progress.report(start + bytes, release.size));
                }
            } finally { connection.disconnect(); }
        }
        if (partial.length() != release.size) throw new IOException("Download interrupted. Retry to resume.");
        if (!digest(partial).equalsIgnoreCase(release.sha256)) {
            partial.delete();
            throw new IOException("The downloaded APK failed its integrity check.");
        }
        try { verifyPackage(partial, release.tag); }
        catch (Exception error) { partial.delete(); throw error; }
        if (!partial.renameTo(apk)) throw new IOException("Could not save the update APK.");
        saved().edit().putString("tag", release.tag).putString("digest", release.sha256)
            .putLong("size", release.size).commit();
        return apk;
    }

    synchronized void clearFiles() throws IOException {
        File[] files=apkFile().getParentFile().listFiles();
        if(files!=null)for(File file:files)if(file.isFile()&&!file.delete())throw new IOException("Could not clear an update file.");
        saved().edit().clear().apply();
    }

    private void verifyPackage(File apk, String tag) throws IOException {
        PackageInfo candidate = context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (candidate == null || !installed.packageName.equals(candidate.packageName)
            || versionCode(candidate) <= versionCode(installed)
            || !tag.equals("v" + candidate.versionName))
            throw new IOException("The APK does not match this app and release, or is already installed.");
        boolean sameSigner = Build.VERSION.SDK_INT >= 28
            ? candidate.signingInfo != null && installed.signingInfo != null
                && Arrays.equals(candidate.signingInfo.getApkContentsSigners(), installed.signingInfo.getApkContentsSigners())
            : Arrays.equals(candidate.signatures, installed.signatures);
        if (!sameSigner) throw new IOException("The APK was signed with a different key. Use the official GitHub build.");
    }

    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private static HttpURLConnection open(URI uri, boolean api) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
        connection.setConnectTimeout(12000);
        connection.setReadTimeout(18000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("User-Agent", "Nightframe-Android");
        if (api) connection.setRequestProperty("Accept", "application/vnd.github+json");
        return connection;
    }

    private static HttpURLConnection downloadConnection(URI uri,long offset,long size) throws IOException {
        for (int attempt = 0; attempt < 5; attempt++) {
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || uri.getPort() != -1
                || !("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host)
                    || "objects.githubusercontent.com".equals(host)))
                throw new IOException("GitHub sent an unexpected download address.");
            HttpURLConnection connection = open(uri, false);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (offset > 0) connection.setRequestProperty("Range", "bytes=" + offset + "-");
            int status = connection.getResponseCode();
            if (status == 200) return connection;
            if (status == 206 && offset > 0) {
                String expected="bytes "+offset+"-"+(size-1)+"/"+size;
                if (expected.equals(connection.getHeaderField("Content-Range"))) return connection;
            }
            if (offset > 0 && (status == 416 || status == 206)) {
                connection.disconnect();
                return downloadConnection(uri,0,size);
            }
            String location = connection.getHeaderField("Location");
            connection.disconnect();
            if (status < 300 || status >= 400 || location == null) break;
            uri = uri.resolve(location);
        }
        throw new IOException("Could not download the APK from GitHub.");
    }

    interface Progress { void report(long bytes, long total); }

    private static void transfer(InputStream in, OutputStream out, long total) throws IOException {
        transfer(in, out, total, null);
    }

    private static void transfer(InputStream in, OutputStream out, long total, Progress progress) throws IOException {
        long remaining = total;
        long lastReport = 0;
        byte[] buffer = new byte[32768];
        for (int count; (count = in.read(buffer)) != -1;) {
            remaining -= count;
            if (remaining < 0 || Thread.currentThread().isInterrupted())
                throw new IOException("Download interrupted or exceeded the expected size.");
            out.write(buffer, 0, count);
            if (progress != null && (remaining == 0 || total - remaining - lastReport >= 131072)) {
                lastReport = total - remaining;
                progress.report(lastReport, total);
            }
        }
    }

    private static String digest(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[32768];
            for (int count; (count = in.read(buffer)) != -1;) digest.update(buffer, 0, count);
        }
        StringBuilder hex = new StringBuilder();
        for (byte value : digest.digest()) hex.append(String.format(java.util.Locale.ROOT, "%02x", value & 255));
        return hex.toString();
    }
}
