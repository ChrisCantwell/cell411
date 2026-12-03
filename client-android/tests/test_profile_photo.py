"""Profile lifecycle and executable avatar/cache/camera contract regressions."""
from pathlib import Path
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
JAVA = ROOT / 'cell411/src/main/java/cell411'


def method(source, signature):
    start = source.index(signature)
    brace = source.index('{', start)
    depth = 1
    end = brace + 1
    while depth:
        depth += (source[end] == '{') - (source[end] == '}')
        end += 1
    return source[start:end]


class ProfilePhotoTest(unittest.TestCase):
    def test_avatar_field_and_changed_url_invalidate_bitmap(self):
        source = (ROOT / 'libmodel/src/main/java/cell411/model/XUser.java').read_text()
        methods = '\n'.join(method(source, s) for s in (
            'public URL getAvatarUrl()', 'public boolean hasProfileImage()',
            'public Bitmap getAvatarPic()'))
        harness = '''import java.net.*;
public class AvatarContract {
 static class Bitmap {}
 static class Value {Bitmap b=new Bitmap(); Bitmap get(){return b;}}
 static class Util {static boolean isNoE(String v){return v==null||v.isEmpty();}}
 static class UrlUtils {static URL toURL(String s){try{return s==null?null:new URL(s);}catch(Exception e){return null;}}}
 java.util.Map<String,String> fields=new java.util.HashMap<>();
 String mAvatarPicUrl; Value mAvatarPic=new Value();
 String getString(String s){return fields.get(s);}
 METHODS
 public static void main(String[] a){
  AvatarContract u=new AvatarContract();
  if(u.hasProfileImage())throw new AssertionError("absent avatar");
  u.fields.put("avatarURL","https://example.invalid/old.jpg");
  if(!u.hasProfileImage())throw new AssertionError("legacy avatar");
  u.fields.put("avatar","https://example.invalid/current.jpg");
  if(!u.getAvatarUrl().getPath().equals("/current.jpg"))throw new AssertionError("wrong server field");
  u.mAvatarPicUrl=u.getAvatarUrl().toString();
  if(u.getAvatarPic()==null)throw new AssertionError("same image lost");
  u.fields.put("avatar","https://example.invalid/replacement.jpg");
  if(u.getAvatarPic()!=null)throw new AssertionError("stale bitmap");
 }
}'''.replace(' METHODS', methods)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'AvatarContract.java'
            path.write_text(harness)
            subprocess.run(['javac', str(path)], check=True)
            subprocess.run(['java', '-cp', tmp, 'AvatarContract'], check=True)

    def test_lifecycle_save_cancel_and_main_thread_render(self):
        source = (JAVA / 'ui/profile/ProfileViewFragment.java').read_text()
        self.assertIn('refreshProfile();', method(source, 'public void onResume()'))
        self.assertIn('refreshProfile();', method(source, 'public void onHiddenChanged'))
        resume = method(source, 'private void refreshProfile()')
        self.assertIn('profileView.post(', resume)
        self.assertIn('loadData1();', resume)
        self.assertIn('user.fetch();', resume)
        self.assertIn('getView() == profileView', resume)
        callback = source[source.index('  class Callback'):]
        self.assertIn('if (result == null) return;', callback)
        self.assertLess(callback.index('ParseCloud.run("saveProfileImage", params)'), callback.index('user.fetch();'))
        self.assertLess(callback.index('user.fetch();'), callback.index('Profile photo saved.'))
        self.assertIn('ThreadUtil.onMain(', callback)
        self.assertIn('Could not save or refresh', callback)
        self.assertNotIn('requestCity(', source)
        layout = ET.parse(ROOT / 'cell411/src/main/res/layout/fragment_profile_view.xml')
        android = '{http://schemas.android.com/apk/res/android}'
        for node in layout.iter():
            self.assertNotIn(node.get(android+'text'), ('Full Name','email','@string/sample_phone','AB+'))

    def test_photo_callback_success_failure_and_cancellation(self):
        source = (JAVA / 'ui/profile/ProfileViewFragment.java').read_text()
        callback = source[source.index('  class Callback'):]
        methods = method(callback, 'public void onActivityResult(Integer result)') + "\n" + method(callback, 'public void run()')
        harness = r"""
import java.util.*;
public class ProfileViewFragment {
 static int uploads,fetches,renders; static boolean failUpload,failFetch; String message="";
 View mImgEdit=new View(); boolean attached=true;
 static class View {boolean enabled=true;void setEnabled(boolean v){enabled=v;}}
 View getView(){return attached?mImgEdit:null;} boolean isAdded(){return attached;}
 void loadData1(){renders++;} void showAlertDialog(String a,String b){message=b;}
 static class Bitmap {}
 static class Base64 {static int NO_WRAP=0;static String encodeToString(byte[] b,int f){return "image";}}
 static class ImageUtils {static Bitmap getCroppedBitmap(Bitmap b){return b;}static Bitmap limitEdge(Bitmap b,int e){return b;}static byte[] jpegBytes(Bitmap b,int q){return new byte[]{1};}}
 static class PicPrefs {Bitmap mBitmap=new Bitmap();}
 static class ImagePickerContract {static PicPrefs claimPicPref(int i){return new PicPrefs();}}
 static class ParseCloud {static void run(String name,Object p){uploads++;if(failUpload)throw new IllegalStateException();}}
 static class XUser {static XUser reqCurrentUser(){return new XUser();}void fetch(){fetches++;if(failFetch)throw new IllegalStateException();}}
 static class Cell411 {static Cell411 req(){return new Cell411();}void showToast(String s){}}
 static class ThreadUtil {static Runnable pending;static void onExec(Runnable r){pending=r;}static void onMain(Runnable r){r.run();}}
 class Callback implements Runnable {Integer mResult; METHODS }
 public static void main(String[] args){
  ProfileViewFragment f=new ProfileViewFragment();Callback c=f.new Callback();
  c.onActivityResult(null);if(ThreadUtil.pending!=null||!f.mImgEdit.enabled)throw new AssertionError("cancel uploads");
  c.onActivityResult(0);if(f.mImgEdit.enabled)throw new AssertionError("not pending");ThreadUtil.pending.run();
  if(uploads!=1||fetches!=1||renders!=1||!f.message.equals("Profile photo saved.")||!f.mImgEdit.enabled)throw new AssertionError("success not refreshed");
  failUpload=true;c.onActivityResult(1);ThreadUtil.pending.run();if(fetches!=1||renders!=1||!f.message.contains("Could not")||!f.mImgEdit.enabled)throw new AssertionError("false success");
  failUpload=false;failFetch=true;c.onActivityResult(2);ThreadUtil.pending.run();if(renders!=1||!f.message.contains("Could not"))throw new AssertionError("refresh failure hidden");
  f.attached=false;failFetch=false;c.onActivityResult(3);ThreadUtil.pending.run();if(renders!=1)throw new AssertionError("detached view updated");
 }
}
""".replace('METHODS',methods)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'ProfileViewFragment.java'
            path.write_text(harness)
            subprocess.run(['javac', str(path)], check=True)
            subprocess.run(['java', '-cp', tmp, 'ProfileViewFragment'], check=True)

    def test_camera_authority_paths_permission_and_rotation(self):
        source = (JAVA / 'ui/ip/ImagePickerActivity.java').read_text()
        camera = method(source, 'private void launchCamera()')
        self.assertIn('getPackageName() + ".file.provider"', camera)
        self.assertIn('new File(getCacheDir(), "camera")', camera)
        self.assertIn('FileProvider.getUriForFile', camera)
        self.assertIn('mTPLauncher.launch(mPicPrefs.mUri)', camera)
        self.assertIn('RequestPermission()', source)
        self.assertIn('cameraFile', method(source, 'protected void onSaveInstanceState'))
        self.assertIn('savedInstanceState.getString("cameraFile")', source)
        self.assertIn('clearCameraFile();', method(source, 'void tpCallback'))
        paths = ET.parse(ROOT / 'cell411/src/main/res/xml/file_paths.xml')
        self.assertTrue(any(n.tag=='cache-path' and n.get('path')=='camera/' for n in paths.iter()))
        self.assertNotIn('".dev.file.provider"', source)

    def test_image_loader_enabled_and_restore_does_not_decode_on_main(self):
        source = (JAVA / 'imgstore/ImageStore.java').read_text()
        self.assertNotIn('theGovernmentIsLying', source)
        source = (JAVA / 'imgstore/ImageData.java').read_text()
        self.assertNotIn('loadFromDisk()', method(source, 'public static ImageData fromJSON'))
        self.assertIn('loadFromDisk();', method(source, 'public synchronized void run()'))


if __name__ == '__main__':
    unittest.main()
