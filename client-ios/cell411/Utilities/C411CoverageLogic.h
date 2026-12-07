//
//  C411CoverageLogic.h
//  cell411
//
//  Coverage math for public cells. Mirrors cell411.model.CoverageLogic on
//  Android exactly so both clients agree on which cells cover a location.
//
//  Wire contract (flat keys on PublicCell):
//    coverage      NSString  "circle" | "area"; absent = legacy 50-mile disk
//    radiusMeters  NSNumber  explicit radius, or the area fallback radius
//    areaName      NSString  jurisdiction label ("Anne Arundel County, MD")
//    bounds        NSArray   ring of GeoPoint dicts (see +boundsValueFromRing:)
//

#import <Foundation/Foundation.h>

@class PFGeoPoint;
@class PFObject;

NS_ASSUME_NONNULL_BEGIN

@interface C411CoverageLogic : NSObject

/// Wire value for PublicCell "coverage": circle mode.
+ (NSString *)circleMode;

/// Wire value for PublicCell "coverage": jurisdictional boundary mode.
+ (NSString *)areaMode;

/// Historical hard-coded gate for cells created before coverage existed.
+ (double)legacyRadiusMiles;

#pragma mark - Wire serialization

/**
 Parses the PublicCell "bounds" value into a ring of PFGeoPoints. Accepts the
 wire shape (GeoPoint dicts) and any PFGeoPoint entries the SDK may return.
 Returns nil when absent or unreadable, matching Android's getBounds().
 */
+ (nullable NSArray<PFGeoPoint *> *)ringFromBoundsValue:(nullable id)value;

/**
 Serializes a ring into the wire shape stored in PublicCell "bounds": an array
 of {"__type":"GeoPoint","latitude":..,"longitude":..} dicts. Returns nil for
 an empty/nil ring (the key should then be removed), matching Android's
 setBounds().
 */
+ (nullable NSArray<NSDictionary *> *)boundsValueFromRing:(nullable NSArray<PFGeoPoint *> *)ring;

#pragma mark - Coverage math

/**
 Mirrors CoverageLogic.covers(): a boundary ring is authoritative when it has
 3+ points; circle and area-with-fallback cells check the explicit radius;
 anything else falls back to the historical 50-mile disk. Returns NO when me is
 nil.
 */
+ (BOOL)coversMode:(nullable NSString *)mode
            center:(nullable PFGeoPoint *)center
      radiusMeters:(nullable NSNumber *)radiusMeters
              ring:(nullable NSArray<PFGeoPoint *> *)ring
                me:(nullable PFGeoPoint *)me;

/// Convenience over the four PublicCell keys. Mirrors XPublicCell.coversLocation().
+ (BOOL)coversLocation:(nullable PFGeoPoint *)me onCell:(PFObject *)cell;

/// Ray-casting point-in-polygon on lon/lat. Ring need not repeat its first point.
+ (BOOL)point:(PFGeoPoint)point inRing:(NSArray<PFGeoPoint *> *)ring;

/// Approximate ring extent in meters: farthest bounding-box corner from center.
/// Used for query prefilters (mirrors AreaGeocoder.radiusFromBbox semantics).
+ (double)ringRadiusMeters:(nullable NSArray<PFGeoPoint *> *)ring
                    center:(nullable PFGeoPoint *)center;

/// How far this cell's coverage can reach from its center, in meters: ring
/// extent for area cells with boundaries, radiusMeters for explicit radii,
/// 50 miles for legacy cells.
+ (double)coverageReachMetersForMode:(nullable NSString *)mode
                              center:(nullable PFGeoPoint *)center
                        radiusMeters:(nullable NSNumber *)radiusMeters
                                ring:(nullable NSArray<PFGeoPoint *> *)ring;

/// Even ring of points approximating a circle (map rendering helper).
+ (NSArray<PFGeoPoint *> *)circleRingAround:(PFGeoPoint *)center
                               radiusMeters:(double)radiusMeters
                                   segments:(NSUInteger)segments;

/// Coverage-first label for cell list rows (mirrors CellLabels.coverageLabel
/// on Android): area name for jurisdiction cells, explicit radius for circle
/// cells, live distance for legacy cells that only carry a center point.
+ (NSString *)coverageLabelForCell:(PFObject *)cell
                        myLocation:(nullable PFGeoPoint *)myLocation;

/// Human-readable distance/radius label, e.g. "5.2 mi" or "800 m".
+ (NSString *)formatMeters:(double)meters;

@end

NS_ASSUME_NONNULL_END
