package cell411.model;

import cell411.enums.EntityType;

public abstract class XEntity
  extends XObject
{
  public abstract EntityType getType();

  public XChatRoom getChatRoom()
  {
    return (XChatRoom) getParseObject("chatRoom");
  }

  public void setChatRoom(XChatRoom chatRoom)
  {
    put("chatRoom", chatRoom);
  }

  abstract public String getEntityName();
}
