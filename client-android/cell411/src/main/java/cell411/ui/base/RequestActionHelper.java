package cell411.ui.base;

import androidx.appcompat.app.AlertDialog;
import androidx.fragment.app.Fragment;

import cell411.enums.RequestType;
import cell411.json.JSONObject;
import cell411.methods.Dialogs;
import cell411.model.JSONCallback;
import cell411.model.XPublicCell;
import cell411.model.XRequest;
import cell411.model.XUser;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Shared accept/reject/resend/cancel handling for friend and cell-join
 * requests. Hosted by the fragments that render request rows: RequestFragment
 * (Friends > Requests) for friend requests, PublicCellFragment (Cells >
 * Public) for cell join requests.
 *
 * The dialog and callback logic was moved here verbatim from
 * RequestFragment so both hosts behave identically; the only additions are
 * isAdded() guards so a reply that lands after the host's view is gone can
 * not throw mid-main-thread (which the app's UncaughtHandler would swallow,
 * freezing the frame).
 */
public class RequestActionHelper
{
  private final Fragment mHost;
  private AlertDialog mDialog;
  private AlertDialog mResultDialog;
  private boolean mRequestInFlight = false;
  private int mGeneration;
  private XRequest mAnsweredRequest;
  private RequestType mAnsweredType;
  private final JSONCallback mCallback = new JSONCallback()
  {
    @Override
    public void done(boolean success, JSONObject result)
    {
      if (!ThreadUtil.isMainThread()) {
        ThreadUtil.onMain(() -> done(success, result));
        return;
      }
      if (mDialog != null) {
        mDialog.dismiss();
      }
      if (!mHost.isAdded()) {
        // The host went away while the request was in flight; report the
        // outcome is lost but never touch views we no longer own.
        mRequestInFlight = false;
        return;
      }
      if (mResultDialog == null) {
        AlertDialog.Builder builder = new AlertDialog.Builder(mHost.requireContext());
        builder.setCancelable(true);
        builder.setPositiveButton(com.safearx.cell411.R.string.dialog_btn_ok,
          (dialog, which) -> dialog.dismiss());
        mResultDialog = builder.create();
        mResultDialog.setOnDismissListener(dialog -> mRequestInFlight = false);
      }
      String message = resultMessage(success, result);
      if (success && result != null && result.optBoolean("refreshPending", false)) {
        message += " Saved on the server, but the latest lists could not be loaded. Reopen the list to refresh; do not accept again.";
      }
      mResultDialog.setMessage(message);
      if (!mHost.isAdded()) {
        mRequestInFlight = false;
        return;
      }
      mResultDialog.show();
    }
  };

  public RequestActionHelper(Fragment host)
  {
    mHost = host;
  }

  /**
   * Ask the user what they want to do with the request, then dispatch it.
   *
   * @param req        the request being acted on
   * @param ownedByMe  true when I sent it (resend/cancel), false when I
   *                   received it (accept/reject)
   */
  public void requestAction(XRequest req, boolean ownedByMe)
  {
    String message;
    if (ownedByMe) {
      message = "Would you like to resend(yes) or cancel(no) your request?";
    } else {
      message = "Would you like to accept(yes) or reject(no) the request?";
    }
    Dialogs.showYesNoDialog("Request", message,
      success -> requestAction(req, ownedByMe, success));
  }

  private void requestAction(XRequest req, boolean ownedByMe, boolean positive)
  {
    if (mRequestInFlight)
      return;
    if (!mHost.isAdded())
      return;
    mRequestInFlight = true;
    final RequestType requestType;
    if (ownedByMe) {
      if (positive) {
        if (req.getCell() == null) {
          requestType = RequestType.FriendResend;
        } else {
          requestType = RequestType.CellJoinResend;
        }
      } else {
        if (req.getCell() == null) {
          requestType = RequestType.FriendCancel;
        } else {
          requestType = RequestType.CellJoinCancel;
        }
      }
    } else {
      if (positive) {
        if (req.getCell() == null) {
          requestType = RequestType.FriendApprove;
        } else {
          requestType = RequestType.CellJoinApprove;
        }
      } else {
        if (req.getCell() == null) {
          requestType = RequestType.FriendReject;
        } else {
          requestType = RequestType.CellJoinReject;
        }
      }
    }
    if (mDialog == null) {
      AlertDialog.Builder builder = new AlertDialog.Builder(mHost.requireContext());
      builder.setCancelable(false);
      mDialog = builder.create();
    }
    mDialog.setMessage(progressMessage(requestType));
    mDialog.show();
    mAnsweredRequest = req;
    mAnsweredType = requestType;
    final int generation = ++mGeneration;
    BaseApp.getDataServer().handleRequest(requestType, req, null, (success, result) ->
      ThreadUtil.onMain(() -> {
        if (generation != mGeneration || !mHost.isAdded() || mHost.getView() == null) return;
        mCallback.done(success, result);
      }));
  }

