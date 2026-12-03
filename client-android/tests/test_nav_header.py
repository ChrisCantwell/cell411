"""Executable main-thread, drawer lifecycle and optional profile binding contract."""
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
HEADER = ROOT / "cell411/src/main/java/cell411/ui/nav/NavHeaderMain.java"


class NavHeaderTest(unittest.TestCase):
    def test_layout_has_no_runtime_sample_values_or_avatar_tint(self):
        android = "{http://schemas.android.com/apk/res/android}"
        nodes = list(ET.parse(ROOT / "cell411/src/main/res/layout/nav_header_main.xml").iter())
        for node in nodes:
            self.assertNotIn(node.get(android + "text"), ("Username", "user.email@cell411.com", "AB+"))
        avatar = next(n for n in nodes if n.get(android + "id") == "@+id/avatar")
        self.assertIsNone(avatar.get(android + "tint"))
        row = next(n for n in nodes if n.get(android + "id") == "@+id/blood_group_row")
        self.assertEqual(row.get(android + "visibility"), "gone")

    def test_actual_header_lifecycle_and_binding(self):
        # Compile the complete production header with strict Android/model doubles.
        # View writes throw off-main; no backend or account mutation is available.
        source = re.sub(r"^(package|import) .*;\n", "", HEADER.read_text(), flags=re.M)
        doubles = r"""
import java.util.*;
interface AttributeSet {}
class Context {}
interface BaseContext {}
interface ViewParent { ViewParent getParent(); }
class View implements ViewParent {
 static final int VISIBLE=0,GONE=8; int visibility=VISIBLE; boolean attached; ViewParent parent;
 java.util.List<Runnable> delayed=new java.util.ArrayList<>();
 void postDelayed(Runnable r,long delay){delayed.add(r);}
 void removeCallbacks(Runnable r){delayed.remove(r);}
 public ViewParent getParent(){return parent;}
 void setVisibility(int v){ThreadUtil.check();visibility=v;}
 boolean isAttachedToWindow(){return attached;}
 protected void onAttachedToWindow(){attached=true;}
 protected void onDetachedFromWindow(){attached=false;}
 protected void onWindowVisibilityChanged(int v){}
}
class RelativeLayout extends View {
 Map<Integer,View> children=new HashMap<>();
 RelativeLayout(Context c,AttributeSet a,int s,int r){}
 @SuppressWarnings("unchecked") <T extends View>T findViewById(int id){return (T)children.get(id);}
}
class ImageView extends View {XUser user;String url;void setImageDrawable(Object d){url=null;user=null;}}
class TextView extends View {
 String text="sample";
 void setText(String s){ThreadUtil.check();text=s;}
}
class DrawerLayout extends View {
 interface DrawerListener {void onDrawerOpened(View v);}
 static class SimpleDrawerListener implements DrawerListener {public void onDrawerOpened(View v){}}
 List<DrawerListener> listeners=new ArrayList<>();
 void addDrawerListener(DrawerListener l){listeners.add(l);}
 void removeDrawerListener(DrawerListener l){listeners.remove(l);}
 void open(){for(DrawerListener l:new ArrayList<>(listeners))l.onDrawerOpened(this);}
}
class ThreadUtil {
 static boolean main=true;static List<Runnable> queue=new ArrayList<>();
 static boolean isMainThread(){return main;}
 static void onMain(Runnable r){queue.add(r);}
 static void check(){if(!main)throw new AssertionError("off-main view write");}
 static void drain(){main=true;for(Runnable r:new ArrayList<>(queue))r.run();queue.clear();}
}
class XUser {
 static XUser current;String name,email,blood,url;
 static XUser getCurrentUser(){ThreadUtil.check();return current;}
 String getName(){return name;}String getEmail(){return email;}String getBloodType(){return blood;}
}
class ImageStore {
 static ImageStore store=new ImageStore();static ImageStore req(){return store;}static ImageStore opt(){return store;}
 void setupImage(XUser u,ImageView v){ThreadUtil.check();v.user=u;v.url=u==null?null:u.url;}
}
class ConfigDepot {static String getAppVersion(){return "v1";}}
class R {static class id {static int avatar=1,name=2,txt_email=3,txt_blood_group=4,blood_group_row=5,txt_version=6;}}
class HeaderContract {
 static void require(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
 static TextView text(NavHeaderMain h,int id){return h.findViewById(id);}
 public static void main(String[] args){
  NavHeaderMain h=new NavHeaderMain(new Context(),null);DrawerLayout drawer=new DrawerLayout();h.parent=drawer;
  h.children.put(1,new ImageView());for(int i:new int[]{2,3,4,6})h.children.put(i,new TextView());h.children.put(5,new View());
  XUser u=new XUser();u.name="Test1 User";u.email="test1@getcell411.com";u.url="old";XUser.current=u;
  ImageStore ready=ImageStore.store;ImageStore.store=null;
  h.onAttachedToWindow();
  require(text(h,2).text.equals(u.name)&&h.delayed.size()==1,"identity must bind before image service is ready");
  ImageStore.store=ready;for(Runnable r:new ArrayList<>(h.delayed))r.run();h.delayed.clear();
  require(text(h,2).text.equals(u.name)&&text(h,3).text.equals(u.email),"attach did not bind");
  require(text(h,4).text.isEmpty()&&h.children.get(5).visibility==View.GONE,"missing blood fabricated");
  require(drawer.listeners.size()==1,"missing drawer observer");
  for(String missing:new String[]{null,""," ","null"," NULL "}){u.blood=missing;drawer.open();require(h.children.get(5).visibility==View.GONE,"missing blood shown");}
  u.name="Edited Name";u.email="edited@example.invalid";u.blood="O+";u.url="new";drawer.open();
  require(text(h,2).text.equals(u.name)&&text(h,3).text.equals(u.email),"edit stale");
  require(text(h,4).text.equals("O+")&&h.children.get(5).visibility==View.VISIBLE,"real blood hidden");
  require(((ImageView)h.children.get(1)).url.equals("new"),"avatar stale after edit");
  u.blood=null;u.url=null;drawer.open();
  require(text(h,4).text.isEmpty()&&h.children.get(5).visibility==View.GONE,"old blood retained");
  require(((ImageView)h.children.get(1)).url==null,"removed avatar retained");
  u.name="Foreground";h.onWindowVisibilityChanged(View.VISIBLE);require(text(h,2).text.equals("Foreground"),"foreground stale");
  ThreadUtil.main=false;u.name="Worker";h.run();require(text(h,2).text.equals("Foreground"),"worker wrote synchronously");ThreadUtil.drain();
  require(text(h,2).text.equals("Worker"),"worker not dispatched to main");
  ThreadUtil.main=false;h.run();ThreadUtil.main=true;h.onDetachedFromWindow();u.name="Detached";ThreadUtil.drain();
  require(text(h,2).text.equals("Worker")&&drawer.listeners.isEmpty(),"detached callback changed view or leaked");
  h.onAttachedToWindow();require(drawer.listeners.size()==1&&text(h,2).text.equals("Detached"),"reattach broken");
  XUser.current=null;drawer.open();
  require(h.visibility==View.GONE&&text(h,2).text.isEmpty()&&text(h,3).text.isEmpty(),"signed-out data retained");
  require(((ImageView)h.children.get(1)).user==null,"signed-out avatar retained");
  XUser.current=new XUser();drawer.open();
  require(h.visibility==View.VISIBLE&&text(h,2).text.isEmpty()&&text(h,3).text.isEmpty(),"absent name/email fabricated");
 }
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / "NavHeaderMain.java").write_text(source)
            (path / "HeaderContract.java").write_text(doubles)
            subprocess.run(["javac", str(path / "NavHeaderMain.java"), str(path / "HeaderContract.java")], check=True)
            subprocess.run(["java", "-cp", tmp, "HeaderContract"], check=True)


if __name__ == "__main__":
    unittest.main()
