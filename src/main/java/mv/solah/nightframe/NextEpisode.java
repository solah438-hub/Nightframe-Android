package mv.solah.nightframe;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

final class NextEpisode {
    record Suggestion(JSONObject episode,Bitmap artwork) {}

    static Suggestion find(Library library,JSONObject current) throws Exception {
        if("download".equals(current.optString("kind"))){
            JSONObject next=current.optJSONObject("nextOffline");
            return next==null?null:new Suggestion(next,artwork(library,next.optString("id")));
        }
        if(!"jelly".equals(current.optString("kind"))||!("Episode".equals(current.optString("type"))||current.has("episode")))return null;
        String id=current.getString("id");
        String series=current.optString("seriesId");
        if(!valid(series)){
            JSONArray matches=read(library,"Items?ids="+id).optJSONArray("Items");
            JSONObject info=matches==null?null:matches.optJSONObject(0);
            if(info!=null)series=info.optString("SeriesId");
        }
        if(!valid(series))return null;
        JSONArray items=read(library,"Shows/"+series+"/Episodes?isMissing=false").optJSONArray("Items");
        if(items==null)return null;
        List<JSONObject> sorted=new ArrayList<>();
        for(int i=0;i<items.length();i++){
            JSONObject episode=items.optJSONObject(i);
            if(episode!=null&&valid(episode.optString("Id")))sorted.add(episode);
        }
        sorted.sort(Comparator.comparingInt((JSONObject e)->e.optInt("ParentIndexNumber"))
            .thenComparingInt(e->e.optInt("IndexNumber")));
        for(int i=0;i+1<sorted.size();i++){
            if(!id.equalsIgnoreCase(sorted.get(i).optString("Id")))continue;
            JSONObject info=sorted.get(i+1);
            String next=info.getString("Id");
            JSONObject item=new JSONObject().put("kind","jelly").put("id",next).put("type","Episode")
                .put("title",current.optString("title")).put("subtitle",info.optString("Name"))
                .put("seriesId",series).put("seasonId",info.optString("SeasonId"))
                .put("season",info.optInt("ParentIndexNumber")).put("episode",info.optInt("IndexNumber"))
                .put("position",0).put("poster",current.optString("poster")).put("back",current.optString("back"));
            return new Suggestion(item,artwork(library,next));
        }
        return null;
    }

    private static JSONObject read(Library library,String path) throws Exception {
        return library.request("jf",new JSONObject().put("path",path+(path.contains("?")?"&":"?")
            +"userId="+library.account()));
    }

    private static boolean valid(String id){return id.matches("[a-fA-F0-9-]{32,36}");}

    private static Bitmap artwork(Library library,String id){
        if(!valid(id))return null;
        try{
            HttpURLConnection connection=library.get("Items/"+id+"/Images/Primary?maxWidth=400&maxHeight=225");
            try(InputStream in=connection.getInputStream()) {
                byte[] bytes=new byte[512*1024];int size=0,count;
                while(size<bytes.length&&(count=in.read(bytes,size,bytes.length-size))>0)size+=count;
                if(size==bytes.length)return null;
                BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(bytes,0,size,bounds);
                if(bounds.outWidth<=0||bounds.outHeight<=0||bounds.outWidth>1600||bounds.outHeight>1600)return null;
                return BitmapFactory.decodeByteArray(bytes,0,size);
            }finally{connection.disconnect();}
        }catch(Exception ignored){return null;}
    }
}
