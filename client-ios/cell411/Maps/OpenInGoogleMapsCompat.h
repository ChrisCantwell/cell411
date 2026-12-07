//
//  OpenInGoogleMapsCompat.h
//  cell411

#pragma once
//
//  Keeps the OpenInGoogleMaps class names. Opens Apple Maps instead.
//

#import <CoreLocation/CoreLocation.h>
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, GoogleMapsTravelMode) {
    kGoogleMapsTravelModeDriving = 0,
    kGoogleMapsTravelModeWalking,
    kGoogleMapsTravelModeBicycling,
    kGoogleMapsTravelModeTransit,
};

typedef NS_ENUM(NSInteger, GoogleMapsFallbackStrategy) {
    kGoogleMapsFallbackNone = 0,
    kGoogleMapsFallbackChromeThenSafari,
    kGoogleMapsFallbackChromeThenAppleMaps,
    kGoogleMapsFallbackAppleMaps,
};

@interface GoogleDirectionsWaypoint : NSObject
@property (nonatomic) CLLocationCoordinate2D location;
+ (instancetype)waypointWithLocation:(CLLocationCoordinate2D)location;
@end

@interface GoogleDirectionsDefinition : NSObject
@property (nonatomic, strong, nullable) GoogleDirectionsWaypoint *startingPoint;
@property (nonatomic, strong, nullable) GoogleDirectionsWaypoint *destinationPoint;
@property (nonatomic) GoogleMapsTravelMode travelMode;
@end

@interface GoogleMapDefinition : NSObject
@property (nonatomic, copy, nullable) NSString *queryString;
@property (nonatomic) float zoomLevel;
@end

@interface OpenInGoogleMapsController : NSObject
@property (nonatomic, copy, nullable) NSURL *callbackURL;
@property (nonatomic) GoogleMapsFallbackStrategy fallbackStrategy;
+ (instancetype)sharedInstance;
- (BOOL)openDirections:(GoogleDirectionsDefinition *)definition;
- (BOOL)openMap:(GoogleMapDefinition *)definition;
@end

NS_ASSUME_NONNULL_END
