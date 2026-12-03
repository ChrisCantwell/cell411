package cell411.logic;

import com.parse.ParseQuery;
import com.parse.model.ParseObject;

import java.util.Iterator;
import java.util.Map;
import java.util.Set;

import javax.annotation.Nonnull;

import java.util.Collection;

import cell411.logic.rel.AggRel;
import cell411.logic.rel.Key;
import cell411.logic.rel.Rel;
import cell411.model.XChatRoom;
import cell411.model.XEntity;

public class ChatRoomWatcher
  extends Watcher<XChatRoom>
  implements MyObserver
{
  private final AggRel mEntityRel;
  private final Rel mRooms;

  public ChatRoomWatcher(@Nonnull RelationWatcher relationWatcher)
  {
    super(relationWatcher, "ChatRooms", XChatRoom.class);
    mRooms = relationWatcher.getRel(
      Key.create("_User:connectedTo:ChatRoom:objectId:*"));
    // The visible list is this watcher's own aggregate. It has to follow
    // the relation the server fills, or the chat tab stays empty.
    mIds.addRels(mRooms);
    mEntityRel = mRelationWatcher.getAggRel("Entity");
    mEntityRel.addObserver(this);
  }

  public Rel getRooms()
  {
    return mRooms;
  }
  @Override
  public void update(MyObservable o, Object arg)
  {
    if (o != mEntityRel)
      return;
    Map<String, XEntity> wholeSet;
    for (Iterator<String> it = mEntityRel.idIterator(); it.hasNext(); ) {
      String id = it.next();
      ParseObject object = ParseObject.getIfExists(id);
      if (!(object instanceof XEntity))
        continue;
      XEntity xo = (XEntity) object;
      if (object.has("chatRoom")) {
        XChatRoom chatRoom = xo.getChatRoom();
      }
    }
  }



  @Override
  public synchronized ParseQuery<XChatRoom> createQuery(Set<String> dirty)
  {
    return directQuery();
  }

  @Override
  public ParseQuery<XChatRoom> directQuery()
  {
    ParseQuery<XChatRoom> query = XChatRoom.q();
    Collection<String> ids = mRooms.getRelatedIds();
    if (ids.isEmpty()) {
      query.whereEqualTo("objectId", "none");
    } else {
      query.whereContainedIn("objectId", ids);
    }
    return query;
  }

  @Override
  synchronized public void onEvents(final com.parse.model.ObjectEvent<XChatRoom> event)
  {
    super.onEvents(event);
    mRooms.fire();
  }

  @Override
  protected synchronized Set<String> getIds(boolean dirty)
  {
    Set<String> set = super.getIds(dirty);
    set.add("x");
    return set;
  }
}
