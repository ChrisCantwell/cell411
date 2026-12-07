//
//  GoogleMapsCompat.h
//  cell411

#pragma once
//
//  Objective-C stand-in for the Google Maps / Places symbols this app calls.
//  Backed by MapLibre. No Google SDK and no API key.
//

#import <CoreLocation/CoreLocation.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// OpenFreeMap Liberty. Change this one constant to point at a Cell411 tile host later.
/// Do not use tile.openstreetmap.org.
FOUNDATION_EXPORT NSString * const Cell411MapStyleURLString;

typedef NS_ENUM(NSUInteger, GMSMapViewType) {
    kGMSTypeNormal = 1,
    kGMSTypeSatellite = 2,
    kGMSTypeTerrain = 3,
    kGMSTypeHybrid = 4,
    kGMSTypeNone = 5,
};

@class GMSMapView;
@class GMSMarker;
@class GMSCameraPosition;
@class GMSCameraUpdate;
@class GMSCoordinateBounds;
@class GMSMutablePath;
@class GMSAddress;
@class GMSReverseGeocodeResponse;
@class GMSAutocompleteViewController;
@class GMSPlace;

@interface GMSMapStyle : NSObject
/// Google JSON styles are ignored. The free style URL above is always used.
+ (nullable instancetype)styleWithContentsOfFileURL:(NSURL *)fileURL error:(NSError * _Nullable * _Nullable)error;
@end

@interface GMSCameraPosition : NSObject
@property (nonatomic, readonly) CLLocationCoordinate2D target;
@property (nonatomic, readonly) float zoom;
+ (instancetype)cameraWithLatitude:(CLLocationDegrees)latitude
                         longitude:(CLLocationDegrees)longitude
                              zoom:(float)zoom;
@end

@interface GMSCameraUpdate : NSObject
+ (instancetype)setTarget:(CLLocationCoordinate2D)target;
+ (instancetype)fitBounds:(GMSCoordinateBounds *)bounds withPadding:(CGFloat)padding;
@end

@interface GMSCoordinateBounds : NSObject
- (instancetype)init;
- (instancetype)initWithCoordinate:(CLLocationCoordinate2D)coord1
                        coordinate:(CLLocationCoordinate2D)coord2;
- (instancetype)includingCoordinate:(CLLocationCoordinate2D)coordinate;
@end

@interface GMSMarker : NSObject
@property (nonatomic) CLLocationCoordinate2D position;
@property (nonatomic, strong, nullable) UIImage *icon;
@property (nonatomic, copy, nullable) NSString *title;
@property (nonatomic, weak, nullable) GMSMapView *map;
@property (nonatomic, strong, nullable) id userData;
/// Unit point in the icon. (0, 0) is top-left, (1, 1) is bottom-right. Default (0.5, 1).
@property (nonatomic) CGPoint groundAnchor;
@end

@interface GMSPath : NSObject
@property (nonatomic, readonly) NSUInteger count;
- (CLLocationCoordinate2D)coordinateAtIndex:(NSUInteger)index;
@end

@interface GMSMutablePath : GMSPath
+ (instancetype)path;
+ (instancetype)pathFromEncodedPath:(nullable NSString *)encodedPath;
- (void)addLatitude:(CLLocationDegrees)latitude longitude:(CLLocationDegrees)longitude;
@end

@class GMSPolyline;
@class GMSPolygon;

@interface GMSPolyline : NSObject
@property (nonatomic, strong, nullable) GMSPath *path;
@property (nonatomic, weak, nullable) GMSMapView *map;
@property (nonatomic, strong, nullable) UIColor *strokeColor;
@property (nonatomic) CGFloat strokeWidth;
+ (instancetype)polylineWithPath:(nullable GMSPath *)path;
@end

