package mv.solah.nightframe;

import android.content.*;
import android.net.Uri;
import android.security.keystore.*;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class Library {
    private static final String ALIAS = "NightframeAccess";
    private static final String API = "https://api.themoviedb.org/3/";
    private final SharedPreferences prefs;
    private final String client;
    private volatile String tmdb;
    final CatalogCache cache;
    private volatile JSONObject jelly;
    final File downloads;

    Library(Context context) {
        cache = new CatalogCache(context);
        prefs = context.getSharedPreferences("library", 0);
        downloads = new File(context.getFilesDir(), "movies");
        downloads.mkdirs();
        String device = prefs.getString("device", UUID.randomUUID().toString());
        prefs.edit().putString("device",device).apply();
        client = "MediaBrowser Client=\"Nightframe\", Device=\"Android\", DeviceId=\"" + device + "\", Version=\"1.0\"";
        tmdb = read("tmdb");
        try { jelly = new JSONObject(read("jelly")); }
        catch (Exception ignored) { jelly = new JSONObject(); }
    }

    private synchronized Key key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return store.getKey(ALIAS,null);
        KeyGenerator gen = KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }

    private void save(String name,String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key());
        String data = Base64.encodeToString(cipher.getIV(),2) + "." +
            Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)),2);
        prefs.edit().putString(name,data).apply();
    }

    private String read(String name) {
        if (!prefs.contains(name)) return "";
        try {
            String[] data = prefs.getString(name,"").split("\\.");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(data[0],2)));
            return new String(cipher.doFinal(Base64.decode(data[1],2)),StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }
    }

    JSONObject status() throws Exception {
        return new JSONObject().put("tmdb",!tmdb.isEmpty()).put("server",jelly.optString("url"))
            .put("user",jelly.optString("user")).put("account",jelly.optString("account"));
    }

    static final class Search {
        private volatile HttpURLConnection connection;
        private volatile boolean cancelled;

        void cancel() {
            cancelled=true;
            HttpURLConnection active=connection;
            if(active!=null)active.disconnect();
        }
        void attach(HttpURLConnection active) throws IOException {
            connection=active;
            if(cancelled){active.disconnect();throw new IOException("Search cancelled.");}
        }
    }

    private static HttpURLConnection open(String address,String auth,JSONObject body) throws Exception {
        return open(address,auth,body,null);
    }

    private static HttpURLConnection open(String address,String auth,JSONObject body,Search search) throws Exception {
        HttpURLConnection c = (HttpURLConnection)new URL(address).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(25000);
        c.setInstanceFollowRedirects(false);
        if (auth != null) c.setRequestProperty("Authorization",auth);
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type","application/json");
            try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
        }
        if(search!=null)search.attach(c);
        int code=c.getResponseCode();
        if (code<200 || code>=300) {
            c.disconnect();
            throw new IOException(switch(code) {
                case 401,403 -> "Access denied. Check your credentials.";
                case 429 -> "Too many requests. Try again shortly.";
                default -> "Server returned HTTP " + code + ". Check the address and connection.";
            });
        }
        return c;
    }

    private static JSONObject json(HttpURLConnection c) throws Exception {
        try(InputStream in=c.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[16384];
            for(int n;(n=in.read(buf))!=-1;){
                if(out.size()>8000000)throw new IOException("Response too large.");
                out.write(buf,0,n);
            }
            return new JSONObject(out.toString("UTF-8"));
        } finally { c.disconnect(); }
    }

    private JSONObject catalog(String path,String credential) throws Exception {
        return catalog(path,credential,null);
    }

    private JSONObject catalog(String path,String credential,Search search) throws Exception {
        if(credential.isEmpty())throw new IOException("Connect TMDB in Settings.");
        boolean legacy = credential.matches("[a-fA-F0-9]{32}");
        return json(open(API+path+(legacy?(path.contains("?")?"&":"?")+"api_key="+credential:""),
            legacy?null:"Bearer "+credential,null,search));
    }

    JSONObject search(boolean server,String path,Search search) throws Exception {
        if(search.cancelled)throw new IOException("Search cancelled.");
        if(server){
            if(server().isEmpty())throw new IOException("Connect Jellyfin in Settings.");
            return json(open(server()+path,auth(),null,search));
        }
        if(tmdb.isEmpty())throw new IOException("Connect TMDB in Settings.");
        return cache.get(path,()->catalog(path,tmdb,search));
    }

    String auth() { return client+", Token=\""+jelly.optString("token")+"\""; }
    String server(){return jelly.optString("url");}
    String account(){return jelly.optString("account");}
    String stream(String id,String edition) {
        return server()+"Videos/"+id+"/stream?static=true"+
            (edition.matches("[A-Za-z0-9-]{1,128}")?"&mediaSourceId="+Uri.encode(edition):"");
    }
    HttpURLConnection get(String path) throws Exception {
        if(server().isEmpty())throw new IOException("Connect Jellyfin in Settings.");
        return open(server()+path,auth(),null);
    }

    JSONObject request(String action,JSONObject input) throws Exception {
        String path=input.optString("path");
        switch(action) {
            case "status": break;
            case "key":
                String credential=input.getString("key").trim();
                if (!credential.isEmpty()) catalog("configuration",credential);
                save("tmdb",credential);
                tmdb=credential;
                break;
            case "login":
                String url=input.getString("url").trim().replaceFirst("(?i)/web(/index\\.html)?/?([?#].*)?$","").replaceFirst("/+$","")+"/";
                URI uri=new URI(url);
                if(!("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) || uri.getHost()==null || uri.getUserInfo()!=null || uri.getQuery()!=null || uri.getFragment()!=null)
                    throw new IOException("Enter a valid Jellyfin URL including http:// or https://.");
                String user=input.getString("user").trim();
                JSONObject login=json(open(url+"Users/AuthenticateByName",client,new JSONObject()
                    .put("Username",user).put("Pw",input.getString("password"))));
                String account=login.getJSONObject("User").getString("Id");
                JSONObject session=new JSONObject().put("token",login.getString("AccessToken"))
                    .put("url",url).put("user",user).put("account",account);
                save("jelly",session.toString());
                jelly=session;
                break;
            case "logout":
                try { open(server()+"Sessions/Logout",auth(),new JSONObject()).disconnect(); } catch(Exception ignored){}
                prefs.edit().remove("jelly").apply();
                jelly=new JSONObject();
                break;
            case "tmdb":
                if (tmdb.isEmpty()) throw new IOException("Connect TMDB in Settings.");
                return cache.get(path, () -> catalog(path, tmdb));
            case "testTmdb": return catalog("configuration", tmdb);
            case "jf": return json(get(path));
            default: throw new IOException("Unknown action.");
        }
        return status();
    }

    File file(String id) throws IOException {
        if(!id.matches("[a-fA-F0-9-]{32,36}")) throw new IOException("Invalid item ID.");
        return new File(downloads,id);
    }

    void download(String id) throws Exception {
        File target=file(id), partial=new File(downloads,id+".part");
        HttpURLConnection c=get("Videos/"+id+"/stream?static=true");
        try(InputStream in=c.getInputStream(); FileOutputStream out=new FileOutputStream(partial)){
            long expected=c.getContentLengthLong();
            if(expected>downloads.getUsableSpace())throw new IOException("Insufficient space.");
            byte[] buf=new byte[65536];
            for(int n;(n=in.read(buf))!=-1;){
                if(Thread.interrupted())throw new IOException("Download interrupted.");
                out.write(buf,0,n);
            }
            out.flush();
            if(partial.length()==0 || (expected>0 && partial.length()!=expected) || !partial.renameTo(target))
                throw new IOException("Download incomplete.");
        } finally {c.disconnect(); partial.delete();}
    }
}
