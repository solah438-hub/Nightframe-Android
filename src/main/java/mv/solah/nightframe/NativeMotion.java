package mv.solah.nightframe;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.os.Build;
import android.view.View;
import android.view.animation.PathInterpolator;
import java.util.WeakHashMap;

final class NativeMotion {
    private static final PathInterpolator CURVE = new PathInterpolator(.22f,.75f,.19f,1f);
    private static final WeakHashMap<View,Boolean> targets = new WeakHashMap<>();

    static void reveal(View view,boolean show,int distanceDp){
        if(view==null||Boolean.valueOf(show).equals(targets.get(view)))return;
        targets.put(view,show);
        float offset=distanceDp*view.getResources().getDisplayMetrics().density;
        view.animate().cancel();
        if(!ValueAnimator.areAnimatorsEnabled()||!view.isAttachedToWindow()){
            view.setAlpha(1);view.setTranslationY(0);
            view.setVisibility(show?View.VISIBLE:View.GONE);
            return;
        }
        if(show&&view.getVisibility()!=View.VISIBLE){
            view.setAlpha(0);view.setTranslationY(offset);view.setVisibility(View.VISIBLE);
        }
        if(!show&&view.getVisibility()!=View.VISIBLE)return;
        view.animate().alpha(show?1:0).translationY(show?0:offset)
            .setInterpolator(CURVE).setDuration(show?230:165).withEndAction(()->{
                if(!show&&Boolean.FALSE.equals(targets.get(view)))view.setVisibility(View.GONE);
            }).start();
    }

    static void player(Activity activity){
        if(Build.VERSION.SDK_INT>=34){
            activity.overrideActivityTransition(Activity.OVERRIDE_TRANSITION_OPEN,R.anim.player_enter,R.anim.page_exit);
            activity.overrideActivityTransition(Activity.OVERRIDE_TRANSITION_CLOSE,R.anim.page_enter,R.anim.player_exit);
        }
    }

    static void launch(Activity activity){
        if(Build.VERSION.SDK_INT<34)activity.overridePendingTransition(R.anim.player_enter,R.anim.page_exit);
    }

    static void finish(Activity activity){
        if(Build.VERSION.SDK_INT<34)activity.overridePendingTransition(R.anim.page_enter,R.anim.player_exit);
    }
}