/// Filled shape annotation (MapLibre MLNPolygon). Ring need not repeat its
/// first point. Outline width follows the map style; set strokeColor/fillColor
/// per shape.
@interface GMSPolygon : NSObject
@property (nonatomic, strong, nullable) GMSPath *path;
@property (nonatomic, weak, nullable) GMSMapView *map;
@property (nonatomic, strong, nullable) UIColor *strokeColor;
@property (nonatomic, strong, nullable) UIColor *fillColor;
@property (nonatomic) CGFloat strokeWidth;
+ (instancetype)polygonWithPath:(nullable GMSPath *)path;
@end

@protocol GMSMapViewDelegate <NSObject>
@optional
- (BOOL)mapView:(GMSMapView *)mapView didTapMarker:(GMSMarker *)marker;
- (void)mapView:(GMSMapView *)mapView didTapAtCoordinate:(CLLocationCoordinate2D)coordinate;
- (void)mapView:(GMSMapView *)mapView willMove:(BOOL)gesture;
- (void)mapView:(GMSMapView *)mapView idleAtCameraPosition:(GMSCameraPosition *)position;
@end

/// UIView backed by MapLibre MLNMapView. Logo and attribution stay visible.
@interface GMSMapView : UIView
@property (nonatomic, weak, nullable) id<GMSMapViewDelegate> delegate;
@property (nonatomic) GMSMapViewType mapType;
@property (nonatomic, strong, nullable) GMSMapStyle *mapStyle;
@property (nonatomic, strong, nullable) GMSMarker *selectedMarker;
@property (nonatomic, readonly) GMSCameraPosition *camera;
@property (nonatomic, readonly, nullable) CLLocation *myLocation;
+ (instancetype)mapWithFrame:(CGRect)frame camera:(GMSCameraPosition *)camera;
- (void)animateWithCameraUpdate:(GMSCameraUpdate *)cameraUpdate;
- (void)animateToLocation:(CLLocationCoordinate2D)location;
- (void)moveCamera:(GMSCameraUpdate *)cameraUpdate;
@end

@interface GMSAddress : NSObject
@property (nonatomic, copy, nullable) NSString *locality;
@property (nonatomic, copy, nullable) NSString *country;
@property (nonatomic, copy, nullable) NSArray<NSString *> *lines;
@end

@interface GMSReverseGeocodeResponse : NSObject
@property (nonatomic, copy) NSArray<GMSAddress *> *results;
- (nullable GMSAddress *)firstResult;
@end

@interface GMSGeocoder : NSObject
+ (instancetype)geocoder;
- (void)reverseGeocodeCoordinate:(CLLocationCoordinate2D)coordinate
               completionHandler:(void (^)(GMSReverseGeocodeResponse * _Nullable response, NSError * _Nullable error))handler;
@end

@interface GMSServices : NSObject
+ (void)provideAPIKey:(nullable NSString *)APIKey;
@end

@interface GMSPlacesClient : NSObject
+ (void)provideAPIKey:(nullable NSString *)APIKey;
@end

@interface GMSPlace : NSObject
@property (nonatomic, copy, nullable) NSString *name;
@property (nonatomic, copy, nullable) NSString *formattedAddress;
@property (nonatomic) CLLocationCoordinate2D coordinate;
@property (nonatomic, copy, nullable) NSAttributedString *attributions;
@end

@protocol GMSAutocompleteViewControllerDelegate <NSObject>
@optional
- (void)viewController:(GMSAutocompleteViewController *)viewController
didAutocompleteWithPlace:(GMSPlace *)place;
- (void)viewController:(GMSAutocompleteViewController *)viewController
didFailAutocompleteWithError:(NSError *)error;
- (void)wasCancelled:(GMSAutocompleteViewController *)viewController;
- (void)didRequestAutocompletePredictions:(GMSAutocompleteViewController *)viewController;
- (void)didUpdateAutocompletePredictions:(GMSAutocompleteViewController *)viewController;
@end

/// Nominatim search screen. Presents like the old Places autocomplete controller.
@interface GMSAutocompleteViewController : UIViewController
@property (nonatomic, weak, nullable) id<GMSAutocompleteViewControllerDelegate> delegate;
@end

NS_ASSUME_NONNULL_END
