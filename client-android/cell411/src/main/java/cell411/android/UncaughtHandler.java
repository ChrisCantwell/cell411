package cell411.android;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import javax.annotation.Nonnull;

import cell411.ui.base.BaseActivity;
import cell411.ui.base.BaseApp;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.except.BackgroundException;
import cell411.utils.except.ExceptionHandler;

public class UncaughtHandler
  implements Thread.UncaughtExceptionHandler,
             Runnable,
             ExceptionHandler
{
  private final Thread.UncaughtExceptionHandler mSystemUncaughtHandler;

  private UncaughtHandler()
  {
    mSystemUncaughtHandler = Thread.getDefaultUncaughtExceptionHandler();
  }

  public static void startCatcher()
  {
    Handler handler = new Handler(Looper.getMainLooper());
    handler.post(new UncaughtHandler());
  }

  /**
   * Debug aid: beats the main looper once a second; if it stops consuming
   * beats for more than six seconds, dumps the main thread's stack (plus the
   * top frame of every other thread) to logcat so a hang can be diagnosed
   * without root or an ANR trace file.
   */
  public static void startWatchdog()
  {
    final Thread main = Thread.currentThread();
    final java.util.concurrent.atomic.AtomicLong beat =
      new java.util.concurrent.atomic.AtomicLong(
        android.os.SystemClock.uptimeMillis());
    final Handler handler = new Handler(Looper.getMainLooper());
    final Runnable tick = new Runnable() {
      @Override
      public void run()
      {
        beat.set(android.os.SystemClock.uptimeMillis());
        handler.postDelayed(this, 1000);
      }
    };
    handler.post(tick);
    Thread watchdog = new Thread(() -> {
      long lastReport = 0;
      while (true) {
        try {
          Thread.sleep(2000);
        } catch (InterruptedException e) {
          return;
        }
        long now = android.os.SystemClock.uptimeMillis();
        long stall = now - beat.get();
        if (stall > 6000 && now - lastReport > 15000) {
          lastReport = now;
          StringBuilder sb = new StringBuilder();
          sb.append("MAIN HUNG ").append(stall).append("ms");
          StackTraceElement[] mine = main.getStackTrace();
          for (int i = 0; i < Math.min(mine.length, 25); i++) {
            sb.append("\n  main@").append(mine[i]);
          }
          for (java.util.Map.Entry<Thread, StackTraceElement[]> other :
               Thread.getAllStackTraces().entrySet()) {
            Thread th = other.getKey();
            if (th == main) continue;
            StackTraceElement[] ts = other.getValue();
            sb.append("\n  T ").append(th.getName()).append(' ')
              .append(th.getState());
            if (ts != null && ts.length > 0) {
              sb.append(" @ ").append(ts[0]);
            }
          }
          Log.e("Cell411", sb.toString());
        }
      }
    }, "main-watchdog");
    watchdog.setDaemon(true);
    watchdog.start();
  }

  static boolean canShowFailure()
  {
    try {
      BaseActivity activity = BaseApp.req().getCurrentActivity();
      return activity != null && !activity.isFinishing() && !activity.isDestroyed()
        && activity.getWindow() != null
        && activity.getWindow().getDecorView().isAttachedToWindow();
    } catch (Throwable ignored) {
      return false;
    }
  }

  public void uncaughtException(Thread thread, @Nonnull final Throwable e)
  {
    final int tid = 0;// = Process.myTid();
    final String threadName = thread.getName();
    ThreadUtil.onMain((Runnable) () ->
    {
      throw new BackgroundException(e, tid, threadName);
    });
  }

  @Override
  public void run()
  {
    Thread thread = Thread.currentThread();
    String name = thread.getName();
    try {
      thread.setName("UI Thread");
      // the following handler is used to catch exceptions thrown in
      // background threads
      Thread.setDefaultUncaughtExceptionHandler(this);

      while (!BaseApp.req().isDone()) {
        try {
          Looper.loop();
          Thread.setDefaultUncaughtExceptionHandler(mSystemUncaughtHandler);
          throw new RuntimeException("Main thread loop unexpectedly exited");
        } catch (BackgroundException e) {
          Throwable cause = e.getCause() == null ? e : e.getCause();
          Log.e("Cell411", "Running main loop", cause);
          handleException("Running main loop", cause);
        } catch (Throwable e) {
          Log.e("Cell411", "Running main loop", e);
          // A launch that throws leaves the activity resumed with no window.
          // Swallowing that becomes the "isn't responding" force-close,
          // because nothing can take a tap. Let Android restart the app.
          if (!canShowFailure()) {
            if (mSystemUncaughtHandler != null) {
              mSystemUncaughtHandler.uncaughtException(thread, e);
            }
            return;
          }
          handleException("Running main loop", e);
        }
      }
    } finally {
      thread.setName(name);
    }
  }
}
