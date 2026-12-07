//
//  C411AreaGeocoder.m
//  cell411
//
//  Port of cell411.geocode.AreaGeocoder (Android). Keep the Nominatim request
//  parameters, ring extraction, decimation, and bbox radius identical across
//  platforms so both clients derive the same coverage from the same query.
//

#import "C411AreaGeocoder.h"
#import <Parse/Parse.h>

static NSString *const kEndpoint = @"https://nominatim.openstreetmap.org/search";
static NSString *const kUserAgent = @"Cell411-iOS/1.0 (https://getcell411.com)";
/// Rings are decimated to this many points to keep Parse objects small.
static const NSUInteger kMaxRingPoints = 1500;

#pragma mark - Result

@implementation C411AreaGeocoderResult

- (BOOL)hasBoundary
{
    return self.ring.count >= 3;
}

- (NSString *)summary
{
    if ([self hasBoundary]) {
        return [NSString stringWithFormat:@"%@ (%@, boundary)", self.label, self.kind];
    }
    int km = (int)lround(self.radiusMeters / 1000.0);
    return [NSString stringWithFormat:@"%@ (%@, ~%d km)", self.label, self.kind, MAX(km, 1)];
}

@end

#pragma mark - Pure helpers

/// Parses Nominatim's string-or-number coordinates; returns NO on garbage.
static BOOL ReadDouble(id value, double *out)
{
    if ([value isKindOfClass:[NSNumber class]]) {
        *out = [value doubleValue];
        return YES;
    }
    if ([value isKindOfClass:[NSString class]]) {
        NSString *text = (NSString *)value;
        if (text.length == 0) {
            return NO;
        }
        NSScanner *scanner = [NSScanner scannerWithString:text];
        double parsed = 0;
        if (![scanner scanDouble:&parsed] || !scanner.isAtEnd) {
            return NO;
        }
        *out = parsed;
        return YES;
    }
    return NO;
}

static NSString *ReadNonEmptyString(id value)
{
    if ([value isKindOfClass:[NSString class]] && [(NSString *)value length] > 0) {
        return (NSString *)value;
    }
    return nil;
}

/// Signed polygon area (lon/lat plane) — only used to compare ring sizes.
static double Shoelace(NSArray<PFGeoPoint *> *ring)
{
    double sum = 0;
    NSUInteger n = ring.count;
    for (NSUInteger i = 0, j = n - 1; i < n; j = i++) {
        sum += (ring[j].longitude * ring[i].latitude) - (ring[i].longitude * ring[j].latitude);
    }
    return sum / 2.0;
}

/// Evenly strides a ring down to at most max points.
static NSArray<PFGeoPoint *> *Decimate(NSArray<PFGeoPoint *> *ring, NSUInteger max)
{
    if (ring.count <= max) {
        return ring;
    }
    NSMutableArray<PFGeoPoint *> *out = [NSMutableArray arrayWithCapacity:max];
    NSUInteger stride = (NSUInteger)ceil(ring.count / (double)max);
    for (NSUInteger i = 0; i < ring.count; i += stride) {
        [out addObject:ring[i]];
    }
    return out.count >= 3 ? out : [ring subarrayWithRange:NSMakeRange(0, max)];
}

static NSArray<PFGeoPoint *> *ReadOuterRing(id coords)
{
    if (![coords isKindOfClass:[NSArray class]]) {
        return nil;
    }
    NSMutableArray<PFGeoPoint *> *ring = [NSMutableArray array];
    for (id element in (NSArray *)coords) {
        if (![element isKindOfClass:[NSArray class]] || [(NSArray *)element count] < 2) {
            continue;
        }
        NSArray *point = (NSArray *)element;
        double lon = 0, lat = 0;
        if (!ReadDouble(point[0], &lon) || !ReadDouble(point[1], &lat)) {
            continue;
        }
        [ring addObject:[PFGeoPoint geoPointWithLatitude:lat longitude:lon]];
        /// Skip malformed vertices, matching Android's readOuterRing().
    }
    return ring;
}

/// Extracts the outer boundary ring from a GeoJSON geometry. For MultiPolygon,
/// the largest ring wins. Returns nil for Point/Line/no geometry (caller falls
/// back to radius).
static NSArray<PFGeoPoint *> *ReadRing(NSDictionary *geometry)
{
    if (![geometry isKindOfClass:[NSDictionary class]]) {
        return nil;
    }
    NSString *type = ReadNonEmptyString(geometry[@"type"]) ?: @"";
    id coordinates = geometry[@"coordinates"];
    if (![coordinates isKindOfClass:[NSArray class]]) {
        return nil;
    }
    NSArray<PFGeoPoint *> *ring = nil;
    if ([type isEqualToString:@"Polygon"]) {
        NSArray *outer = [(NSArray *)coordinates firstObject];
        ring = ReadOuterRing(outer);
    }
    else if ([type isEqualToString:@"MultiPolygon"]) {
        double bestArea = -1;
        for (id polygon in (NSArray *)coordinates) {
            if (![polygon isKindOfClass:[NSArray class]]) {
                continue;
            }
            NSArray<PFGeoPoint *> *candidate = ReadOuterRing([(NSArray *)polygon firstObject]);
            if (candidate == nil) {
                continue;
            }
            double area = fabs(Shoelace(candidate));
            if (area > bestArea) {
                bestArea = area;
                ring = candidate;
            }
        }
    }
    else {
        return nil;
    }
    if (ring.count < 3) {
        return nil;
    }
    return Decimate(ring, kMaxRingPoints);
}

