//
//  OpenInGoogleMapsCompat.m
//

#import "OpenInGoogleMapsCompat.h"
#import <UIKit/UIKit.h>

@implementation GoogleDirectionsWaypoint

+ (instancetype)waypointWithLocation:(CLLocationCoordinate2D)location {
    GoogleDirectionsWaypoint *waypoint = [[self alloc] init];
    waypoint.location = location;
    return waypoint;
}

@end

@implementation GoogleDirectionsDefinition
@end

@implementation GoogleMapDefinition
@end

@implementation OpenInGoogleMapsController

+ (instancetype)sharedInstance {
    static OpenInGoogleMapsController *controller = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        controller = [[self alloc] init];
        controller.fallbackStrategy = kGoogleMapsFallbackAppleMaps;
    });
    return controller;
}

- (BOOL)openURLString:(NSString *)urlString {
    NSURL *url = [NSURL URLWithString:urlString];
    if (!url) {
        return NO;
    }
    [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil];
    return YES;
}

- (NSString *)coordinateString:(CLLocationCoordinate2D)coordinate {
    return [NSString stringWithFormat:@"%f,%f", coordinate.latitude, coordinate.longitude];
}

- (BOOL)openDirections:(GoogleDirectionsDefinition *)definition {
    if (!definition.destinationPoint) {
        return NO;
    }
    NSString *destination = [self coordinateString:definition.destinationPoint.location];
    NSMutableString *url = [NSMutableString stringWithFormat:@"http://maps.apple.com/?daddr=%@&dirflg=d", destination];
    if (definition.startingPoint) {
        NSString *origin = [self coordinateString:definition.startingPoint.location];
        [url appendFormat:@"&saddr=%@", origin];
    }
    return [self openURLString:url];
}

- (BOOL)openMap:(GoogleMapDefinition *)definition {
    NSString *query = definition.queryString ?: @"";
    NSCharacterSet *allowed = [NSCharacterSet URLQueryAllowedCharacterSet];
    NSString *encoded = [query stringByAddingPercentEncodingWithAllowedCharacters:allowed] ?: @"";
    NSString *url = [NSString stringWithFormat:@"http://maps.apple.com/?ll=%@&q=%@", encoded, encoded];
    return [self openURLString:url];
}

@end
