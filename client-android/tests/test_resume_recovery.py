"""Executable GPS wait lifecycle plus navigation restoration contracts."""
from pathlib import Path
import subprocess, tempfile, unittest
ROOT=Path(__file__).resolve().parents[1]
JAVA=ROOT/'cell411/src/main/java'
def method(source, signature):
 start=source.index(signature); brace=source.index('{',start); end=brace+1; depth=1
 while depth:
  depth+=(source[end]=='{')-(source[end]=='}');end+=1
 return source[start:end]
class ResumeRecoveryTest(unittest.TestCase):
 def test_location_wait_success_timeout_background_and_detach(self):
  source=(JAVA/'cell411/ui/alert/AlertIssuingFragment.java').read_text()
  code=method(source,'private boolean waitForLocation()')
  harness='''public class WaitHarness {
 static class View {Runnable work;void postDelayed(Runnable r,long delay){work=r;}}
 View root=new View();boolean attached=true,fresh,mWaitingForLocation,sending;int mLocationWaitGeneration,sends;String status="";
 View getView(){return attached?root:null;}boolean isAdded(){return attached;}boolean hasFreshLocation(){return fresh;}
 void setSendState(boolean value,String text){sending=value;status=text;}
 void showSendFailure(String text){setSendState(false,text);}void sendAlert(){sends++;}
 METHOD
 static void check(boolean b){if(!b)throw new AssertionError();}
 public static void main(String[] a){
  WaitHarness h=new WaitHarness();h.fresh=true;check(!h.waitForLocation()&&h.root.work==null);
  h.fresh=false;check(h.waitForLocation()&&h.sending&&h.mWaitingForLocation);h.root.work.run();check(h.sends==0);
  h.fresh=true;h.root.work.run();check(h.sends==1&&!h.mWaitingForLocation&&!h.sending);
  h.fresh=false;h.waitForLocation();h.mLocationWaitGeneration++;h.root.work.run();check(h.sends==1);
  h.waitForLocation();h.attached=false;h.root.work.run();check(h.sends==1);h.attached=true;
  h.waitForLocation();android.os.SystemClock.now=21000;h.root.work.run();check(!h.sending&&!h.mWaitingForLocation&&h.status.contains("photo and note are kept"));
 }
}'''.replace('METHOD',code)
  with tempfile.TemporaryDirectory() as tmp:
   r=Path(tmp);(r/'WaitHarness.java').write_text(harness);p=r/'android/os/SystemClock.java';p.parent.mkdir(parents=True);p.write_text('package android.os;public class SystemClock{public static long now;public static long elapsedRealtime(){return now;}}')
   subprocess.run(['javac',str(r/'WaitHarness.java'),str(p)],check=True);subprocess.run(['java','-cp',tmp,'WaitHarness'],check=True)
  pause=method(source,'public void onPause()')
  self.assertIn('mLocationWaitGeneration++',pause);self.assertIn('removeObserver(mLocationObserver)',pause)
  self.assertIn('No fresh location received yet',source)
 def test_restored_navigation_is_not_replaced_by_fresh_home_or_static_tab_instances(self):
  tabs=(JAVA/'cell411/ui/FragmentTab.java').read_text()
  self.assertNotIn('static final List<FragmentTab> mFragmentTabs',tabs)
  frame=(JAVA/'cell411/ui/base/FragmentFrame.java').read_text()
  bind=method(frame,'void setFragMan(')
  self.assertIn('fragMan.getFragments()',bind);self.assertIn('factory.bindRestored',bind)
  activity=(JAVA/'com/safearx/cell411/Cell411Activity.java').read_text()
  self.assertIn('if (getFragmentFrame().isEmpty()) push(mMainFactory)',activity)
  self.assertIn('findFactory(MainFragment.class)',activity)
  selection=(JAVA/'cell411/ui/base/XSelectFragment.java').read_text()
  self.assertIn('factory.bindRestored((BaseFragment) restored)',selection)
  self.assertIn('loadLocation()',method(activity,'protected void onResume()'))
 def test_delayed_bootstrap_rechecks_effective_activity_before_launching(self):
  source=(JAVA/'com/safearx/cell411/FragmentSelector.java').read_text()
  code=method(source,'private void tryStartMainActivity()')
  harness=r"""public class SelectorHarness {
 static class MainActivity {boolean finishing,destroyed;boolean isFinishing(){return finishing;}boolean isDestroyed(){return destroyed;}void finish(){finishing=true;}}
 static class LoginActivity extends MainActivity {static int starts;static void start(MainActivity a){starts++;}}
 static class Cell411Activity extends MainActivity {static int starts;static void start(MainActivity a){starts++;}}
 static class Cell411 {static Cell411 app=new Cell411();MainActivity current;static Cell411 req(){return app;}MainActivity getMainActivity(){return current;}}
 static class ParseUser {} static class Parse {static ParseUser user=new ParseUser();static ParseUser getCurrentUser(){return user;}}
 static class ThreadUtil {static Runnable queued;static void onMain(Runnable r){queued=r;}}
 MainActivity mActivity=new LoginActivity();Object mActWatcher=new Object();void waitUntil(Object a,Object b,long c,long d){}
 METHOD
 static void check(boolean b){if(!b)throw new AssertionError();}
 public static void main(String[] args){
  SelectorHarness s=new SelectorHarness();Cell411 app=Cell411.req();
  app.current=new LoginActivity();s.tryStartMainActivity();app.current=new Cell411Activity();ThreadUtil.queued.run();check(Cell411Activity.starts==0);
  app.current=new LoginActivity();s.tryStartMainActivity();ThreadUtil.queued.run();check(Cell411Activity.starts==1&&app.current.finishing);
  s.tryStartMainActivity();ThreadUtil.queued.run();check(Cell411Activity.starts==1);
  app.current=new Cell411Activity();Parse.user=null;s.tryStartMainActivity();ThreadUtil.queued.run();check(LoginActivity.starts==1&&app.current.finishing);
  app.current=null;s.tryStartMainActivity();ThreadUtil.queued.run();check(LoginActivity.starts==1);
 }
}""".replace('METHOD',code)
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp)/'SelectorHarness.java';p.write_text(harness)
   subprocess.run(['javac',str(p)],check=True);subprocess.run(['java','-cp',tmp,'SelectorHarness'],check=True)
 def test_location_refresh_has_no_stationary_distance_gate(self):
  source=(JAVA/'cell411/services/DeviceLocationService.java').read_text()
  self.assertNotIn('if (watching ||',source)
  self.assertIn('accept(manager.getLastKnownLocation(provider))',source)
  self.assertIn('5000L, 0f',source)
  self.assertIn('LocationManagerCompat.getCurrentLocation',source)
  self.assertIn('main.postDelayed(cancellation::cancel, 20000L)',source)
if __name__=='__main__': unittest.main()
