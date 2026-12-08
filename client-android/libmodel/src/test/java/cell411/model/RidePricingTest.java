package cell411.model;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/**
 * Pure ride math: the cost suggestion the driver's offer is pre-filled with,
 * and the "lat,lng" wire parsing shared with the server and iOS.
 */
public class RidePricingTest
{
  private static final double ONE_MILE_METERS = 1609.344;

  @Test
  public void estimatesMatchPickupPlusTimePlusDistance()
  {
    // One straight-line mile = 1.3 road miles at 25 mph = 3.12 minutes.
    assertEquals(1.0, RidePricing.miles(ONE_MILE_METERS), 1e-9);
    assertEquals(1.3, RidePricing.roadMiles(ONE_MILE_METERS), 1e-9);
    assertEquals(3.12, RidePricing.minutes(ONE_MILE_METERS), 1e-9);
    // 5 pickup + 1/min * 3.12 min + 2/mi * 1.3 mi = 10.72.
    assertEquals(10.72, RidePricing.estimateCost(5, 1, 2, ONE_MILE_METERS), 1e-9);
    assertEquals(5.0, RidePricing.estimateCost(5, 0, 0, 0), 1e-9);
    assertEquals(0.0, RidePricing.estimateCost(0, 0, 0, ONE_MILE_METERS), 1e-9);
  }

  @Test
  public void estimatesNeverGoNegativeOrNan()
  {
    assertEquals(0.0, RidePricing.estimateCost(-1, 0, 0, ONE_MILE_METERS), 1e-9);
    assertEquals(0.0, RidePricing.estimateCost(Double.NaN, 0, 0, ONE_MILE_METERS), 1e-9);
    assertEquals(0.0, RidePricing.estimateCost(5, 1, 2, Double.NaN), 1e-9);
    assertEquals(0.0, RidePricing.estimateCost(Double.POSITIVE_INFINITY, 0, 0, 0), 1e-9);
  }

  @Test
  public void dropLocationKeepsTheWireFormat()
  {
    assertEquals("39.900000,-75.100000", RidePricing.formatLatLon(39.9, -75.1));
    double[] parsed = RidePricing.parseDropLatLon("39.9,-75.1");
    assertTrue(parsed != null);
    if (parsed != null) {
      assertEquals(39.9, parsed[0], 1e-9);
      assertEquals(-75.1, parsed[1], 1e-9);
    }
    double[] padded = RidePricing.parseDropLatLon("  0.0,180.0  ");
    assertTrue(padded != null);
    double[] roundTrip = RidePricing.parseDropLatLon(RidePricing.formatLatLon(-33.8688, 151.2093));
    assertTrue(roundTrip != null);
    if (roundTrip != null) {
      assertEquals(-33.8688, roundTrip[0], 1e-6);
      assertEquals(151.2093, roundTrip[1], 1e-6);
    }
  }

  @Test
  public void malformedDropLocationsAreRejected()
  {
    assertNull(RidePricing.parseDropLatLon(null));
    assertNull(RidePricing.parseDropLatLon(""));
    assertNull(RidePricing.parseDropLatLon("over there"));
    assertNull(RidePricing.parseDropLatLon("91,0"));
    assertNull(RidePricing.parseDropLatLon("0,181"));
    assertNull(RidePricing.parseDropLatLon("1,2,3"));
    assertNull(RidePricing.parseDropLatLon("abc,def"));
  }

  @Test
  public void distanceIsGreatCircleAndSymmetric()
  {
    assertEquals(0.0, RidePricing.distanceMeters(40, -75, 40, -75), 1e-6);
    double oneDegree = RidePricing.distanceMeters(40, -75, 41, -75);
    assertTrue("one latitude degree is about 111km: " + oneDegree,
               oneDegree > 110000 && oneDegree < 112000);
    double forward = RidePricing.distanceMeters(40, -75, 40.5, -74.5);
    double backward = RidePricing.distanceMeters(40.5, -74.5, 40, -75);
    assertEquals(forward, backward, 1e-6);
  }
}
