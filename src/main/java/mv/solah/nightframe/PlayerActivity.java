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
    private Dialog options;
    private Button skip,unlock;
    private TextView feedback,nextLabel;
    private LinearLayout nextPanel;
    private PlayerTouch touch;
    private NextEpisode.Suggestion next;
    private boolean locked,nextDismissed;
    private long nextAt,captionUntil;
    private TrackSelectionParameters captionRestore;
    private final Runnable hideFeedback=()->NativeMotion.reveal(feedback,false,8);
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
        bar.addView(b,new LinearLayout.LayoutParams(0,dp(48),1));
        return b;
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        NativeMotion.player(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        view=new PlayerView(this){
            @Override public boolean onTouchEvent(android.view.MotionEvent event){
                return touch!=null?touch.touch(event,getWidth(),getHeight()):super.onTouchEvent(event);
            }
        };
        view.setShowSubtitleButton(true); view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        root.addView(view);
        touch=new PlayerTouch(this,main,new PlayerTouch.Actions(){
            @Override public boolean locked(){return locked;}
            @Override public void seek(long offset){seekBy(offset);}
            @Override public void feedback(String message){showFeedback(message);}
            @Override public void toggleControls(){
                if(view.isControllerFullyVisible())view.hideController();else view.showController();
            }
        });
        bar=new LinearLayout(this);
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-1,-2,Gravity.TOP);
        lp.topMargin=dp(25);lp.leftMargin=dp(10);lp.rightMargin=dp(10);
        root.addView(bar,lp);
        button("‹ Back",v->finish());
        button("Captions",v->captionMenu());
        button("Lock",v->setLocked(true));
        button("More",v->playerOptions());
        skip=new Button(this);skip.setVisibility(View.GONE);
        skip.setOnClickListener(v->player.seekTo(skipTo));
        FrameLayout.LayoutParams sp=new FrameLayout.LayoutParams(-2,-2,Gravity.END|Gravity.TOP);
        sp.rightMargin=dp(12);sp.topMargin=dp(80);root.addView(skip,sp);
        skip.setBackgroundColor(0xffe8bc78);skip.setTextColor(0xff142022);skip.setAllCaps(false);
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener)visibility->
            NativeMotion.reveal(bar,!locked&&visibility==View.VISIBLE,-12));
        buildOverlays(root);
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
                    source=Uri.parse(library.stream(id,item.optString("edition")));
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
            TrackSelectionParameters.Builder tracks=player.getTrackSelectionParameters().buildUpon();
            String audio=item.optString("audio"),subtitle=item.optString("subtitles");
            if(!audio.isEmpty())tracks.setPreferredAudioLanguage(audio);
            if("off".equals(subtitle))tracks.setTrackTypeDisabled(C.TRACK_TYPE_TEXT,true);
            else if(!subtitle.isEmpty())tracks.setPreferredTextLanguage(subtitle);
            player.setTrackSelectionParameters(tracks.build());
            prepare(item.optLong("position"));
            worker.execute(()->{
                try{
                    NextEpisode.Suggestion suggestion=NextEpisode.find(library,item);
                    main.post(()->{if(!isDestroyed())setNext(suggestion);});
                }catch(Exception ignored){}
            });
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
            saveProgress(pos,duration,null);
            if(captionRestore!=null&&pos>=captionUntil)endCaptionReplay();
            boolean showSkip=false;
            for(int i=0;markers!=null && i<markers.length() && !locked && !isInPictureInPictureMode();i++){
                JSONObject m=markers.optJSONObject(i);
                if(m==null)continue;
                String name=m.optString("Type");
                long end=m.optLong("EndTicks")/10000;
                if(("Intro".equals(name)||"Outro".equals(name)||"Credits".equals(name)) &&
                    pos>=m.optLong("StartTicks")/10000 && pos<end){
                    skipTo=end;
                    String label=name.equals("Intro")?"Skip intro":"Skip credits";
                    if(!label.contentEquals(skip.getText()))skip.setText(label);
                    showSkip=true;break;
                }
            }
            NativeMotion.reveal(skip,showSkip,-10);
            updateNext(pos,duration);
            main.postDelayed(this,250);
        }
    };
    private void buildOverlays(FrameLayout root){
        feedback=new TextView(this);
        feedback.setTextColor(Color.WHITE);feedback.setTextSize(20);
        feedback.setPadding(dp(16),dp(10),dp(16),dp(10));feedback.setBackgroundColor(0xd7142022);
        feedback.setVisibility(View.GONE);
        root.addView(feedback,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
        unlock=new Button(this);
        unlock.setText("Unlock");unlock.setAllCaps(false);unlock.setOnClickListener(v->setLocked(false));
        FrameLayout.LayoutParams ul=new FrameLayout.LayoutParams(-2,dp(50),Gravity.TOP|Gravity.END);
        ul.topMargin=dp(24);ul.rightMargin=dp(12);
        root.addView(unlock,ul);unlock.setVisibility(View.GONE);
        nextPanel=new LinearLayout(this);nextPanel.setOrientation(LinearLayout.VERTICAL);
        nextPanel.setPadding(dp(14),dp(10),dp(14),dp(10));nextPanel.setBackgroundColor(0xf2142022);
        FrameLayout.LayoutParams panel=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.END);
        panel.bottomMargin=dp(82);panel.rightMargin=dp(10);panel.leftMargin=dp(10);
        root.addView(nextPanel,panel);nextPanel.setVisibility(View.GONE);
    }

    private void setLocked(boolean enabled){
        locked=enabled;touch.cancelTaps();
        view.setUseController(!enabled);
        NativeMotion.reveal(bar,!enabled,-12);
        NativeMotion.reveal(unlock,enabled,-12);
        if(enabled){
            NativeMotion.reveal(skip,false,-10);NativeMotion.reveal(nextPanel,false,16);nextAt=0;
            showFeedback("Screen locked");
        }else view.showController();
    }

    private void showFeedback(String message){
        if(isInPictureInPictureMode())return;
        feedback.setText(message);NativeMotion.reveal(feedback,true,8);
        main.removeCallbacks(hideFeedback);main.postDelayed(hideFeedback,750);
    }

    private void seekBy(long offset){
        if(player==null)return;
        endCaptionReplay();
        long target=Math.max(0,player.getCurrentPosition()+offset);
        if(player.getDuration()>0)target=Math.min(target,player.getDuration());
        player.seekTo(target);
    }

    private void addOption(LinearLayout panel,String label,View.OnClickListener action){
        Button entry=new Button(this);
        entry.setText(label);entry.setTextColor(Color.WHITE);entry.setTextSize(16);
        entry.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);entry.setAllCaps(false);
        entry.setBackgroundColor(Color.TRANSPARENT);entry.setPadding(dp(18),0,dp(18),0);
        entry.setOnClickListener(v->{options.dismiss();action.onClick(v);});
        panel.addView(entry,-1,dp(49));
    }

    private LinearLayout sheet(String title){
        options=new Dialog(this);
        options.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout panel=new LinearLayout(this);
        panel.setBackgroundColor(0xff181d21);panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(10),dp(14),dp(10),dp(18));
        TextView heading=new TextView(this);
        heading.setText(title);heading.setTextSize(20);heading.setTextColor(0xffe8bc78);
        heading.setPadding(dp(18),0,dp(18),dp(10));panel.addView(heading);
        ScrollView scroll=new ScrollView(this);scroll.addView(panel);
        options.setContentView(scroll);
        return panel;
    }

    private void showOptions(){
        options.show();
        Window window=options.getWindow();
        window.setGravity(Gravity.BOTTOM);
        window.setWindowAnimations(R.style.NightframePanelMotion);
        window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        window.setLayout(WindowManager.LayoutParams.MATCH_PARENT,WindowManager.LayoutParams.WRAP_CONTENT);
    }

    private void playerOptions(){
        LinearLayout panel=sheet("Playback");
        if(item.optBoolean("replayCaptions",true))addOption(panel,"Replay 10 seconds with captions",v->replayWithCaptions());
        addOption(panel,"Brightness and volume",v->adjustmentDialog());
        addOption(panel,"Fit / Fill",v->view.setResizeMode(view.getResizeMode()==RESIZE_MODE_FIT?RESIZE_MODE_ZOOM:RESIZE_MODE_FIT));
        if(getPackageManager().hasSystemFeature("android.software.picture_in_picture"))
            addOption(panel,"Picture-in-picture",v->enterPictureInPictureMode(new PictureInPictureParams.Builder().build()));
        showOptions();
    }

    private void captionMenu(){
        LinearLayout panel=sheet("Captions");
        addOption(panel,"Off",v->{
            endCaptionReplay();
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT,true).build());
        });
        for(Tracks.Group group:player.getCurrentTracks().getGroups()){
            if(group.getType()!=C.TRACK_TYPE_TEXT)continue;
            for(int i=0;i<group.length;i++){
                if(!group.isTrackSupported(i))continue;
                int index=i;
                Format format=group.getTrackFormat(i);
                String label=format.label!=null?format.label:format.language!=null?
                    Locale.forLanguageTag(format.language).getDisplayLanguage():"Track "+(i+1);
                addOption(panel,(group.isTrackSelected(i)?"✓  ":"")+label,v->{
                    endCaptionReplay();
                    player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT,false)
                        .setOverrideForType(new TrackSelectionOverride(group.getMediaTrackGroup(),index)).build());
                });
            }
        }
        addOption(panel,"Choose subtitle file",v->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),1));
        showOptions();
    }

    private void adjustmentDialog(){
        android.media.AudioManager audio=(android.media.AudioManager)getSystemService(AUDIO_SERVICE);
        LinearLayout sliders=new LinearLayout(this);sliders.setOrientation(LinearLayout.VERTICAL);
        sliders.setPadding(dp(20),dp(10),dp(20),dp(10));
        float level=getWindow().getAttributes().screenBrightness;
        if(level<0)level=android.provider.Settings.System.getInt(getContentResolver(),
            android.provider.Settings.System.SCREEN_BRIGHTNESS,128)/255f;
        addSlider(sliders,"Brightness",100,Math.round(level*100),value->{
            WindowManager.LayoutParams window=getWindow().getAttributes();
            window.screenBrightness=Math.max(.05f,value/100f);getWindow().setAttributes(window);
        });
        addSlider(sliders,"Volume",audio.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC),
            audio.getStreamVolume(android.media.AudioManager.STREAM_MUSIC),
            value->audio.setStreamVolume(android.media.AudioManager.STREAM_MUSIC,value,0));
        new AlertDialog.Builder(this).setTitle("Playback controls").setView(sliders)
            .setPositiveButton("Done",null).show();
    }

    private void addSlider(LinearLayout panel,String name,int max,int value,java.util.function.IntConsumer action){
        TextView title=new TextView(this);title.setText(name);panel.addView(title);
        SeekBar slider=new SeekBar(this);slider.setContentDescription(name);slider.setMax(max);slider.setProgress(value);
        panel.addView(slider);
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            @Override public void onProgressChanged(SeekBar v,int progress,boolean user){if(user)action.accept(progress);}
            @Override public void onStartTrackingTouch(SeekBar v){}
            @Override public void onStopTrackingTouch(SeekBar v){}
        });
    }

    private void replayWithCaptions(){
        if(player==null||!item.optBoolean("replayCaptions",true))return;
        endCaptionReplay();
        long position=player.getCurrentPosition();
        if(position<=0)return;
        Tracks.Group available=null;
        int index=0;
        for(Tracks.Group group:player.getCurrentTracks().getGroups()){
            if(group.getType()!=C.TRACK_TYPE_TEXT)continue;
            for(int i=0;i<group.length;i++){
                if(!group.isTrackSupported(i))continue;
                if(available==null||group.isTrackSelected(i)){available=group;index=i;}
            }
        }
        if(available!=null){
            captionRestore=player.getTrackSelectionParameters();captionUntil=position;
            player.setTrackSelectionParameters(captionRestore.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT,false)
                .setOverrideForType(new TrackSelectionOverride(available.getMediaTrackGroup(),index)).build());
        }
        player.seekTo(Math.max(0,position-10000));player.play();
        showFeedback(available==null?"−10 s · No captions":"−10 s · Captions on");
    }

    private void endCaptionReplay(){
        if(captionRestore==null)return;
        player.setTrackSelectionParameters(captionRestore);captionRestore=null;
    }

    private void setNext(NextEpisode.Suggestion suggestion){
        next=suggestion;
        if(next==null)return;
        JSONObject episode=next.episode();
        LinearLayout title=new LinearLayout(this);title.setGravity(Gravity.CENTER_VERTICAL);
        ImageView art=new ImageView(this);art.setScaleType(ImageView.ScaleType.CENTER_CROP);
        if(next.artwork()!=null)art.setImageBitmap(next.artwork());else art.setImageResource(R.drawable.nightframe);
        title.addView(art,new LinearLayout.LayoutParams(dp(90),dp(52)));
        LinearLayout labels=new LinearLayout(this);labels.setOrientation(LinearLayout.VERTICAL);
        labels.setPadding(dp(10),0,0,0);
        TextView name=new TextView(this);name.setTextColor(Color.WHITE);name.setMaxWidth(dp(185));name.setMaxLines(2);
        name.setText("S"+episode.optInt("season")+" E"+episode.optInt("episode")+" · "+episode.optString("subtitle",episode.optString("title")));
        nextLabel=new TextView(this);nextLabel.setTextColor(0xffe8bc78);
        labels.addView(nextLabel);labels.addView(name);title.addView(labels);nextPanel.addView(title);
        LinearLayout actions=new LinearLayout(this);
        Button play=new Button(this);play.setText("Play now");play.setAllCaps(false);play.setOnClickListener(v->playNext());
        Button cancel=new Button(this);cancel.setText("Cancel");cancel.setAllCaps(false);
        cancel.setOnClickListener(v->{nextDismissed=true;nextAt=0;NativeMotion.reveal(nextPanel,false,16);});
        actions.addView(play);actions.addView(cancel);nextPanel.addView(actions);
    }

    private void updateNext(long position,long duration){
        if(next==null||nextDismissed||locked||isInPictureInPictureMode()||!hasWindowFocus())return;
        boolean ended=player.getPlaybackState()==Player.STATE_ENDED;
        boolean credits=ended;
        boolean hasCredits=false;
        for(int i=0;markers!=null&&i<markers.length();i++){
            JSONObject marker=markers.optJSONObject(i);
            if(marker==null)continue;
            String type=marker.optString("Type");
            if("Outro".equals(type)||"Credits".equals(type)){
                hasCredits=true;
                if(position>=marker.optLong("StartTicks",Long.MAX_VALUE)/10000)credits=true;
            }
        }
        if(!hasCredits&&duration>0&&position>=duration-8000&&position>=duration*.9)credits=true;
        if(!credits||(!ended&&!player.getPlayWhenReady())){
            NativeMotion.reveal(nextPanel,false,16);nextAt=0;return;
        }
        NativeMotion.reveal(nextPanel,true,16);
        if(!item.optBoolean("autoplay",true)){nextLabel.setText("Next episode");return;}
        long now=SystemClock.uptimeMillis();
        if(nextAt==0)nextAt=now+8000;
        if(now>=nextAt){playNext();return;}
        nextLabel.setText("Next episode in "+((nextAt-now+999)/1000)+" s");
    }

    private void playNext(){
        if(next==null||isFinishing())return;
        nextDismissed=true;
        saveProgress(player.getCurrentPosition(),player.getDuration(),next.episode().toString());
        finish();
    }

    private void saveProgress(long position,long duration,String nextEpisode){
        setResult(RESULT_OK,new Intent().putExtra("key",item.optString("key")).putExtra("position",position)
            .putExtra("duration",Math.max(0,duration)).putExtra("next",nextEpisode));
    }

    @Override public void finish(){
        super.finish();
        NativeMotion.finish(this);
    }

    private void immersive(){
        getWindow().getDecorView().setSystemUiVisibility(5894);
    }
    @Override public void onPictureInPictureModeChanged(boolean mini,Configuration c){
        super.onPictureInPictureModeChanged(mini,c);
        view.setUseController(!mini&&!locked);
        NativeMotion.reveal(unlock,!mini&&locked,-12);
        if(mini)NativeMotion.reveal(nextPanel,false,16);
        else immersive();
    }
    @Override protected void onActivityResult(int req,int code,Intent data){
        super.onActivityResult(req,code,data);
        if(req==1 && player!=null && code==RESULT_OK && data!=null && data.getData()!=null){
            endCaptionReplay();sub=data.getData();
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT,false).build());
            prepare(player.getCurrentPosition());
        }
    }
    @Override protected void onStop(){
        if(player!=null){playing=player.getPlayWhenReady();player.pause();nextAt=0;}
        super.onStop();
    }
    @Override protected void onStart(){super.onStart();if(playing && player!=null)player.play();}
    @Override protected void onDestroy(){
        if(options!=null)options.dismiss();
        main.removeCallbacksAndMessages(null);worker.shutdownNow();
        if(player!=null){view.setPlayer(null);player.release();player=null;}
        super.onDestroy();
    }
}
