//
//  C411CoverageLogic.m
//  cell411
//
//  Mirrors cell411.model.CoverageLogic (Android). Keep the mode semantics and
//  point-in-polygon math identical across platforms.
//

#import "C411CoverageLogic.h"
#import <Parse/Parse.h>

/// PublicCell wire keys (flat on the object; see XPublicCell on Android).
static NSString *const kCoverageKey = @"coverage";
static NSString *const kRadiusMetersKey = @"radiusMeters";
static NSString *const kAreaNameKey = @"areaName";
static NSString *const kBoundsKey = @"bounds";

@implementation C411CoverageLogic

+ (NSString *)circleMode
{
    return @"circle";
}

+ (NSString *)areaMode
{
    return @"area";
}

+ (double)legacyRadiusMiles
{
    return 50.0;
}

#pragma mark - Wire serialization

+ (NSArray<PFGeoPoint *> *)ringFromBoundsValue:(id)value
{
    if (![value isKindOfClass:[NSArray class]]) {
        return nil;
    }
    NSArray *arr = (NSArray *)value;
    NSMutableArray<PFGeoPoint *> *ring = [NSMutableArray arrayWithCapacity:arr.count];
    for (id element in arr) {
        if ([element isKindOfClass:[PFGeoPoint class]]) {
            [ring addObject:(PFGeoPoint *)element];
        }
        else if ([element isKindOfClass:[NSDictionary class]]) {
            NSDictionary *json = (NSDictionary *)element;
            id latValue = json[@"latitude"];
            id lonValue = json[@"longitude"];
            if (![latValue isKindOfClass:[NSNumber class]] || ![lonValue isKindOfClass:[NSNumber class]]) {
                continue;
            }
            [ring addObject:[PFGeoPoint geoPointWithLatitude:[latValue doubleValue]
                                                  longitude:[lonValue doubleValue]]];
        }
        /// Skip malformed ring entries, matching Android's getBounds().
    }
    return ring.count > 0 ? ring : nil;
}

+ (NSArray<NSDictionary *> *)boundsValueFromRing:(NSArray<PFGeoPoint *> *)ring
{
    if (ring.count == 0) {
        return nil;
    }
    NSMutableArray<NSDictionary *> *arr = [NSMutableArray arrayWithCapacity:ring.count];
    for (PFGeoPoint *point in ring) {
        if (![point isKindOfClass:[PFGeoPoint class]]) {
            continue;
        }
        [arr addObject:@{@"__type": @"GeoPoint",
                         @"latitude": @(point.latitude),
                         @"longitude": @(point.longitude)}];
    }
    return arr.count > 0 ? arr : nil;
}

#pragma mark - Coverage math

+ (BOOL)coversMode:(NSString *)mode
            center:(PFGeoPoint *)center
      radiusMeters:(NSNumber *)radiusMeters
              ring:(NSArray<PFGeoPoint *> *)ring
                me:(PFGeoPoint *)me
{
    if (me == nil) {
        return NO;
    }
    BOOL area = [[self areaMode] isEqualToString:mode];
    if (area && ring.count >= 3) {
        /// A boundary is authoritative: inside covers, outside does not — even
        /// when the point would have fallen inside the legacy 50-mile disk.
        return [self point:me inRing:ring];
    }
    BOOL isCircle = [[self circleMode] isEqualToString:mode];
    if ((isCircle || area) && center != nil && radiusMeters != nil && radiusMeters.doubleValue > 0) {
        return [center distanceInKilometersTo:me] * 1000.0 <= radiusMeters.doubleValue;
    }
    /// Legacy: no usable coverage data -> historical 50-mile disk.
    if (center == nil) {
        return NO;
    }
    return [center distanceInMilesTo:me] < [self legacyRadiusMiles];
}

+ (BOOL)coversLocation:(PFGeoPoint *)me onCell:(PFObject *)cell
{
    if (cell == nil) {
        return NO;
    }
    return [self coversMode:cell[kCoverageKey]
                     center:[self geoPointFromValue:cell[@"location"]]
               radiusMeters:[self numberFromValue:cell[kRadiusMetersKey]]
                       ring:[self ringFromBoundsValue:cell[kBoundsKey]]
                         me:me];
}

