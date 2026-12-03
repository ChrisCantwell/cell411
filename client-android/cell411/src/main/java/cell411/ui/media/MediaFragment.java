package cell411.ui.media;

import android.content.Context;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import cell411.streaming.LocalMediaStore;
import cell411.ui.base.ModelBaseFragment;
import com.safearx.cell411.R;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * The user's window onto media the app created on this device: photos captured
 * with the in-app camera flow and videos recorded while streaming. Everything
 * here is listed, viewable, shareable and deletable by the user; the app never
 * expires or deletes it (see docs/local-media.md).
 */
public class MediaFragment
  extends ModelBaseFragment
{
  private TextView mTitle;
  private LinearLayout mList;

  public MediaFragment() {
    super(R.layout.fragment_media);
  }

  @Override
  public void onViewCreated(View view, Bundle savedInstanceState) {
    super.onViewCreated(view, savedInstanceState);
    mTitle = view.findViewById(R.id.media_title);
    mList = view.findViewById(R.id.media_list);
    render();
  }

  @Override
  public void onResume() {
    super.onResume();
    // The nav stack reuses this view on revisit, so a fresh scan here is what
    // makes new recordings and outside deletions appear without restarting.
    if (mList != null) {
      render();
    }
  }

  private void render() {
    Context ctx = requireContext();
    List<LocalMediaStore.Item> items = LocalMediaStore.list(
        ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES),
        ctx.getExternalFilesDir(Environment.DIRECTORY_MOVIES));
    mList.removeAllViews();
    if (items.isEmpty()) {
      mTitle.setText(R.string.media_none);
      return;
    }
    mTitle.setText(ctx.getString(R.string.media_title_fmt, items.size(),
        LocalMediaStore.humanSize(LocalMediaStore.totalBytes(items))));
    SimpleDateFormat when = new SimpleDateFormat("MMM d, yyyy h:mm a", Locale.US);
    for (LocalMediaStore.Item item : items) {
      mList.addView(row(ctx, item, when));
    }
  }

  private View row(Context ctx, LocalMediaStore.Item item, SimpleDateFormat when) {
    LinearLayout row = new LinearLayout(ctx);
    row.setOrientation(LinearLayout.VERTICAL);
    int pad = dp(12);
    row.setPadding(pad / 2, pad, pad / 2, pad);

    TextView line1 = new TextView(ctx);
    String kind = item.kind == LocalMediaStore.Kind.PHOTO
        ? getString(R.string.media_kind_photo) : getString(R.string.media_kind_video);
    line1.setText(kind + "  " + item.file.getName());
    line1.setTextSize(15);

    TextView line2 = new TextView(ctx);
    line2.setText(LocalMediaStore.humanSize(item.bytes) + "  ·  "
        + when.format(new Date(item.modified)));
    line2.setTextSize(12);

    row.addView(line1);
    row.addView(line2);
    row.setOnClickListener(v -> MediaActionsDialog.show(ctx, item, this::render));
    return row;
  }

  private int dp(int value) {
    return Math.round(value * getResources().getDisplayMetrics().density);
  }
}
