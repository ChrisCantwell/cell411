package cell411.ui.alert;
import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.view.View;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.safearx.cell411.Cell411Activity;
import com.safearx.cell411.LoginActivity;
import com.safearx.cell411.R;
import cell411.logic.LiveQueryService;
import cell411.model.XAlert;
import cell411.model.XUser;
import cell411.model.XChatRoom;
import cell411.ui.base.FragmentFactory;
import cell411.ui.chat.ChatFragment;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.Assume;
import org.junit.runner.RunWith;
/** Existing authorized alert only; never clicks Send or creates an alert/message. */
@RunWith(AndroidJUnit4.class)
public class AlertChatNavigationTest {
 @Test public void alertDetailOpensItsChatWithoutSelectingChatTab() throws Exception {
  Assume.assumeTrue("Existing-account opt-in", "true".equals(InstrumentationRegistry.getArguments().getString("friendProof")));
  Context context=ApplicationProvider.getApplicationContext();
  context.startActivity(new Intent(context,LoginActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  long end=SystemClock.uptimeMillis()+30000;
  while((XUser.getCurrentUser()==null||LiveQueryService.opt()==null||!LiveQueryService.opt().isReady())&&SystemClock.uptimeMillis()<end)SystemClock.sleep(100);
  assertEquals(InstrumentationRegistry.getArguments().getString("expectedSelf"),XUser.reqCurrentUser().getUsername());
  XAlert selected=null;
  for(XAlert alert:LiveQueryService.req().getAlertWatcher().getValues()){if(alert!=null){selected=alert;break;}}
  if (selected == null) selected = LiveQueryService.req().getAlertWatcher().directQuery().orderByDescending("createdAt").getFirst();
  assertNotNull("Existing authorized alert required",selected);
  selected.fetch();final String id=selected.getObjectId();
  InstrumentationRegistry.getInstrumentation().waitForIdleSync();SystemClock.sleep(1000);
  try(ActivityScenario<Cell411Activity> scenario=ActivityScenario.launch(Cell411Activity.class)){
   scenario.onActivity(a->{FragmentFactory detail=FragmentFactory.fromClass(AlertDetailFragment.class);detail.setObjectId(id);a.push(detail);});
   AtomicBoolean ready=new AtomicBoolean();end=SystemClock.uptimeMillis()+30000;
   while(!ready.get()&&SystemClock.uptimeMillis()<end){
    scenario.onActivity(a->{View v=((AlertDetailFragment)a.getFragmentFrame().peek()).getView();ready.set(v!=null&&v.findViewById(R.id.alert_open_chat).isEnabled());});SystemClock.sleep(100);
   }
   assertTrue("Visible, labelled Chat action is ready",ready.get());
   scenario.onActivity(a->((AlertDetailFragment)a.getFragmentFrame().peek()).requireView().findViewById(R.id.alert_open_chat).performClick());
   ready.set(false);end=SystemClock.uptimeMillis()+30000;
   while(!ready.get()&&SystemClock.uptimeMillis()<end){
    scenario.onActivity(a->{
     assertTrue(a.getFragmentFrame().peek() instanceof ChatFragment);
     ChatFragment chat=(ChatFragment)a.getFragmentFrame().peek();
     assertEquals(id,chat.getArguments().getString("objectId"));
     ready.set(chat.getView()!=null&&chat.requireView().findViewById(R.id.rad_plain).isEnabled());
    });SystemClock.sleep(100);
   }
   assertTrue("Existing backend authorizes and loads the alert composer",ready.get());
  }
 }
}
