package cell411.model;

import com.parse.Parse;
import com.parse.ParseClassName;
import com.parse.ParseQuery;
import com.parse.model.ParseObject;

import cell411.utils.collect.WeakList;

@ParseClassName("ChatRoom")
public class XChatRoom
  extends XObject
{
  static WeakList<XChatRoom> smInstances = new WeakList<>();
  XEntity mEntity;

  public XChatRoom()
  {
  }

  static XChatRoom forEntity(XEntity entity)
  {
    //    if(entity.getChatRoom()!=null)
    //      return entity.getChatRoom();
    //
    //    Iterator<XChatRoom> iterator = smInstances.iterator();
    //    while(iterator.hasNext()){
    //      XChatRoom chatRoom = iterator.next();
    //      if(chatRoom==null)
    //        continue;
    //      if (chatRoom.mEntity==null)
    //        continue;
    //      if(chatRoom.mEntity.getObjectId().equals(entity.getObjectId()));
    //    }
    return null;
  }

  public static ParseQuery<XChatRoom> q()
  {
    return ParseQuery.getQuery((XChatRoom.class));
  }

  public String getName()
  {
    return getString("name");
  }

  public String getDisplayName() {
    if ("_User".equals(getEntityClass())) {
      java.util.List<String> ids = getList("participantIds");
      XUser me = XUser.getCurrentUser();
      if (ids != null && me != null) for (String id : ids) {
        if (!id.equals(me.getObjectId())) {
          XUser peer = Parse.getObject(id);
          if (peer != null) return peer.getName();
        }
      }
    }
    XEntity entity = getEntity();
    return entity == null ? getName() : entity.getEntityName();
  }

  private void setName(String name)
  {
    put("name", name);
  }

  public String getEntityId()
  {
    return getString("entityId");
  }

  public String getEntityClass()
  {
    return getString("entityClass");
  }

  public XEntity getEntity()
  {
    if (mEntity != null)
      return mEntity;
    String id = getEntityId();
    if (id == null)
      return null;
    ParseObject object = Parse.getObject(id);
    if (object instanceof XEntity)
      mEntity = (XEntity) object;
    return mEntity;
  }
}
