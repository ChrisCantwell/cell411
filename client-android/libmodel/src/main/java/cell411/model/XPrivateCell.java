package cell411.model;

import com.parse.ParseApp;
import com.parse.ParseClassName;
import com.parse.ParseQuery;

import java.util.TreeSet;

import cell411.enums.EntityType;

@ParseClassName("PrivateCell")
public class XPrivateCell
  extends XBaseCell
{
  public static final String TAG = "XPrivateCell";

  public XPrivateCell()
  {
  }

  public static <X extends XPrivateCell> ParseQuery<X> q(Class<X> type)
  {
    return ParseQuery.getQuery(type);
  }

  @Override
  public boolean isPublic()
  {
    return false;
  }

  public EntityType getType()
  {
    return EntityType.PRIVATE_CELL;
  }

  public void setType(int type)
  {
    if (type < 1 || type > 4) {
      put("type", 5);
    } else {
      put("type", type);
    }
  }

  @Override
  public String getEntityName()
  {
    String name = null;
    XUser owner = null;
    if (has("owner")) {
      owner = getOwner();
    }
    if (owner != null && owner.has("firstName")) {
      name = owner.getName();
    }
    if (name == null) {
      name = "Dummy";
    }

    return name + "'s private cell: " + getName();
  }

  public int getCellType()
  {
    int res = getInt("type");
    // We do this so that we can compare cells by type,
    // and all standard cells will come before all
    // non-standard cells.
    if (res >= 1 && res <= 4) {
      return res;
    } else {
      return 5;
    }
  }
}