  private static String progressMessage(RequestType requestType)
  {
    if (requestType == RequestType.FriendApprove) return "Accepting the friend request…";
    if (requestType == RequestType.FriendReject) return "Declining the friend request…";
    if (requestType == RequestType.FriendCancel) return "Canceling the friend request…";
    if (requestType == RequestType.FriendResend) return "Sending the friend request again…";
    if (requestType == RequestType.CellJoinApprove) return "Approving the cell request…";
    if (requestType == RequestType.CellJoinReject) return "Declining the cell request…";
    if (requestType == RequestType.CellJoinCancel) return "Canceling the cell request…";
    if (requestType == RequestType.CellJoinResend) return "Sending the cell request again…";
    return "Working…";
  }

  private String resultMessage(boolean success, JSONObject result)
  {
    boolean ok = success && (result == null || result.optBoolean("success", true));
    if (!ok) {
      String message = result == null ? "" : result.optString("message", "");
      if (message.isEmpty() || message.indexOf('{') >= 0 || message.indexOf('[') >= 0) {
        return "That did not work. Please try again.";
      }
      return message;
    }
    String name = friendName(mAnsweredRequest);
    String cell = cellName(mAnsweredRequest);
    if (mAnsweredType == RequestType.FriendApprove) {
      return name == null ? "You are now friends."
        : "You are now friends with " + name + ".";
    }
    if (mAnsweredType == RequestType.FriendReject) {
      return name == null ? "You declined the friend request."
        : "You declined " + name + "'s friend request.";
    }
    if (mAnsweredType == RequestType.FriendCancel) {
      return name == null ? "You canceled the friend request."
        : "You canceled your friend request to " + name + ".";
    }
    if (mAnsweredType == RequestType.FriendResend) {
      return name == null ? "You sent the friend request again."
        : "You sent the friend request to " + name + " again.";
    }
    if (mAnsweredType == RequestType.CellJoinApprove) {
      if (name != null && cell != null) return name + " can now join " + cell + ".";
      if (cell != null) return "You approved the request to join " + cell + ".";
      return "You approved the cell request.";
    }
    if (mAnsweredType == RequestType.CellJoinReject) {
      if (name != null && cell != null) {
        return "You declined " + name + "'s request to join " + cell + ".";
      }
      return "You declined the cell request.";
    }
    if (mAnsweredType == RequestType.CellJoinCancel) {
      return cell == null ? "You canceled the cell request."
        : "You canceled your request to join " + cell + ".";
    }
    if (mAnsweredType == RequestType.CellJoinResend) {
      return cell == null ? "You sent the cell request again."
        : "You sent your request to join " + cell + " again.";
    }
    return "Done.";
  }

  private static String friendName(XRequest request)
  {
    XUser other = otherPerson(request);
    if (other == null) {
      return null;
    }
    String name = other.getName();
    if (name == null || name.isEmpty() || "I have no name".equals(name)) {
      return null;
    }
    return name;
  }

  private static XUser otherPerson(XRequest request)
  {
    if (request == null) {
      return null;
    }
    XUser me = XUser.getCurrentUser();
    XUser owner = request.getOwner();
    XUser sentTo = request.getSentTo();
    if (me != null && owner != null && owner.hasSameId(me)) {
      return sentTo;
    }
    if (me != null && sentTo != null && sentTo.hasSameId(me)) {
      return owner;
    }
    return owner != null ? owner : sentTo;
  }

  private static String cellName(XRequest request)
  {
    if (request == null || request.getCell() == null) {
      return null;
    }
    XPublicCell cell = request.getCell();
    if (!cell.isDataAvailable("name")) {
      return null;
    }
    String name = cell.getName();
    return name == null || name.isEmpty() ? null : name;
  }

  /**
   * Release dialogs when the host view is destroyed; a later reply simply
   * reports through the isAdded() guards above.
   */
  public void release()
  {
    ++mGeneration;
    if (mDialog != null) {
      mDialog.dismiss();
      mDialog = null;
    }
    if (mResultDialog != null) {
      mResultDialog.dismiss();
      mResultDialog = null;
    }
    mRequestInFlight = false;
  }
}