/// Conservative radius (meters) covering the Nominatim bounding box:
/// [south, north, west, east], farthest corner from the center.
static double RadiusFromBbox(id bboxValue, PFGeoPoint *center)
{
    if (![bboxValue isKindOfClass:[NSArray class]] || [(NSArray *)bboxValue count] < 4) {
        return 0;
    }
    NSArray *bbox = (NSArray *)bboxValue;
    double south = 0, north = 0, west = 0, east = 0;
    if (!ReadDouble(bbox[0], &south) || !ReadDouble(bbox[1], &north) ||
        !ReadDouble(bbox[2], &west) || !ReadDouble(bbox[3], &east)) {
        return 0;
    }
    double corners[4][2] = {{south, west}, {south, east}, {north, west}, {north, east}};
    double worst = 0;
    for (int i = 0; i < 4; i++) {
        PFGeoPoint *point = [PFGeoPoint geoPointWithLatitude:corners[i][0] longitude:corners[i][1]];
        worst = MAX(worst, [center distanceInKilometersTo:point]);
    }
    return worst * 1000.0;
}

static C411AreaGeocoderResult *ParseEntry(NSDictionary *entry)
{
    if (![entry isKindOfClass:[NSDictionary class]]) {
        return nil;
    }
    double latitude = 0, longitude = 0;
    if (!ReadDouble(entry[@"lat"], &latitude) || !ReadDouble(entry[@"lon"], &longitude)) {
        return nil;
    }
    PFGeoPoint *center = [PFGeoPoint geoPointWithLatitude:latitude longitude:longitude];

    NSString *display = ReadNonEmptyString(entry[@"display_name"]);
    if (display == nil) {
        return nil;
    }
    NSString *label = [[display componentsSeparatedByString:@","][0] stringByTrimmingCharactersInSet:
                       [NSCharacterSet whitespaceCharacterSet]];
    NSString *kind = ReadNonEmptyString(entry[@"type"]);
    if (kind == nil) {
        kind = ReadNonEmptyString(entry[@"class"]) ?: @"area";
    }

    C411AreaGeocoderResult *result = [[C411AreaGeocoderResult alloc] init];
    result.label = label;
    result.fullName = display;
    result.kind = kind;
    result.center = center;
    result.ring = ReadRing(entry[@"geojson"]);
    result.radiusMeters = RadiusFromBbox(entry[@"boundingbox"], center);
    return result;
}

#pragma mark - C411AreaGeocoder

@implementation C411AreaGeocoder

+ (NSURLSessionDataTask *)search:(NSString *)query
                      completion:(void (^)(NSArray<C411AreaGeocoderResult *> *_Nullable,
                                           NSError *_Nullable))completion
{
    NSURLComponents *components = [NSURLComponents componentsWithString:kEndpoint];
    components.queryItems = @[
        [NSURLQueryItem queryItemWithName:@"q" value:query],
        [NSURLQueryItem queryItemWithName:@"format" value:@"jsonv2"],
        [NSURLQueryItem queryItemWithName:@"polygon_geojson" value:@"1"],
        [NSURLQueryItem queryItemWithName:@"addressdetails" value:@"0"],
        [NSURLQueryItem queryItemWithName:@"limit" value:@"5"],
    ];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:components.URL];
    [request setValue:kUserAgent forHTTPHeaderField:@"User-Agent"];
    [request setHTTPMethod:@"GET"];

    NSURLSessionDataTask *task = [[NSURLSession sharedSession]
        dataTaskWithRequest:request
          completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
              if (error != nil) {
                  completion(nil, error);
                  return;
              }
              NSInteger status = [response isKindOfClass:[NSHTTPURLResponse class]]
                  ? [(NSHTTPURLResponse *)response statusCode]
                  : 0;
              if (status < 200 || status > 299) {
                  NSString *reason = [NSString stringWithFormat:@"Geocoder HTTP %ld", (long)status];
                  completion(nil, [NSError errorWithDomain:@"C411AreaGeocoder"
                                                      code:status
                                                  userInfo:@{NSLocalizedDescriptionKey: reason}]);
                  return;
              }
              if (data == nil) {
                  completion(@[], nil);
                  return;
              }
              NSString *body = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
              completion([self parseResults:body], nil);
          }];
    [task resume];
    return task;
}

+ (NSArray<C411AreaGeocoderResult *> *)parseResults:(NSString *)json
{
    NSMutableArray<C411AreaGeocoderResult *> *results = [NSMutableArray array];
    if (json.length == 0) {
        return results;
    }
    NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
    id array = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
    if (![array isKindOfClass:[NSArray class]]) {
        return results;
    }
    for (id entry in (NSArray *)array) {
        C411AreaGeocoderResult *result = ParseEntry(entry);
        if (result != nil) {
            [results addObject:result];
        }
    }
    return results;
}

+ (NSArray<PFGeoPoint *> *)decimate:(NSArray<PFGeoPoint *> *)ring max:(NSUInteger)max
{
    return Decimate(ring, max);
}

@end
