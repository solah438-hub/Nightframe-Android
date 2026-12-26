package mv.solah.nightframe;

import android.app.Activity;
import android.content.Context;
import android.media.AudioManager;
import android.os.Handler;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.WindowManager;

final class PlayerTouch {
    interface Actions {
        void toggleControls();
        boolean locked();
        void seek(long offset);
        void feedback(String message);
    }

    private final Activity activity;
    private final Handler handler;
    private final Actions actions;
    private final AudioManager audio;
    private final int slop;
    private float startX,startY,brightness;
    private int volume;
    private boolean adjusting;
    private int tapSide,tapCount;
    private long lastTap;
    private final Runnable singleTap=()->finishTap();

    PlayerTouch(Activity activity,Handler handler,Actions actions){
        this.activity=activity;
        this.handler=handler;
        this.actions=actions;
        audio=(AudioManager)activity.getSystemService(Context.AUDIO_SERVICE);
        slop=ViewConfiguration.get(activity).getScaledTouchSlop();
    }

    boolean touch(MotionEvent event,int width,int height){
        if(actions.locked())return true;
        switch(event.getActionMasked()){
            case MotionEvent.ACTION_DOWN:
                startX=event.getX();startY=event.getY();adjusting=false;
                brightness=activity.getWindow().getAttributes().screenBrightness;
                if(brightness<0){
                    int level=android.provider.Settings.System.getInt(activity.getContentResolver(),
                        android.provider.Settings.System.SCREEN_BRIGHTNESS,128);
                    brightness=Math.max(.05f,Math.min(1f,level/255f));
                }
                volume=audio.getStreamVolume(AudioManager.STREAM_MUSIC);
                return true;
            case MotionEvent.ACTION_MOVE:
                float dy=startY-event.getY();
                if(!adjusting&&Math.abs(dy)>slop&&Math.abs(dy)>Math.abs(startX-event.getX())){
                    adjusting=true;cancelTaps();
                }
                if(adjusting)adjust(startX<width/2f,dy/Math.max(1,height)*1.6f);
                return true;
            case MotionEvent.ACTION_UP:
                if(!adjusting&&Math.hypot(event.getX()-startX,event.getY()-startY)<=slop*2){
                    int side=event.getX()<width/2f?-1:1;
                    tap(side);
                }
                return true;
            case MotionEvent.ACTION_CANCEL:
                cancelTaps();
                return true;
            default:return true;
        }
    }

    private void tap(int side){
        long now=SystemClock.uptimeMillis();
        int timeout=ViewConfiguration.getDoubleTapTimeout();
        if(side==tapSide&&now-lastTap<=timeout+(tapCount>1?150:0)){
            handler.removeCallbacks(singleTap);
            tapCount++;
            actions.seek(side*10000L);
            actions.feedback((side<0?"−":"+")+((tapCount-1)*10)+" s");
        }else{
            cancelTaps();tapSide=side;tapCount=1;
            handler.postDelayed(singleTap,timeout);
        }
        lastTap=now;
    }

    private void finishTap(){
        if(tapCount==1&&!actions.locked())actions.toggleControls();
        tapCount=0;
    }

    void cancelTaps(){
        handler.removeCallbacks(singleTap);tapCount=0;lastTap=0;
    }

    void adjust(boolean left,float change){
        if(left){
            float value=Math.min(1f,Math.max(.05f,brightness+change));
            WindowManager.LayoutParams window=activity.getWindow().getAttributes();
            window.screenBrightness=value;activity.getWindow().setAttributes(window);
            actions.feedback("Brightness "+Math.round(value*100)+"%");
        }else{
            int max=audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if(max<=0)return;
            int value=Math.min(max,Math.max(0,volume+Math.round(change*max)));
            if(value!=audio.getStreamVolume(AudioManager.STREAM_MUSIC))
                audio.setStreamVolume(AudioManager.STREAM_MUSIC,value,0);
            actions.feedback("Volume "+Math.round(value*100f/max)+"%");
        }
    }
}
