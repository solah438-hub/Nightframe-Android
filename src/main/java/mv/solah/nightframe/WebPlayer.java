package mv.solah.nightframe;

import android.app.*;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.*;

public class WebPlayer extends Activity {
    private WebView web;
    private FrameLayout root;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback callback;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::back);
        root=new FrameLayout(this);
        web=new WebView(this);
        web.setBackgroundColor(0xff000000);
        root.addView(web);
        setContentView(root);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(5894);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                return r.isForMainFrame() || !"https".equals(r.getUrl().getScheme());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(r.isForMainFrame()){
                    try{return new WebResourceResponse("text/html","UTF-8",getAssets().open("Player.html"));}
                    catch(Exception ignored){return new WebResourceResponse("text/plain","UTF-8",null);}
                }
                return null;
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onShowCustomView(View v,CustomViewCallback cb){
                fullscreen=v;callback=cb;root.addView(v);
            }
            @Override public void onHideCustomView(){hide();}
        });
        try{
            JSONObject obj=new JSONObject(getIntent().getStringExtra("data"));
            String url="https://player.nightframe.invalid/Player.html?id="+obj.getInt("id")+"&provider="+obj.getInt("provider");
            if(obj.has("episode"))url+="&season="+obj.getInt("season")+"&episode="+obj.getInt("episode");
            web.loadUrl(url);
        }catch(Exception e){finish();}
    }
    private void hide(){
        if(fullscreen==null)return;
        root.removeView(fullscreen);fullscreen=null;
        callback.onCustomViewHidden();
    }
    private void back(){if(fullscreen!=null)hide();else finish();}
    @Override public boolean onKeyUp(int keyCode,KeyEvent event){
        if(Build.VERSION.SDK_INT<33 && keyCode==KeyEvent.KEYCODE_BACK){
            if(!event.isCanceled())back();
            return true;
        }
        return super.onKeyUp(keyCode,event);
    }
    @Override protected void onPause(){web.onPause();super.onPause();}
    @Override protected void onResume(){super.onResume();web.onResume();}
    @Override protected void onDestroy(){hide();root.removeAllViews();web.destroy();super.onDestroy();}
}