+ (BOOL)point:(PFGeoPoint)point inRing:(NSArray<PFGeoPoint *> *)ring
{
    if (point == nil || ring.count < 3) {
        return NO;
    }
    double x = point.longitude;
    double y = point.latitude;
    BOOL inside = NO;
    NSUInteger n = ring.count;
    for (NSUInteger i = 0, j = n - 1; i < n; j = i++) {
        PFGeoPoint *pi = ring[i];
        PFGeoPoint *pj = ring[j];
        double xi = pi.longitude, yi = pi.latitude;
        double xj = pj.longitude, yj = pj.latitude;
        BOOL intersect = ((yi > y) != (yj > y)) &&
            (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
        if (intersect) {
            inside = !inside;
        }
    }
    return inside;
}

#pragma mark - Query and render helpers

+ (double)ringRadiusMeters:(NSArray<PFGeoPoint *> *)ring center:(PFGeoPoint *)center
{
    if (ring.count == 0 || center == nil) {
        return 0;
    }
    double south = 90, north = -90, west = 180, east = -180;
    for (PFGeoPoint *point in ring) {
        south = MIN(south, point.latitude);
        north = MAX(north, point.latitude);
        west = MIN(west, point.longitude);
        east = MAX(east, point.longitude);
    }
    /// Conservative radius covering the ring's bounding box: farthest corner
    /// from the center (mirrors AreaGeocoder.radiusFromBbox on Android).
    double corners[4][2] = {{south, west}, {south, east}, {north, west}, {north, east}};
    double worst = 0;
    for (int i = 0; i < 4; i++) {
        PFGeoPoint *corner = [PFGeoPoint geoPointWithLatitude:corners[i][0] longitude:corners[i][1]];
        worst = MAX(worst, [center distanceInKilometersTo:corner]);
    }
    return worst * 1000.0;
}

+ (double)coverageReachMetersForMode:(NSString *)mode
                              center:(PFGeoPoint *)center
                        radiusMeters:(NSNumber *)radiusMeters
                                ring:(NSArray<PFGeoPoint *> *)ring
{
    if ([[self areaMode] isEqualToString:mode] && ring.count >= 3) {
        double reach = [self ringRadiusMeters:ring center:center];
        return reach > 0 ? reach : [self legacyRadiusMiles] * 1609.344;
    }
    if (radiusMeters.doubleValue > 0) {
        return radiusMeters.doubleValue;
    }
    return [self legacyRadiusMiles] * 1609.344;
}

+ (NSArray<PFGeoPoint *> *)circleRingAround:(PFGeoPoint *)center
                               radiusMeters:(double)radiusMeters
                                   segments:(NSUInteger)segments
{
    if (center == nil || radiusMeters <= 0 || segments < 3) {
        return @[];
    }
    double lat = center.latitude * M_PI / 180.0;
    double lon = center.longitude * M_PI / 180.0;
    double angular = radiusMeters / 6371000.0;
    NSMutableArray<PFGeoPoint *> *ring = [NSMutableArray arrayWithCapacity:segments];
    for (NSUInteger i = 0; i < segments; i++) {
        double bearing = 2.0 * M_PI * i / segments;
        double pointLat = asin(sin(lat) * cos(angular) + cos(lat) * sin(angular) * cos(bearing));
        double pointLon = lon + atan2(sin(bearing) * sin(angular) * cos(lat),
                                      cos(angular) - sin(lat) * sin(pointLat));
        [ring addObject:[PFGeoPoint geoPointWithLatitude:pointLat * 180.0 / M_PI
                                              longitude:pointLon * 180.0 / M_PI]];
    }
    return ring;
}

#pragma mark - Coverage-first labels

+ (NSString *)coverageLabelForCell:(PFObject *)cell myLocation:(PFGeoPoint *)myLocation
{
    if (cell == nil) {
        return @"";
    }
    NSString *mode = cell[kCoverageKey];
    NSNumber *radius = [self numberFromValue:cell[kRadiusMetersKey]];
    if ([[self areaMode] isEqualToString:mode]) {
        NSString *name = cell[kAreaNameKey];
        if ([name isKindOfClass:[NSString class]] && name.length > 0) {
            return name;
        }
        return radius.doubleValue > 0 ? [self formatMeters:radius.doubleValue] : @"";
    }
    if (radius.doubleValue > 0) {
        return [self formatMeters:radius.doubleValue];
    }
    /// Legacy pre-coverage cell: live distance to its center.
    PFGeoPoint *center = [self geoPointFromValue:cell[@"location"]]
        ?: [self geoPointFromValue:cell[@"geoTag"]];
    if (myLocation != nil && center != nil) {
        return [self formatMeters:[myLocation distanceInKilometersTo:center] * 1000.0];
    }
    return @"";
}

+ (NSString *)formatMeters:(double)meters
{
    if (meters >= 804.672) {
        ///Half a mile and up -> miles, one decimal
        double miles = meters / 1609.344;
        return [NSString stringWithFormat:@"%.1f mi", round(miles * 10.0) / 10.0];
    }
    return [NSString stringWithFormat:@"%d m", (int)lround(meters)];
}

#pragma mark - Value coercion

+ (PFGeoPoint *)geoPointFromValue:(id)value
{
    if ([value isKindOfClass:[PFGeoPoint class]]) {
        return (PFGeoPoint *)value;
    }
    return nil;
}

+ (NSNumber *)numberFromValue:(id)value
{
    if ([value isKindOfClass:[NSNumber class]]) {
        return (NSNumber *)value;
    }
    return nil;
}

@end
