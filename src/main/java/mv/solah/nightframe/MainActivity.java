package mv.solah.nightframe;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import org.json.*;

public class MainActivity extends Activity {
    static final String ROOT="https://nightframe.invalid/";
    private final ExecutorService pool=Executors.newFixedThreadPool(5);
    private final ExecutorService downloads=Executors.newSingleThreadExecutor();
    private final ExecutorService cancellation=Executors.newSingleThreadExecutor();
    private Library library;
    private final ConcurrentHashMap<Integer,Library.Search> searches=new ConcurrentHashMap<>();
    private AppUpdates updates;
    private File pendingUpdate;
    private String pendingBackup;
    private WebView web;
    private final Handler main=new Handler(Looper.getMainLooper());

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if(state!=null)pendingBackup=state.getString("backup");
        library=new Library(this);
        try { updates=AppUpdates.get(this); }
        catch (android.content.pm.PackageManager.NameNotFoundException error) { throw new IllegalStateException(error); }
        web=new WebView(this);
        web.setBackgroundColor(0xff030304);
        WebSettings settings=web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setBlockNetworkLoads(true);
        web.addJavascriptInterface(new Bridge(),"Device");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest r) {
                Uri u=r.getUrl();
                if(u.toString().startsWith(ROOT)) {
                    String path=u.getPath().substring(1);
                    try {
                        if(path.startsWith("art/"))return artwork(path.substring(4));
                        if(path.equals("wall"))return new WebResourceResponse("image/jpeg",null,openFileInput("wall"));
                        if(!path.contains("..") && path.matches("[a-zA-Z0-9_./-]+")){
                            String mime=switch(path.substring(path.lastIndexOf('.')+1)){
                                case "html" -> "text/html";
                                case "css" -> "text/css";
                                case "js" -> "application/javascript";
                                case "ttf" -> "font/ttf";
                                default -> "image/png";
                            };
                            return new WebResourceResponse(mime,"UTF-8",getAssets().open(path));
                        }
                    }catch(Exception ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        android.widget.FrameLayout container=new android.widget.FrameLayout(this);
        container.addView(web);
        container.setOnApplyWindowInsetsListener((view,insets)->{
            view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(container);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::back);
        web.loadUrl(ROOT+"index.html");
    }

    private WebResourceResponse artwork(String path) throws Exception {
        boolean remote=path.matches("w(185|342|780|1280)/[\\w.-]+\\.(jpg|png|webp)");
        if(!remote && !path.matches("[a-fA-F0-9-]{32,36}/(Primary|Backdrop)"))throw new IOException();
        File cache=new File(getCacheDir(),"art");
        cache.mkdirs();
        File target=new File(cache,(remote?"":library.server().hashCode()+"-")+path.replace('/','_'));
        if(!target.exists() || remote && !CatalogCache.fresh(target)){
            HttpURLConnection c;
            if(remote){
                c=(HttpURLConnection)new URL("https://image.tmdb.org/t/p/"+path).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(12000);
            }else c=library.get("Items/"+path.replace("/","/Images/")+"?maxWidth="+(path.endsWith("Primary")?342:1280));
            File tmp=File.createTempFile("art",null,cache);
            try{
                try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(tmp)){
                    copy(in,out,12*1024*1024);
                }
                if(tmp.length()>0)tmp.renameTo(target);
            }finally{c.disconnect();tmp.delete();}
        }
        WebResourceResponse response=new WebResourceResponse("image/jpeg",null,new FileInputStream(target));
        if(remote)response.setResponseHeaders(java.util.Collections.singletonMap("Cache-Control","no-store"));
        return response;
    }

    private static void copy(InputStream in,OutputStream out,int limit)throws IOException{
        byte[] buf=new byte[32768];
        for(int n;(n=in.read(buf))!=-1;){
            if((limit-=n)<0)throw new IOException("Image too large.");
            out.write(buf,0,n);
        }
    }
    private void js(String script){main.post(()->{if(!isDestroyed())web.evaluateJavascript(script,null);});}
    private void message(String s){main.post(()->Toast.makeText(this,s,Toast.LENGTH_LONG).show());}
    private void back(){web.evaluateJavascript("window.backPage && backPage()",v->{if(!"true".equals(v))finish();});}
    @Override public boolean onKeyUp(int keyCode,KeyEvent event){
        if(Build.VERSION.SDK_INT<33 && keyCode==KeyEvent.KEYCODE_BACK){
            if(!event.isCanceled())back();
            return true;
        }
        return super.onKeyUp(keyCode,event);
    }
    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        setIntent(intent);
        if(UpdateService.OPEN_UPDATES.equals(intent.getAction()))js("window.openUpdates && openUpdates()");
    }

    @Override protected void onResume(){
        super.onResume();
        if(web!=null)js("if(typeof Motion!=='undefined')Motion.systemMotion();window.watchUpdate && watchUpdate()");
    }

    @Override protected void onDestroy(){
        cancelRequests();cancellation.shutdown();pool.shutdownNow();downloads.shutdownNow();web.destroy();super.onDestroy();
    }

    @Override protected void onSaveInstanceState(Bundle state){
        super.onSaveInstanceState(state);
        if(pendingBackup!=null)state.putString("backup",pendingBackup);
    }

    private long bytes(File directory){
        long total=0;
        File[] files=directory.listFiles();
        if(files!=null)for(File file:files)if(file.isFile())total+=file.length();
        return total;
    }

    private JSONObject storageInfo() throws JSONException {
        return new JSONObject().put("downloads",bytes(library.downloads))
            .put("artwork",bytes(new File(getCacheDir(),"art")))
            .put("tmdb",bytes(new File(getFilesDir(),"tmdb")))
            .put("updates",bytes(new File(getFilesDir(),"updates")));
    }

    private void clearStorage(String category) throws IOException {
        File directory;
        switch(category){
            case "downloads": directory=library.downloads;break;
            case "artwork": directory=new File(getCacheDir(),"art");break;
            case "tmdb": library.cache.clear();return;
            case "updates":
                if(UpdateService.busy())throw new IOException("Wait for the update download to finish.");
                updates.clearFiles();return;
            default: throw new IOException("Unknown storage category.");
        }
        File[] files=directory.listFiles();
        if(files!=null)for(File file:files)if(file.isFile()&&!file.delete())throw new IOException("Could not remove a file.");
    }

    private void cancelRequests(){
        for(Library.Search search:searches.values())cancellation.execute(search::cancel);
        searches.clear();
    }

    private class Bridge {
        @JavascriptInterface public void cancelSearch(){
            cancelRequests();
        }
        @JavascriptInterface public void share(String title){
            main.post(()->startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                .setType("text/plain").putExtra(Intent.EXTRA_TEXT,title),"Share title")));
        }
        @JavascriptInterface public void backup(boolean export,String json){
            main.post(()->{
                if(export&&json.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>1500000){
                    message("Backup is too large.");return;
                }
                pendingBackup=export?json:null;
                Intent picker=new Intent(export?Intent.ACTION_CREATE_DOCUMENT:Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType(export?"application/json":"*/*");
                if(export)picker.putExtra(Intent.EXTRA_TITLE,"Nightframe-backup.json");
                startActivityForResult(picker,export?5:6);
            });
        }
        @JavascriptInterface public String updateState(){return UpdateService.state(updates);}
        @JavascriptInterface public boolean motionEnabled(){return android.animation.ValueAnimator.areAnimatorsEnabled();}

        @JavascriptInterface public void call(int id,String op,String data) {
            if(op.equals("updateInstall")){
                main.post(()->{
                    try{
                        if(isFinishing()||isDestroyed())return;
                        UpdateService.start(MainActivity.this, updates);
                        js("reply("+id+",null,{})");
                        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                            !=android.content.pm.PackageManager.PERMISSION_GRANTED)
                            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},7);
                    }catch(Exception error){js("reply("+id+",'Could not start the download. Try again.',null)");}
                });
                return;
            }
            boolean searching=op.equals("searchTmdb")||op.equals("searchJelly");
            Library.Search search=searching?new Library.Search():null;
            if(searching)searches.put(id,search);
            (op.equals("download")||op.equals("clearStorage")?downloads:pool).execute(()->{
                try{
                    JSONObject input=new JSONObject(data), result=new JSONObject();
                    switch(op){
                        case "searchTmdb": case "searchJelly":
                            result=library.search(op.equals("searchJelly"),input.getString("path"),search);
                            break;
                        case "status":
                            result=library.status().put("version",updates.version())
                                .put("openUpdates",UpdateService.OPEN_UPDATES.equals(getIntent().getAction()));
                            break;
                        case "updateCheck": result=updates.check();break;
                        case "installReady":
                            File apk=updates.verifiedDownload();
                            main.post(()->installUpdate(apk));
                            break;
                        case "download": library.download(input.getString("id"));break;
                        case "delete":
                            if(!library.file(input.getString("id")).delete())throw new IOException("Unable to delete download.");
                            break;
                        case "storage": result=storageInfo();break;
                        case "clearStorage": clearStorage(input.getString("category"));break;
                        case "clear":
                            library.cache.clear();
                            File[] files=new File(getCacheDir(),"art").listFiles();
                            if(files!=null)for(File f:files)f.delete();
                            break;
                        case "wall": deleteFile("wall");break;
                        default: result=library.request(op,input);
                    }
                    js("reply("+id+",null,"+result+")");
                }catch(Exception e){
                    String error=e instanceof IOException&&e.getMessage()!=null?e.getMessage():"Check the server address, network and credentials.";
                    js("reply("+id+","+JSONObject.quote(error)+",null)");
                } finally {if(searching)searches.remove(id);}
            });
        }
        @JavascriptInterface public void pick(boolean image){
            main.post(()->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType(image?"image/*":"video/*"),image?2:1));
        }
        @JavascriptInterface public void trailer(String key){
            if(key.matches("[\\w-]{11}"))main.post(()->{
                try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://www.youtube.com/watch?v="+key)));}
                catch(Exception e){message("No video or browser app installed.");}
            });
        }
        @JavascriptInterface public void play(String data) {
            main.post(()->{
                try{
                    JSONObject item=new JSONObject(data);
                    Intent i=new Intent(MainActivity.this,item.has("provider")?WebPlayer.class:PlayerActivity.class);
                    i.putExtra("data",data);
                    startActivityForResult(i,3);
                    NativeMotion.launch(MainActivity.this);
                }catch(Exception e){message("Cannot open player.");}
            });
        }
    }

    private void installUpdate(File apk) {
        if (isDestroyed() || isFinishing()) return;
        if (!getPackageManager().canRequestPackageInstalls()) {
            pendingUpdate=apk;
            try {
                startActivityForResult(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:"+getPackageName())),4);
            } catch (ActivityNotFoundException error) { message("Android could not open the install permission screen."); }
            return;
        }
        Uri uri=androidx.core.content.FileProvider.getUriForFile(this,getPackageName()+".updates",apk);
        try {
            startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (ActivityNotFoundException error) { message("Android could not open the package installer."); }
    }

    private void backupFile(int request,Uri uri,String export){
        if(!"content".equals(uri.getScheme()))return;
        pool.execute(()->{
            try{
                if(request==5){
                    if(export==null)throw new IOException();
                    try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                        if(out==null)throw new IOException();
                        out.write(export.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    }
                    message("Nightframe backup saved.");
                }else{
                    try(InputStream in=getContentResolver().openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
                        if(in==null)throw new IOException();
                        copy(in,out,1500000);
                        js("backupRestored("+JSONObject.quote(out.toString("UTF-8"))+")");
                    }
                }
            }catch(Exception error){message("Could not "+(request==5?"save":"read")+" the Nightframe backup.");}
        });
    }

    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==4){
            File apk=pendingUpdate;
            pendingUpdate=null;
            if(apk!=null && getPackageManager().canRequestPackageInstalls())installUpdate(apk);
            return;
        }
        if(request==5||request==6){
            String export=pendingBackup;pendingBackup=null;
            if(result==RESULT_OK&&data!=null&&data.getData()!=null)backupFile(request,data.getData(),export);
            return;
        }
        if(result!=RESULT_OK || data==null)return;
        if(request==3){
            String next=data.getStringExtra("next");
            js("progress("+JSONObject.quote(data.getStringExtra("key"))+","+data.getLongExtra("position",0)+","+data.getLongExtra("duration",0)+","+JSONObject.quote(next)+")");
            return;
        }
        Uri uri=data.getData();
        if(uri==null || !"content".equals(uri.getScheme()))return;
        pool.execute(()->{
            try{
                if(request==2){
                    try(InputStream in=getContentResolver().openInputStream(uri);FileOutputStream out=openFileOutput("wall.new",0)){
                        copy(in,out,16000000);
                    }
                    if(!getFileStreamPath("wall.new").renameTo(getFileStreamPath("wall")))throw new IOException();
                    js("wallChanged()");
                    return;
                }
                getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
                String title="Local video";
                try(Cursor cursor=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
                    if(cursor!=null && cursor.moveToFirst())title=cursor.getString(0);
                }
                js("localFile("+JSONObject.quote(uri.toString())+","+JSONObject.quote(title)+")");
            }catch(Exception e){message(request==2?"Choose a background under 16 MB.":"Cannot read this video. Try another file.");}
        });
    }
}
