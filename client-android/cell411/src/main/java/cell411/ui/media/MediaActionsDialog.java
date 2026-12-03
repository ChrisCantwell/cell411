package cell411.ui.media;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.Toast;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.FileProvider;
import cell411.streaming.LocalMediaStore;
import com.safearx.cell411.R;

/**
 * View / share / delete one locally stored media file from the Media screen.
 *
 * <p>Play and Share go through the app FileProvider, so a file only leaves the
 * device by deliberate user action. Delete removes the local file only:
 * Cell411 hosts no video and deletes nothing remotely.
 */
public final class MediaActionsDialog {
  private static final String AUTHORITY = "com.safearx.cell411.file.provider";

  private MediaActionsDialog() {
  }

  public static void show(Context ctx, LocalMediaStore.Item item, Runnable onChanged) {
    new AlertDialog.Builder(ctx)
        .setTitle(item.file.getName())
        .setItems(new CharSequence[] {
            ctx.getString(R.string.media_view),
            ctx.getString(R.string.media_share),
            ctx.getString(R.string.media_delete)
        }, (d, which) -> {
          if (which == 0) {
            view(ctx, item);
          } else if (which == 1) {
            share(ctx, item);
          } else {
            confirmDelete(ctx, item, onChanged);
          }
        })
        .setNegativeButton(android.R.string.cancel, null)
        .show();
  }

  private static String mime(LocalMediaStore.Item item) {
    return item.kind == LocalMediaStore.Kind.VIDEO ? "video/mp4" : "image/jpeg";
  }

  private static void view(Context ctx, LocalMediaStore.Item item) {
    Intent i = new Intent(Intent.ACTION_VIEW);
    i.setDataAndType(uriFor(ctx, item), mime(item));
    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    try {
      ctx.startActivity(i);
    } catch (ActivityNotFoundException e) {
      Toast.makeText(ctx, R.string.media_unavailable, Toast.LENGTH_SHORT).show();
    }
  }

  private static void share(Context ctx, LocalMediaStore.Item item) {
    Intent i = new Intent(Intent.ACTION_SEND);
    i.setType(mime(item));
    i.putExtra(Intent.EXTRA_STREAM, uriFor(ctx, item));
    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    try {
      ctx.startActivity(Intent.createChooser(i, ctx.getString(R.string.media_share)));
    } catch (ActivityNotFoundException e) {
      Toast.makeText(ctx, R.string.media_unavailable, Toast.LENGTH_SHORT).show();
    }
  }

  private static void confirmDelete(Context ctx, LocalMediaStore.Item item, Runnable onChanged) {
    new AlertDialog.Builder(ctx)
        .setTitle(R.string.media_delete)
        .setMessage(R.string.media_delete_confirm)
        .setPositiveButton(R.string.media_delete, (d, w) -> {
          if (LocalMediaStore.deleteQuietly(item.file)) {
            Toast.makeText(ctx, R.string.media_deleted, Toast.LENGTH_SHORT).show();
          }
          onChanged.run();
        })
        .setNegativeButton(android.R.string.cancel, null)
        .show();
  }

  private static Uri uriFor(Context ctx, LocalMediaStore.Item item) {
    return FileProvider.getUriForFile(ctx, AUTHORITY, item.file);
  }
}
