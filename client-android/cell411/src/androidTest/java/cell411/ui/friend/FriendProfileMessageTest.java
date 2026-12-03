package cell411.ui.friend;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.view.View;
import android.widget.EditText;
import androidx.recyclerview.widget.RecyclerView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.parse.Parse;
import com.parse.model.ParseObject;
import com.safearx.cell411.Cell411Activity;
import com.safearx.cell411.LoginActivity;
import com.safearx.cell411.R;
import cell411.logic.LiveQueryService;
import cell411.logic.rel.Rel;
import cell411.model.XChatMsg;
import cell411.model.XChatRoom;
import cell411.model.XUser;
import cell411.services.RelationshipRefresh;
import cell411.ui.MainFragment;
import cell411.ui.chat.ChatFragment;
import cell411.ui.profile.UserFragment;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Explicit composer-only proof. Opens an empty room but never clicks Send or saves ChatMsg. */
@RunWith(AndroidJUnit4.class)
public class FriendProfileMessageTest {
 @Test public void friendRowOpensProfileAndMessageOpensAuthorizedComposerWithoutSending() throws Exception {
  Assume.assumeTrue("Opt-in existing-account navigation proof", "true".equals(
      InstrumentationRegistry.getArguments().getString("friendProof")));
  Context ctx=ApplicationProvider.getApplicationContext();
  ctx.startActivity(new Intent(ctx,LoginActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  long end=SystemClock.uptimeMillis()+30000;
  while((XUser.getCurrentUser()==null||LiveQueryService.opt()==null||!LiveQueryService.opt().isReady())&&SystemClock.uptimeMillis()<end)SystemClock.sleep(100);
  XUser me=XUser.reqCurrentUser();assertTrue(LiveQueryService.req().isReady());
  String self=InstrumentationRegistry.getArguments().getString("expectedSelf");
  if(self!=null)assertTrue("Keep intended account",self.equals(me.getUsername()));
  RelationshipRefresh.refreshNow();
  Rel friends=LiveQueryService.req().getRelationWatcher().getFriends();
  Set<String> original=new TreeSet<>(friends.getRelatedIds());
  String expected=InstrumentationRegistry.getArguments().getString("expectedFriend");
  XUser selected=null;
  for(String id:original){XUser u=Parse.getObject(id);if(u!=null&&expected!=null&&expected.equals(u.getUsername()))selected=u;}
  assertNotNull("Specified existing friend is available",selected); final XUser peer=selected;
  AtomicReference<FriendFragment> list=new AtomicReference<>();AtomicReference<UserFragment> profile=new AtomicReference<>();
  try(ActivityScenario<Cell411Activity> scenario=ActivityScenario.launch(Cell411Activity.class)) {
   scenario.onActivity(a->{
    while(a.getFragmentFrame().getDepth()>1)a.getFragmentFrame().pop();
    MainFragment main=(MainFragment)a.getFragmentFrame().peek();main.selectFragment(TabFriendFragment.class);
    TabFriendFragment tab=child(main,TabFriendFragment.class);tab.selectFragment(FriendFragment.class);list.set(child(tab,FriendFragment.class));
   });
   InstrumentationRegistry.getInstrumentation().waitForIdleSync();
   scenario.onActivity(a->{
    RecyclerView rv=list.get().requireView().findViewById(R.id.rv_friends);
    FriendFragment.FriendListAdapter adapter=(FriendFragment.FriendListAdapter)rv.getAdapter();
    int position=-1;for(int i=0;i<adapter.mItems.size();i++)if(peer.getObjectId().equals(adapter.mItems.get(i).getObjectId()))position=i;
    assertTrue(position>=0);RecyclerView.ViewHolder holder=rv.findViewHolderForAdapterPosition(position);
    assertNotNull("Friend row is rendered",holder);holder.itemView.performClick();
    assertTrue(a.getFragmentFrame().peek() instanceof UserFragment);profile.set((UserFragment)a.getFragmentFrame().peek());
    assertEquals(View.VISIBLE,profile.get().requireView().findViewById(R.id.btn_message_friend).getVisibility());
   });
   synchronized(RelationshipRefresh.class){
    scenario.onActivity(a->friends.remove(peer.getObjectId()));
    InstrumentationRegistry.getInstrumentation().waitForIdleSync();
    scenario.onActivity(a->{
     assertEquals("Nonfriend cannot message",View.GONE,profile.get().requireView().findViewById(R.id.btn_message_friend).getVisibility());
     assertEquals("Nonfriend private email hidden",View.GONE,profile.get().requireView().findViewById(R.id.txt_email).getVisibility());
     friends.setRelatedIds(original);
    });
    InstrumentationRegistry.getInstrumentation().waitForIdleSync();
    snapshot("android-friend-profile");
    scenario.onActivity(a->profile.get().requireView().findViewById(R.id.btn_message_friend).performClick());
   }
   AtomicReference<ChatFragment> chat=new AtomicReference<>();
   java.util.concurrent.atomic.AtomicBoolean ready=new java.util.concurrent.atomic.AtomicBoolean();end=SystemClock.uptimeMillis()+30000;
   while(!ready.get()&&SystemClock.uptimeMillis()<end){
    scenario.onActivity(a->{
     assertTrue("Route into existing conversation UI",a.getFragmentFrame().peek() instanceof ChatFragment);
     chat.set((ChatFragment)a.getFragmentFrame().peek());ready.set(chat.get().requireView().findViewById(R.id.rad_plain).isEnabled());
    });SystemClock.sleep(100);
   }
   assertTrue("Server authorizes room before Send is enabled",ready.get());
   java.lang.reflect.Field field=ChatFragment.class.getDeclaredField("mChatRoom");field.setAccessible(true);
   XChatRoom room=(XChatRoom)field.get(chat.get());assertNotNull(room);assertEquals("_User",room.getEntityClass());
   assertEquals(new TreeSet<>(Arrays.asList(me.getObjectId(),peer.getObjectId())),new TreeSet<String>(room.getList("participantIds")));
   int count=XChatMsg.q().whereEqualTo("chatRoom",room).count();
   scenario.onActivity(a->{EditText input=chat.get().requireView().findViewById(R.id.edit_text);assertEquals("",input.getText().toString());input.setText("Unsent navigation verification draft");});
   snapshot("android-friend-composer");
   scenario.onActivity(a->((EditText)chat.get().requireView().findViewById(R.id.edit_text)).setText(""));
   assertEquals("Composer navigation never sends a message",count,XChatMsg.q().whereEqualTo("chatRoom",room).count());
   RelationshipRefresh.refreshNow();
   assertTrue("Existing chat list discovers the same room",LiveQueryService.req().getChatRoomWatcher().getRooms().contains(room.getObjectId()));
   android.os.Bundle proof=new android.os.Bundle();proof.putString("profileProof","friendProfile=true; authorizedComposer=true; messagesUnchanged=true; existingRoomList=true");
   InstrumentationRegistry.getInstrumentation().sendStatus(2,proof);
  } finally {friends.setRelatedIds(original);RelationshipRefresh.refreshNow();}
 }
 private static <T>T child(androidx.fragment.app.Fragment parent,Class<T> type){
  for(androidx.fragment.app.Fragment f:parent.getChildFragmentManager().getFragments())if(type.isInstance(f)&&f.isAdded())return type.cast(f);
  throw new AssertionError("Expected "+type.getSimpleName());
 }
 private static void snapshot(String name)throws Exception{
  android.app.Instrumentation i=InstrumentationRegistry.getInstrumentation();i.waitForIdleSync();i.getUiAutomation().waitForIdle(500,5000);
  android.view.accessibility.AccessibilityNodeInfo root=i.getUiAutomation().getRootInActiveWindow();assertNotNull(root);
  assertEquals("Only capture the authorized app", "com.safearx.cell411",String.valueOf(root.getPackageName()));
  android.graphics.Bitmap bitmap=i.getUiAutomation().takeScreenshot();assertNotNull(bitmap);
  java.io.File dir=((Context)ApplicationProvider.getApplicationContext()).getExternalFilesDir("friend-profile-proof");assertNotNull(dir);assertTrue(dir.isDirectory()||dir.mkdirs());
  try(java.io.FileOutputStream out=new java.io.FileOutputStream(new java.io.File(dir,name+".png"))){assertTrue(bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out));}finally{bitmap.recycle();}
 }
}
