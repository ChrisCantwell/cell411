//
//  C411AreaGeocoder.h
//  cell411
//
//  Resolves a jurisdiction name ("Anne Arundel County, MD", "Arnold, MD",
//  "Maryland") to a center point and, when OpenStreetMap has one, a boundary
//  ring a cell can cover. Port of cell411.geocode.AreaGeocoder (Android).
//
//  Uses OSM Nominatim: free, no API key. Attribution: (c) OpenStreetMap
//  contributors. Network calls run off the caller's thread via NSURLSession;
//  the parser is pure and deterministic.
//

#import <Foundation/Foundation.h>

@class PFGeoPoint;

NS_ASSUME_NONNULL_BEGIN

/// One geocoded candidate for the user to choose from.
@interface C411AreaGeocoderResult : NSObject

/// Short label, e.g. "Anne Arundel County".
@property (nonatomic, copy) NSString *label;
/// Full Nominatim display_name.
@property (nonatomic, copy) NSString *fullName;
/// OSM result type, e.g. "administrative", "city".
@property (nonatomic, copy) NSString *kind;
/// Centroid of the area.
@property (nonatomic, strong) PFGeoPoint *center;
/// Boundary ring, or nil when OSM returned no polygon.
@property (nonatomic, strong, nullable) NSArray<PFGeoPoint *> *ring;
/// Bounding-box-derived fallback radius in meters (never negative).
@property (nonatomic, assign) double radiusMeters;

- (BOOL)hasBoundary;
/// One-line summary for selection dialogs.
- (NSString *)summary;

@end

@interface C411AreaGeocoder : NSObject

/**
 Asynchronous lookup. Completion runs on a background queue; hop to the main
 queue for UI. results == nil with a non-nil error means network/HTTP failure;
 *  an empty array means the query succeeded but matched nothing.
 */
+ (NSURLSessionDataTask *)search:(NSString *)query
                      completion:(void (^)(NSArray<C411AreaGeocoderResult *> *_Nullable results,
                                           NSError *_Nullable error))completion;

/// Parses a Nominatim jsonv2 response. Never throws; bad input yields fewer/zero results.
+ (NSArray<C411AreaGeocoderResult *> *)parseResults:(nullable NSString *)json;

/// Evenly strides a ring down to at most max points (kept exposed for tests).
+ (NSArray<PFGeoPoint *> *)decimate:(NSArray<PFGeoPoint *> *)ring max:(NSUInteger)max;

@end

NS_ASSUME_NONNULL_END
