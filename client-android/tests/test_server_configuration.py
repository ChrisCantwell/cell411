"""Run production URL and reset logic with isolated filesystem Android doubles."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class ServerConfigurationTest(unittest.TestCase):
    def test_address_and_server_isolation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sources = {
                "android/content/Context.java": r'''package android.content;
import java.io.File;
public class Context {
 private final File root; public Context(File root){this.root=root;root.mkdirs();}
 public File getDataDir(){return root;}
 public File getNoBackupFilesDir(){File f=new File(root,"no_backup");f.mkdirs();return f;}
 public File[] getExternalFilesDirs(String type){return new File[]{new File(root,"external/files")};}
 public File[] getExternalCacheDirs(){return new File[]{new File(root,"external/cache")};}
}''',
                "android/util/AtomicFile.java": r'''package android.util;
import java.io.*;
public class AtomicFile {
 private final File file; public AtomicFile(File f){file=f;}
 public File getBaseFile(){return file;}
 public FileInputStream openRead() throws IOException{return new FileInputStream(file);}
 public FileOutputStream startWrite() throws IOException{return new FileOutputStream(file);}
 public void finishWrite(FileOutputStream s) throws IOException{s.close();}
 public void failWrite(FileOutputStream s){try{s.close();}catch(IOException ignored){}}
}''',
                "Harness.java": r'''import java.io.*;
import java.nio.file.*;
import com.safearx.cell411.*;
public class Harness {
 static void check(boolean value){if(!value)throw new AssertionError();}
 static void touch(File root,String name)throws Exception{
   File file=new File(root,name);file.getParentFile().mkdirs();Files.write(file.toPath(),new byte[]{1});
 }
 static void invalid(String value){try{ServerAddress.normalize(value);throw new AssertionError(value);}
   catch(IllegalArgumentException expected){}}
 public static void main(String[] args)throws Exception{
   check(ServerAddress.normalize("app.cell411.org").equals(ServerAddress.DEFAULT));
   check(ServerAddress.normalize(" HTTPS://EXAMPLE.COM:8443/recovery ").equals("https://example.com:8443/recovery/"));
   check(ServerAddress.normalize("https://example.com/").equals("https://example.com/parse/"));
   check(ServerAddress.normalize("https://[::1]:8443/parse/").equals("https://[::1]:8443/parse/"));
   for(String bad:new String[]{"", "http://example.com", "https://u:p@example.com", "https://example.com?token=x", "https://example.com#x", "bad host", "https://example.com:70000", "https://example.com:0", "https://example.com/a/../parse", "https://example.com/%2e/", "https://example.com//parse"})invalid(bad);
   File root=new File(args[0]);android.content.Context context=new android.content.Context(root);
   touch(root,"app_Parse/currentUser");touch(root,"shared_prefs/session.xml");
   ServerConfiguration.prepareBeforeStartup(context);
   check(ServerConfiguration.endpoint(context).equals(ServerAddress.DEFAULT));
   check(!new File(root,"app_Parse/currentUser").exists());
   check(!new File(root,"shared_prefs/session.xml").exists());
   touch(root,"files/session");
   check(!ServerConfiguration.select(context,"app.cell411.org"));
   ServerConfiguration.prepareBeforeStartup(context);
   check(new File(root,"files/session").exists());
   touch(root,"databases/cache.db");touch(root,"app_Documents/private.json");
   touch(root,"external/files/download");touch(root,"external/cache/image");
   check(ServerConfiguration.select(context,"https://other.example/recovery/"));
   check(new File(root,"files/session").exists()); // never wipe a running SDK
   android.content.Context restarted=new android.content.Context(root);
   ServerConfiguration.prepareBeforeStartup(restarted);
   check(ServerConfiguration.endpoint(restarted).equals("https://other.example/recovery/"));
   for(String name:new String[]{"files/session","databases/cache.db","app_Documents/private.json","external/files/download","external/cache/image"})
     check(!new File(root,name).exists());
   touch(root,"files/new-session");ServerConfiguration.prepareBeforeStartup(restarted);
   check(new File(root,"files/new-session").exists());
   check(ServerConfiguration.select(context,ServerAddress.DEFAULT));ServerConfiguration.prepareBeforeStartup(context);
   check(!new File(root,"files/new-session").exists());
   System.out.println("URL validation, legacy reset, no-op, persisted switch, cache/session isolation, switch-back: PASS");
 }
}'''
            }
            for name, content in sources.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            production = ROOT / "cell411/src/main/java/com/safearx/cell411"
            for name in ("ServerAddress.java", "ServerConfiguration.java"):
                path = root / "com/safearx/cell411" / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text((production / name).read_text())
            subprocess.run(["javac", "-d", str(root)] + [str(p) for p in root.rglob("*.java")], check=True)
            subprocess.run(["java", "-cp", str(root), "Harness", str(root / "state")], check=True)

    def test_settings_activity_lifecycle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sources = {
                "android/app/Activity.java": "package android.app; public class Activity {}",
                "cell411/ui/base/BaseActivity.java": "package cell411.ui.base; public class BaseActivity extends android.app.Activity {}",
                "cell411/ui/base/BaseApp.java": "package cell411.ui.base; public class BaseApp { public static int pushed, popped; public static BaseApp req(){return new BaseApp();} public void pushActivity(BaseActivity a){pushed++;} public void popActivity(BaseActivity a){popped++;} }",
                "cell411/ui/base/AALC.java": "package cell411.ui.base; public interface AALC { void onActivityResumed(android.app.Activity a); void onActivityPaused(android.app.Activity a); }",
                "cell411/utils/reflect/Reflect.java": "package cell411.utils.reflect; public class Reflect { public static void announce(){} }",
                "cell411/push/PushManager.java": "package cell411.push; public class PushManager { public static int resumes; public static void onResume(){resumes++;} }",
                "Harness.java": """import cell411.android.LifeCycleIH;
import cell411.push.PushManager;
import cell411.ui.base.*;
public class Harness {
 public static void main(String[] args){
  AALC callback=LifeCycleIH.create();
  callback.onActivityResumed(new android.app.Activity());
  callback.onActivityPaused(new android.app.Activity());
  if(BaseApp.pushed!=0||BaseApp.popped!=0)throw new AssertionError();
  if(PushManager.resumes!=0)throw new AssertionError();
  BaseActivity main=new BaseActivity();callback.onActivityResumed(main);callback.onActivityPaused(main);
  if(BaseApp.pushed!=1||BaseApp.popped!=1)throw new AssertionError();
  if(PushManager.resumes!=1)throw new AssertionError();
  System.out.println("Settings/plain Activity lifecycle safe; main Activity tracking and push resume placement retained: PASS");
 }
}"""
            }
            for name, content in sources.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            source = ROOT / "cell411/src/main/java/cell411/android/LifeCycleIH.java"
            target = root / "cell411/android/LifeCycleIH.java"
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(source.read_text())
            subprocess.run(["javac", "-d", str(root)] + [str(p) for p in root.rglob("*.java")], check=True)
            subprocess.run(["java", "-cp", str(root), "Harness"], check=True)

if __name__ == "__main__":
    unittest.main()
