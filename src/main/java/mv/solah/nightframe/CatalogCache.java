package mv.solah.nightframe;

import android.content.Context;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

final class CatalogCache {
    static final long LIFETIME = TimeUnit.DAYS.toMillis(5);
    private final File directory;
    private final Object[] locks = new Object[32];

    CatalogCache(Context context) {
        directory = new File(context.getFilesDir(), "tmdb");
        for (int i = 0; i < locks.length; i++) locks[i] = new Object();
    }

    interface Fetch { JSONObject load() throws Exception; }

    JSONObject get(String path, Fetch fetch) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(path.getBytes(StandardCharsets.UTF_8));
        String name = android.util.Base64.encodeToString(hash, android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP);
        synchronized (locks[(hash[0] & 255) % locks.length]) {
            File target = new File(directory, name);
            AtomicFile entry = new AtomicFile(target);
            if (fresh(target)) {
                try { return new JSONObject(new String(entry.readFully(), StandardCharsets.UTF_8)); }
                catch (Exception corrupt) { entry.delete(); }
            }
            JSONObject data = fetch.load();
            FileOutputStream out = null;
            try {
                out = entry.startWrite();
                out.write(data.toString().getBytes(StandardCharsets.UTF_8));
                entry.finishWrite(out);
            } catch (IOException storageError) {
                if (out != null) entry.failWrite(out);
            }
            return data;
        }
    }

    static boolean fresh(File file) {
        long age = System.currentTimeMillis() - file.lastModified();
        return file.isFile() && age >= 0 && age < LIFETIME;
    }

    void clear() {
        File[] files = directory.listFiles();
        if (files != null) for (File file : files) file.delete();
    }
}
