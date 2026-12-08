package cell411.ui.ride;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import com.safearx.cell411.R;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;

/** JVM tests for the pure ride formatting/state helpers. */
public class RideUiFormatTest
{
  @Test
  public void formatCostUsesCurrencyAndTwoDecimals()
  {
    assertEquals("$12.50", RideUiFormat.formatCost("$", 12.5));
    assertEquals("EUR0.00", RideUiFormat.formatCost("EUR", 0));
    assertEquals("$7.25", RideUiFormat.formatCost(null, 7.25));
    assertEquals("$7.25", RideUiFormat.formatCost("", 7.25));
  }

  @Test
  public void perDistanceConversionRoundTrips()
  {
    assertEquals(1.0, RideUiFormat.perMileToPerKm(1.609344), 1e-9);
    assertEquals(1.609344, RideUiFormat.perKmToPerMile(1.0), 1e-9);
    double perMile = 2.75;
    assertEquals(perMile,
      RideUiFormat.perKmToPerMile(RideUiFormat.perMileToPerKm(perMile)),
      1e-9);
  }

  @Test
  public void radiusSliderMapsOneToOneHundredMiles()
  {
    assertEquals(1, RideUiFormat.radiusMiles(0));
    assertEquals(100, RideUiFormat.radiusMiles(99));
    assertEquals(30, RideUiFormat.radiusMiles(29));
    // Out-of-range progress clamps instead of leaving the contract.
    assertEquals(1, RideUiFormat.radiusMiles(-5));
    assertEquals(100, RideUiFormat.radiusMiles(150));
    assertEquals(0, RideUiFormat.radiusProgress(1));
    assertEquals(99, RideUiFormat.radiusProgress(100));
    assertEquals(29, RideUiFormat.radiusProgress(30));
  }

  @Test
  public void parseCostHonorsTheServerBounds()
  {
    assertEquals(Double.valueOf(2.5), RideUiFormat.parseCost("2.5"));
    assertEquals(Double.valueOf(0.0), RideUiFormat.parseCost("0"));
    assertEquals(Double.valueOf(100000.0), RideUiFormat.parseCost("100000"));
    assertEquals(Double.valueOf(12.35), RideUiFormat.parseCost(" 12.35 "));
    assertNull(RideUiFormat.parseCost("-1"));
    assertNull(RideUiFormat.parseCost("100000.01"));
    assertNull(RideUiFormat.parseCost("abc"));
    assertNull(RideUiFormat.parseCost(""));
    assertNull(RideUiFormat.parseCost(null));
  }

  @Test
  public void currencyIsOneToEightCharacters()
  {
    assertTrue(RideUiFormat.validCurrency("$"));
    assertTrue(RideUiFormat.validCurrency("12345678"));
    assertFalse(RideUiFormat.validCurrency(null));
    assertFalse(RideUiFormat.validCurrency(""));
    assertFalse(RideUiFormat.validCurrency("   "));
    assertFalse(RideUiFormat.validCurrency("123456789"));
  }

  @Test
  public void noteAndReviewFieldLimitsMatchTheContract()
  {
    assertTrue(RideUiFormat.validNote(null));
    assertTrue(RideUiFormat.validNote(""));
    assertTrue(RideUiFormat.validNote(repeat('x', 1000)));
    assertFalse(RideUiFormat.validNote(repeat('x', 1001)));

    assertFalse(RideUiFormat.validReviewTitle(null));
    assertFalse(RideUiFormat.validReviewTitle("  "));
    assertTrue(RideUiFormat.validReviewTitle("Great"));
    assertTrue(RideUiFormat.validReviewTitle(repeat('t', 120)));
    assertFalse(RideUiFormat.validReviewTitle(repeat('t', 121)));

    assertTrue(RideUiFormat.validReviewComment(null));
    assertTrue(RideUiFormat.validReviewComment(repeat('c', 2000)));
    assertFalse(RideUiFormat.validReviewComment(repeat('c', 2001)));
  }

  @Test
  public void starsFillFromTheLeftAndClamp()
  {
    assertEquals("\u2605\u2605\u2605\u2606\u2606", RideUiFormat.stars(3));
    assertEquals("\u2605\u2606\u2606\u2606\u2606", RideUiFormat.stars(0));
    assertEquals("\u2605\u2605\u2605\u2605\u2605", RideUiFormat.stars(9));
  }

  @Test
  public void averageRatingRoundsToTenths()
  {
    assertEquals(0.0, RideUiFormat.averageRating(null), 0);
    assertEquals(0.0,
      RideUiFormat.averageRating(Collections.emptyList()), 0);
    assertEquals(4.5,
      RideUiFormat.averageRating(Arrays.asList(5, 4)), 1e-9);
    assertEquals(4.3,
      RideUiFormat.averageRating(Arrays.asList(5, 4, 4)), 1e-9);
    assertEquals(4.0,
      RideUiFormat.averageRating(Arrays.asList(4, null)), 1e-9);
  }

  @Test
  public void wireStatusesMapToLabels()
  {
    assertEquals(R.string.ride_status_pending,
      RideUiFormat.requestStatusText("Pending"));
    assertEquals(R.string.ride_status_pending,
      RideUiFormat.requestStatusText(null));
    assertEquals(R.string.ride_status_selected,
      RideUiFormat.requestStatusText("Selected"));
    assertEquals(R.string.ride_status_cancelled,
      RideUiFormat.requestStatusText("Cancelled"));

    assertEquals(R.string.ride_offer_status_waiting,
      RideUiFormat.responseStatusText("WAITING"));
    assertEquals(R.string.ride_offer_status_waiting,
      RideUiFormat.responseStatusText(null));
    assertEquals(R.string.ride_offer_status_confirmed,
      RideUiFormat.responseStatusText("CONFIRMED"));
    assertEquals(R.string.ride_offer_status_rejected,
      RideUiFormat.responseStatusText("REJECTED"));
  }

  @Test
  public void estimateOfferUsesTheSharedRideMath()
  {
    double estimate = RideUiFormat.estimateOffer(2.0, 0.2, 2.0, 1000.0);
    assertEquals(cell411.model.RidePricing.estimateCost(2.0, 0.2, 2.0, 1000.0),
      estimate, 1e-9);
  }

  private static String repeat(char c, int count)
  {
    StringBuilder sb = new StringBuilder(count);
    for (int i = 0; i < count; i++) {
      sb.append(c);
    }
    return sb.toString();
  }
}
