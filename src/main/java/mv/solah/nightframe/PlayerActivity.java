package mv.solah.nightframe;

import android.app.*;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import androidx.media3.common.*;
import androidx.media3.datasource.*;
import androidx.media3.exoplayer.*;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import static androidx.media3.ui.AspectRatioFrameLayout.*;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;

@androidx.annotation.OptIn(markerClass=androidx.media3.common.util.UnstableApi.class)
public class PlayerActivity extends Activity {
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private ExoPlayer player;
    private PlayerView view;
    private LinearLayout bar;
    private Button skip;
    private JSONArray markers;
    private JSONObject item;
    private Uri source,sub;
    private long skipTo;
    private boolean playing;
    private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private Button button(String text, View.OnClickListener click){
        Button b=new Button(this);
        b.setText(text);b.setTextColor(0xffe8bc78);b.setAllCaps(false);b.setTextSize(14);
        b.setBackgroundColor(0xbb111111);b.setMinWidth(0);b.setMinimumWidth(0);b.setPadding(dp(14),0,dp(14),0);
        b.setOnClickListener(click);
        bar.addView(b,-2,dp(48));
        return b;
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        view=new PlayerView(this);
        view.setShowSubtitleButton(true); view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        root.addView(view);
        bar=new LinearLayout(this);
        HorizontalScrollView scroll=new HorizontalScrollView(this);
        scroll.addView(bar);
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-1,-2,Gravity.TOP);
        lp.topMargin=dp(25);lp.leftMargin=dp(10);
        root.addView(scroll,lp);
        button("‹  Back",v->finish());
        button("Subtitles +",v->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),1));
        if(getPackageManager().hasSystemFeature("android.software.picture_in_picture"))
            button("Mini",v->enterPictureInPictureMode(new PictureInPictureParams.Builder().build()));
        button("Fit / Fill",v->view.setResizeMode(view.getResizeMode()==RESIZE_MODE_FIT?RESIZE_MODE_ZOOM:RESIZE_MODE_FIT));
        skip=new Button(this);skip.setVisibility(View.GONE);
        skip.setOnClickListener(v->player.seekTo(skipTo));
        FrameLayout.LayoutParams sp=new FrameLayout.LayoutParams(-2,-2,Gravity.END|Gravity.TOP);
        sp.rightMargin=dp(12);sp.topMargin=dp(80);root.addView(skip,sp);
        skip.setBackgroundColor(0xffe8bc78);skip.setTextColor(0xff142022);skip.setAllCaps(false);
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener)scroll::setVisibility);
        setContentView(root);
        immersive();
        try{
            item=new JSONObject(getIntent().getStringExtra("data"));
            Library library=new Library(this);
            DefaultHttpDataSource.Factory http=new DefaultHttpDataSource.Factory();
            String id=item.getString("id");
            switch(item.getString("kind")){
                case "local":
                    source=Uri.parse(id);
                    if(!"content".equals(source.getScheme()))throw new Exception();
                    break;
                case "download":
                    source=Uri.fromFile(library.file(id));break;
                case "jelly":
                    if(!id.matches("[a-fA-F0-9-]{32,36}") || library.server().isEmpty())throw new Exception();
                    source=Uri.parse(library.stream(id));
                    http.setDefaultRequestProperties(Collections.singletonMap("Authorization",library.auth()));
                    worker.execute(()->{
                        try{
                            JSONArray found=library.request("jf",new JSONObject().put("path","MediaSegments/"+id)).optJSONArray("Items");
                            main.post(()->markers=found);
                        }catch(Exception ignored){}
                    });
                    break;
                default:throw new Exception();
            }
            player=new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this,http)))
                .setSeekBackIncrementMs(10000).setSeekForwardIncrementMs(10000).build();
            player.setAudioAttributes(AudioAttributes.DEFAULT,true);
            player.setHandleAudioBecomingNoisy(true);
            view.setPlayer(player);
            player.addListener(new Player.Listener(){
                @Override public void onPlayerError(PlaybackException error){
                    new AlertDialog.Builder(PlayerActivity.this).setTitle("Playback failed")
                        .setMessage("Check the file or server connection. Direct play needs a supported format.\n"+error.getErrorCodeName())
                        .setPositiveButton("Retry",(d,b)->player.prepare()).setNegativeButton("Close",(d,b)->finish()).show();
                }
            });
            prepare(item.optLong("position"));
            main.post(tick);
        }catch(Exception e){Toast.makeText(this,"Cannot open this source.",Toast.LENGTH_LONG).show();finish();}
    }

    private void prepare(long position){
        MediaItem.Builder builder=new MediaItem.Builder().setUri(source);
        if(sub!=null){
            String type=getContentResolver().getType(sub);
            boolean vtt="text/vtt".equals(type)||sub.toString().toLowerCase(Locale.ROOT).endsWith(".vtt");
            builder.setSubtitleConfigurations(Collections.singletonList(new MediaItem.SubtitleConfiguration.Builder(sub)
                .setMimeType(vtt?MimeTypes.TEXT_VTT:MimeTypes.APPLICATION_SUBRIP)
                .setSelectionFlags(C.SELECTION_FLAG_DEFAULT).setLabel("External").build()));
        }
        player.setMediaItem(builder.build(),position);
        player.prepare(); player.play();
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(player==null)return;
            long pos=player.getCurrentPosition(),duration=player.getDuration();
            setResult(RESULT_OK,new Intent().putExtra("key",item.optString("key"))
                .putExtra("position",pos).putExtra("duration",Math.max(0,duration)));
            skip.setVisibility(View.GONE);
            for(int i=0;markers!=null && i<markers.length() && !isInPictureInPictureMode();i++){
                JSONObject m=markers.optJSONObject(i);
                if(m==null)continue;
                String name=m.optString("Type");
                long end=m.optLong("EndTicks")/10000;
                if(("Intro".equals(name)||"Outro".equals(name)||"Credits".equals(name)) &&
                    pos>=m.optLong("StartTicks")/10000 && pos<end){
                    skipTo=end;skip.setText(name.equals("Intro")?"Skip intro":"Skip credits");
                    skip.setVisibility(View.VISIBLE);break;
                }
            }
            main.postDelayed(this,500);
        }
    };
    private void immersive(){
        getWindow().getDecorView().setSystemUiVisibility(5894);
    }
    @Override public void onPictureInPictureModeChanged(boolean mini,Configuration c){
        super.onPictureInPictureModeChanged(mini,c);
        view.setUseController(!mini);if(!mini)immersive();
    }
    @Override protected void onActivityResult(int req,int code,Intent data){
        super.onActivityResult(req,code,data);
        if(code==RESULT_OK && data!=null && data.getData()!=null){
            sub=data.getData();prepare(player.getCurrentPosition());
        }
    }
    @Override protected void onStop(){
        if(player!=null){playing=player.getPlayWhenReady();player.pause();}
        super.onStop();
    }
    @Override protected void onStart(){super.onStart();if(playing && player!=null)player.play();}
    @Override protected void onDestroy(){
        main.removeCallbacksAndMessages(null);worker.shutdownNow();
        if(player!=null){view.setPlayer(null);player.release();player=null;}
        super.onDestroy();
    }
}
