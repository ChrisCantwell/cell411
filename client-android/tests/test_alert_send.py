"""Execute production alert send lifecycle with isolated UI/cloud doubles."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class AlertSendTest(unittest.TestCase):
    def test_send_lifecycle(self):
        source = (ROOT / 'cell411/src/main/java/cell411/ui/alert/AlertIssuingFragment.java').read_text()
        start = source.index('  private void sendAlert()')
        end = source.index('  private void setSendState', start)
        send = source[start:source.index('  private boolean hasFreshLocation', start)] + source[source.index('  private void showSendFailure', start):end]
        start = source.index('  public class AlertSender')
        end = source.index('  private class AudienceListAdapter', start)
        sender = source[start:end]
        harness = r'''
import java.util.*;
public class AlertIssuingFragment {
 boolean mSending,mPhotoPreparing,finished,canPop=true; String mPhotoPath;
 static class AlertPhotoDraft {static int reads;static boolean fail;static String imageData(String p){reads++;if(fail)throw new IllegalStateException("Photo missing");return "jpeg";}}
 String status="";
 boolean waitForLocation(){return false;}
 int prepared,popCalls;
 static int requests;
 String mProblemType="Crime";static String Photo="Photo",Video="Video";
 static class Switch {boolean isChecked(){return false;}}
 Switch mStreamVideo=new Switch(); boolean invalid;
 HashMap<String,Object> createParams(boolean video){if(invalid)throw new IllegalStateException("No location");HashMap<String,Object> p=new HashMap<>();p.put("alert",new HashMap<String,Object>());return p;}
 void setSendState(boolean s,String m){mSending=s;status=m;}
 void finish(){finished=true;}
 // These lifecycle/UI doubles observe calls; production methods are extracted below.
 void prepareNextAlert(){prepared++;}
 boolean pop(){
  check(!mSending && prepared==popCalls+1,"prepare before navigation");
  popCalls++;
  return canPop;
 }
 static class Cell411 {
  static final Cell411 app=new Cell411();
  int toasts,dialogs;String toast="",dialogTitle="",dialogMessage="";
  static Cell411 req(){return app;}
  void showToast(String message){toasts++;toast=message;}
  void showAlertDialog(String title,String message){dialogs++;dialogTitle=title;dialogMessage=message;}
 }
 static class Parse {static boolean initialized=true;static boolean isInitialized(){return initialized;}}
 static class ThreadUtil {
  static Runnable work;static int queued;
  static void onExec(Runnable r){queued++;work=r;}
  static void onMain(Runnable r){r.run();}
 }
 static class ParseCloud {
  static int mode;
  static HashMap<String,Object> run(String name,Object p){
   check(name.equals("sendAlert"),"cloud function");
   requests++;
   if(mode==1)throw new IllegalStateException("Server unavailable");
   if(mode==4)return null;
   HashMap<String,Object> r=new HashMap<>();
   if(mode==2)return r;
   if(mode==3){r.put("error","Rejected");return r;}
   r.put("success",true);r.put("alertId","saved-id");r.put("count",1);return r;
  }
 }
 SEND
 SENDER
 static void check(boolean condition,String message){if(!condition)throw new AssertionError(message);}
 static void failed(AlertIssuingFragment f,String message,int toasts){
  check(!f.mSending && !f.finished,"failure keeps composer open");
  check(f.prepared==0 && f.popCalls==0,"failure must not prepare or navigate");
  check(f.status.contains(message),"failure status: "+message);
  check(Cell411.app.toasts==toasts && Cell411.app.toast.equals(f.status),"failure toast");
  check(Cell411.app.dialogs==0,"failure must not show success dialog");
 }
 public static void main(String[] args){
  Cell411 app=Cell411.req();
  AlertIssuingFragment f=new AlertIssuingFragment();
  f.invalid=true;f.sendAlert();failed(f,"No location",1);
  check(requests==0 && ThreadUtil.queued==0,"local rejection must not queue");

  f.invalid=false;f.sendAlert();Runnable first=ThreadUtil.work;
  check(f.mSending && f.status.equals("Sending alert…"),"pending");
  f.sendAlert();
  check(first==ThreadUtil.work && ThreadUtil.queued==1 && requests==0,"duplicate queued");

  ParseCloud.mode=1;ThreadUtil.work.run();failed(f,"Server unavailable",2);
  int toasts=2;
  for(int mode:new int[]{2,3,4}){
   ParseCloud.mode=mode;f.sendAlert();ThreadUtil.work.run();
   failed(f,"Alert not confirmed",++toasts);
  }
  Parse.initialized=false;int before=requests;
  f.sendAlert();ThreadUtil.work.run();failed(f,"connection is not ready",++toasts);
  check(requests==before,"uninitialized must not call cloud");

  Parse.initialized=true;ParseCloud.mode=0;
  f.sendAlert();ThreadUtil.work.run();
  check(!f.mSending && !f.finished && f.prepared==1 && f.popCalls==1,"success prepares and pops, not finish");
  check(f.status.equals("Alert saved for 1 account(s). Push notifications are not enabled on this recovery server."),"success status");
  check(app.toasts==++toasts && app.toast.equals(f.status) && app.dialogs==0,"popped success toast");

  AlertIssuingFragment photo=new AlertIssuingFragment();photo.mPhotoPath="draft";
  photo.mPhotoPreparing=true;before=requests;photo.sendAlert();check(requests==before,"preparing blocks sends");
  photo.mPhotoPreparing=false;photo.sendAlert();check(AlertPhotoDraft.reads==0,"no disk read on UI thread");
  ThreadUtil.work.run();check(AlertPhotoDraft.reads==1 && requests==before+1,"photo encoded on worker");
  AlertPhotoDraft.fail=true;photo.sendAlert();before=requests;ThreadUtil.work.run();
  check(requests==before && photo.mPhotoPath.equals("draft") && photo.status.contains("Photo missing"),"failed photo retains draft without send");
  AlertPhotoDraft.fail=false;
  app.toasts=toasts;app.dialogs=0;

  // A composer without a back stack stays reusable and shows a confirmation dialog.
  AlertIssuingFragment root=new AlertIssuingFragment();root.canPop=false;
  for(int sent=1;sent<=2;sent++){
   before=requests;root.sendAlert();ThreadUtil.work.run();
   check(requests==before+1,"subsequent alert is sent");
   check(!root.mSending && !root.finished && root.prepared==sent && root.popCalls==sent,"root success prepares and tries pop");
   check(app.dialogs==sent && app.dialogTitle.equals("Alert saved") && app.dialogMessage.equals(root.status),"root success dialog");
   check(app.toasts==toasts,"root success must not also toast");
  }
 }
}
'''.replace(' SENDER', sender).replace(' SEND\n', send + '\n')
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'AlertIssuingFragment.java'
            path.write_text(harness)
            subprocess.run(['javac', str(path)], check=True)
            subprocess.run(['java', '-cp', tmp, 'AlertIssuingFragment'], check=True)


if __name__ == '__main__':
    unittest.main()
