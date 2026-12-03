package cell411.ui.friend;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import cell411.model.XUser;
import cell411.services.DataService;
import cell411.ui.base.BaseApp;
import cell411.ui.base.BaseContext;
import cell411.utils.OnCompletionListener;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;
import com.safearx.cell411.R;

public class AddFriendModules
  implements BaseContext
{
  private static final XTAG TAG = new XTAG();

  public static void showDeleteFriendDialog(Context context, XUser friend,
                                            OnCompletionListener listener)
  {
    BaseApp app = BaseApp.req();
    AlertDialog.Builder alert = new AlertDialog.Builder(context);
    alert.setMessage(
      app.getString(R.string.dialog_msg_unfriend, friend.getName()));
    alert.setNegativeButton(R.string.dialog_btn_cancel, (dialogInterface, i) ->
    {
      if (listener != null) {
        listener.done(false);
      }

    });
    alert.setPositiveButton(R.string.dialog_btn_ok, (dialogInterface, i) ->
    {
      DataService.removeFriend(friend);
      if (listener != null) {
        listener.done(true);
      }
    });
    AlertDialog dialog = alert.create();
    dialog.show();
  }

  public static void showFlagAlertDialog(Activity context, final XUser user)
  {
    showFlagAlertDialog(context, user, null);
  }

  public static void showFlagAlertDialog(Activity context, final XUser user,
                                         OnCompletionListener listener)
  {
    AlertDialog.Builder alert = new AlertDialog.Builder(context);
    alert.setMessage(
      context.getString(R.string.dialog_msg_flag_user, user.getName()));

    alert.setPositiveButton(R.string.dialog_btn_yes, (dialogInterface, i) ->
    {
      XLog.i(TAG, "flagging user " + user.getName());
      BaseApp app = BaseApp.req();
        BaseApp.getDataServer().flagUser(user, true, listener);
    });
    alert.setNegativeButton(R.string.dialog_btn_no, (dialog, which) ->
    {
    });
    AlertDialog dialog = alert.create();
    dialog.show();
  }
}
