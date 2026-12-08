package cell411.ui.ride;

import com.parse.ParseCloud;

import java.util.HashMap;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.utils.concurrent.ThreadUtil;

/**
 * The single call path for the ride cloud functions (sendRideRequest,
 * cancelRideRequest, sendRideResponse, declineRideRequest,
 * resolveRideResponse, updateRideStatus, addRideNote,
 * markRideResponseSeen, saveDriverProfile, submitReview). Mirrors the
 * threading and error surfacing of AlertIssuingFragment's AlertSender:
 * the call runs off the UI thread and the outcome is delivered on it.
 *
 * Errors arrive two ways and BOTH are surfaced to the user by the caller:
 * thrown exceptions (bad input, not a participant) and soft-fails inside a
 * 200 result ({@code {success:false, message}}).
 */
public final class RideCloud
{
  private RideCloud()
  {
    assert false;
  }

  public interface Callback
  {
    void onResult(@Nonnull Result result, @Nullable HashMap<String, Object> data);
  }

  /** Outcome of one cloud call. Message text comes from the server; local
   *  fallbacks are resolved by the caller so nothing user-visible is
   *  hardcoded here. */
  public static final class Result
  {
    public final boolean success;
    @Nullable
    public final String message;

    private Result(boolean success, @Nullable String message)
    {
      this.success = success;
      this.message = message;
    }

    public static Result ok()
    {
      return new Result(true, null);
    }

    /** Pure mapping of a cloud result body (JVM-testable). */
    public static Result of(@Nullable HashMap<String, Object> data)
    {
      if (data == null) {
        return new Result(false, null);
      }
      if (data.containsKey("error")) {
        return new Result(false, String.valueOf(data.get("error")));
      }
      if (Boolean.TRUE.equals(data.get("success"))) {
        return new Result(true, null);
      }
      Object message = data.get("message");
      return new Result(false, message == null ? null : String.valueOf(message));
    }

    /** Pure mapping of a thrown failure (JVM-testable). */
    public static Result failure(@Nullable Throwable e)
    {
      String message = e == null ? null : e.getMessage();
      if (message == null || message.trim().isEmpty()) {
        return new Result(false, null);
      }
      return new Result(false, message);
    }

    public String messageOr(@Nonnull String fallback)
    {
      return message == null || message.trim().isEmpty() ? fallback : message;
    }
  }

  /**
   * Calls {@code function} on a worker thread and delivers the outcome on
   * the main thread. {@code params} is consumed immediately; the same map
   * may be reused by the caller for a retry of the same action.
   */
  public static void call(@Nonnull String function,
                          @Nonnull HashMap<String, Object> params,
                          @Nonnull Callback callback)
  {
    ThreadUtil.onExec(() -> {
      Result result;
      HashMap<String, Object> data = null;
      try {
        data = ParseCloud.run(function, params);
        result = Result.of(data);
      } catch (Throwable t) {
        result = Result.failure(t);
      }
      final Result finalResult = result;
      final HashMap<String, Object> finalData = data;
      ThreadUtil.onMain(() -> callback.onResult(finalResult, finalData));
    });
  }
}
