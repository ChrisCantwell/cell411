package cell411.ui.map;

import android.view.View;
import android.widget.ImageButton;
import android.widget.TextView;

import com.parse.model.ParseObject;
import com.safearx.cell411.R;

import org.osmdroid.views.MapView;
import org.osmdroid.views.overlay.Marker;
import org.osmdroid.views.overlay.infowindow.InfoWindow;

import cell411.model.XPublicCell;

/**
 * Cell pin bubble: name + coverage label with the two actions Chris
 * asked for — "+" joins the cell, the eye opens its profile page.
 * One instance per marker (Marker's default window is shared statically
 * across all markers, which can show another marker's content).
 */
public class CellInfoWindow
  extends InfoWindow
{
  public interface Listener
  {
    void onJoinCell(XPublicCell cell);

    void onViewCell(XPublicCell cell);
  }

  private final XPublicCell mCell;
  private final boolean mInCell;
  private final Listener mListener;

  public CellInfoWindow(int layoutRes,
                        MapView map,
                        XPublicCell cell,
                        boolean inCell,
                        Listener listener)
  {
    super(layoutRes, map);
    mCell = cell;
    mInCell = inCell;
    mListener = listener;
  }

  @Override
  public void onOpen(Object object)
  {
    View view = mView;
    if (view == null) {
      return;
    }
    Marker marker = (object instanceof Marker) ? (Marker) object : null;
    TextView title = view.findViewById(R.id.mapInfoTitle);
    TextView sub = view.findViewById(R.id.mapInfoSub);
    if (title != null && marker != null) {
      title.setText(marker.getTitle());
    }
    if (sub != null && marker != null) {
      sub.setText(marker.getSubDescription());
    }
    ImageButton join = view.findViewById(R.id.mapInfoJoin);
    if (join != null) {
      // "+" only for cells Chris isn't in yet; membership comes from the
      // caller's relation query (members is a Parse Relation server-side).
      join.setVisibility(mInCell ? View.GONE : View.VISIBLE);
      join.setOnClickListener(v -> {
        close();
        if (mListener != null) {
          mListener.onJoinCell(mCell);
        }
      });
    }
    ImageButton eye = view.findViewById(R.id.mapInfoView);
    if (eye != null) {
      eye.setOnClickListener(v -> {
        close();
        if (mListener != null) {
          mListener.onViewCell(mCell);
        }
      });
    }
  }

  @Override
  public void onClose()
  {
    // Nothing to release; listeners die with this per-marker instance.
  }
}
