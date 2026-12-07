//
//  GoogleMapsCompat.m
//
//  MapLibre-backed implementations of the Google Maps symbols Cell411 calls.
//

#import "GoogleMapsCompat.h"
#import <MapKit/MapKit.h>
#import <MapLibre/MapLibre.h>

@interface GMSMapView (Attachment)
- (void)attachMarker:(GMSMarker *)marker;
- (void)detachMarker:(GMSMarker *)marker;
- (void)attachPolyline:(GMSPolyline *)polyline;
- (void)detachPolyline:(GMSPolyline *)polyline;
- (void)attachPolygon:(GMSPolygon *)polygon;
- (void)detachPolygon:(GMSPolygon *)polygon;
@end

NSString * const Cell411MapStyleURLString = @"https://tiles.openfreemap.org/styles/liberty";

static NSString * const kCell411NominatimBaseURL = @"https://nominatim.openstreetmap.org";
static NSString * const kCell411NominatimUserAgent = @"Cell411/1.0 (ios)";
static NSString * const kMarkerReuseID = @"cell411-marker";

#pragma mark - Style and camera

@implementation GMSMapStyle
+ (instancetype)styleWithContentsOfFileURL:(NSURL *)fileURL error:(NSError **)error {
    (void)fileURL;
    (void)error;
    return [[self alloc] init];
}
@end

@implementation GMSCameraPosition
+ (instancetype)cameraWithLatitude:(CLLocationDegrees)latitude
                         longitude:(CLLocationDegrees)longitude
                              zoom:(float)zoom {
    GMSCameraPosition *camera = [[self alloc] init];
    camera->_target = CLLocationCoordinate2DMake(latitude, longitude);
    camera->_zoom = zoom;
    return camera;
}
@end

@interface GMSCameraUpdate ()
@property (nonatomic) BOOL fitsBounds;
@property (nonatomic) CLLocationCoordinate2D target;
@property (nonatomic) BOOL hasTarget;
@property (nonatomic, strong) GMSCoordinateBounds *bounds;
@property (nonatomic) CGFloat padding;
@end

@implementation GMSCameraUpdate
+ (instancetype)setTarget:(CLLocationCoordinate2D)target {
    GMSCameraUpdate *update = [[self alloc] init];
    update.hasTarget = YES;
    update.target = target;
    return update;
}
+ (instancetype)fitBounds:(GMSCoordinateBounds *)bounds withPadding:(CGFloat)padding {
    GMSCameraUpdate *update = [[self alloc] init];
    update.fitsBounds = YES;
    update.bounds = bounds;
    update.padding = padding;
    return update;
}
@end

@interface GMSCoordinateBounds ()
@property (nonatomic) BOOL valid;
@property (nonatomic) CLLocationCoordinate2D southWest;
@property (nonatomic) CLLocationCoordinate2D northEast;
@end

@implementation GMSCoordinateBounds

- (instancetype)init {
    self = [super init];
    return self;
}

- (instancetype)initWithCoordinate:(CLLocationCoordinate2D)coord1 coordinate:(CLLocationCoordinate2D)coord2 {
    self = [super init];
    if (self) {
        [self include:coord1];
        [self include:coord2];
    }
    return self;
}

- (void)include:(CLLocationCoordinate2D)coordinate {
    if (!self.valid) {
        self.southWest = coordinate;
        self.northEast = coordinate;
        self.valid = YES;
        return;
    }
    self.southWest = CLLocationCoordinate2DMake(MIN(self.southWest.latitude, coordinate.latitude),
                                                MIN(self.southWest.longitude, coordinate.longitude));
    self.northEast = CLLocationCoordinate2DMake(MAX(self.northEast.latitude, coordinate.latitude),
                                                MAX(self.northEast.longitude, coordinate.longitude));
}

- (instancetype)includingCoordinate:(CLLocationCoordinate2D)coordinate {
    GMSCoordinateBounds *copy = [[GMSCoordinateBounds alloc] init];
    copy.valid = self.valid;
    copy.southWest = self.southWest;
    copy.northEast = self.northEast;
    [copy include:coordinate];
    return copy;
}

@end

#pragma mark - Paths

@interface GMSPath ()
@property (nonatomic, strong) NSMutableArray<NSValue *> *coordinates;
@end

@implementation GMSPath

- (instancetype)init {
    self = [super init];
    if (self) {
        _coordinates = [NSMutableArray array];
    }
    return self;
}

- (NSUInteger)count {
    return self.coordinates.count;
}

- (CLLocationCoordinate2D)coordinateAtIndex:(NSUInteger)index {
    if (index >= self.coordinates.count) {
        return kCLLocationCoordinate2DInvalid;
    }
    return [self.coordinates[index] MKCoordinateValue];
}

@end

@implementation GMSMutablePath

+ (instancetype)path {
    return [[self alloc] init];
}

+ (instancetype)pathFromEncodedPath:(NSString *)encodedPath {
    GMSMutablePath *path = [self path];
    if (encodedPath.length == 0) {
        return path;
    }
    const char *bytes = encodedPath.UTF8String;
    NSUInteger length = bytes ? strlen(bytes) : 0;
    NSUInteger index = 0;
    int latitude = 0;
    int longitude = 0;
    while (index < length) {
        int result = 0;
        int shift = 0;
        int byte = 0;
        do {
            if (index >= length) {
                return path;
            }
            byte = bytes[index++] - 63;
            result |= (byte & 0x1f) << shift;
            shift += 5;
        } while (byte >= 0x20);
        int deltaLatitude = (result & 1) ? ~(result >> 1) : (result >> 1);
        latitude += deltaLatitude;

        result = 0;
        shift = 0;
        do {
            if (index >= length) {
                return path;
            }
            byte = bytes[index++] - 63;
            result |= (byte & 0x1f) << shift;
            shift += 5;
        } while (byte >= 0x20);
        int deltaLongitude = (result & 1) ? ~(result >> 1) : (result >> 1);
        longitude += deltaLongitude;
        [path addLatitude:(latitude * 1e-5) longitude:(longitude * 1e-5)];
    }
    return path;
}

- (void)addLatitude:(CLLocationDegrees)latitude longitude:(CLLocationDegrees)longitude {
    CLLocationCoordinate2D coordinate = CLLocationCoordinate2DMake(latitude, longitude);
    [self.coordinates addObject:[NSValue valueWithMKCoordinate:coordinate]];
}

@end

#pragma mark - Marker and polyline

@interface GMSMarker ()
@property (nonatomic, strong) MLNPointAnnotation *mlnAnnotation;
@end

@implementation GMSMarker

- (instancetype)init {
    self = [super init];
    if (self) {
        _groundAnchor = CGPointMake(0.5, 1.0);
        _mlnAnnotation = [[MLNPointAnnotation alloc] init];
    }
    return self;
}

- (void)setPosition:(CLLocationCoordinate2D)position {
    _position = position;
    self.mlnAnnotation.coordinate = position;
}

- (void)setTitle:(NSString *)title {
    _title = [title copy];
    self.mlnAnnotation.title = title;
}

- (void)setIcon:(UIImage *)icon {
    _icon = icon;
    [self refreshOnMap];
}

- (void)setGroundAnchor:(CGPoint)groundAnchor {
    _groundAnchor = groundAnchor;
    [self refreshOnMap];
}

- (void)refreshOnMap {
    GMSMapView *map = self.map;
    if (!map) {
        return;
    }
    [map detachMarker:self];
    [map attachMarker:self];
}

- (void)setMap:(GMSMapView *)map {
    if (_map == map) {
        [map attachMarker:self];
        return;
    }
    [_map detachMarker:self];
    _map = map;
    [map attachMarker:self];
}

@end

@interface GMSPolyline ()
@property (nonatomic, strong) MLNPolyline *mlnPolyline;
@end

@implementation GMSPolyline

+ (instancetype)polylineWithPath:(GMSPath *)path {
    GMSPolyline *polyline = [[self alloc] init];
    polyline.path = path;
    polyline.strokeColor = [UIColor blueColor];
    polyline.strokeWidth = 2.0;
    return polyline;
}

- (void)setMap:(GMSMapView *)map {
    if (_map == map) {
        [map attachPolyline:self];
        return;
    }
    [_map detachPolyline:self];
    _map = map;
    [map attachPolyline:self];
}

@end

@interface GMSPolygon ()
@property (nonatomic, strong) MLNPolygon *mlnPolygon;
@end

@implementation GMSPolygon

+ (instancetype)polygonWithPath:(GMSPath *)path {
    GMSPolygon *polygon = [[self alloc] init];
    polygon.path = path;
    polygon.strokeColor = [UIColor blueColor];
    polygon.fillColor = [UIColor clearColor];
    polygon.strokeWidth = 2.0;
    return polygon;
}

- (void)setMap:(GMSMapView *)map {
    if (_map == map) {
        [map attachPolygon:self];
        return;
    }
    [_map detachPolygon:self];
    _map = map;
    [map attachPolygon:self];
}

@end

#pragma mark - Map view

@interface GMSMapView () <MLNMapViewDelegate>
@property (nonatomic, strong) MLNMapView *mlnMap;
@property (nonatomic, strong) UILabel *osmCredit;
@property (nonatomic, strong) NSMapTable<MLNPointAnnotation *, GMSMarker *> *markersByAnnotation;
@property (nonatomic, strong) NSMapTable<MLNPolyline *, GMSPolyline *> *polylinesByOverlay;
@property (nonatomic, strong) NSMapTable<MLNPolygon *, GMSPolygon *> *polygonsByOverlay;
@property (nonatomic) BOOL suppressSelectionCallback;
@property (nonatomic) BOOL markerConsumedTap;
- (void)attachMarker:(GMSMarker *)marker;
- (void)detachMarker:(GMSMarker *)marker;
- (void)attachPolyline:(GMSPolyline *)polyline;
- (void)detachPolyline:(GMSPolyline *)polyline;
@end

@implementation GMSMapView

+ (instancetype)mapWithFrame:(CGRect)frame camera:(GMSCameraPosition *)camera {
    GMSMapView *map = [[self alloc] initWithFrame:frame];
    [map applyCameraPosition:camera animated:NO];
    return map;
}

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        _mapType = kGMSTypeNormal;
        _markersByAnnotation = [NSMapTable strongToStrongObjectsMapTable];
        _polylinesByOverlay = [NSMapTable strongToStrongObjectsMapTable];
        NSURL *styleURL = [NSURL URLWithString:Cell411MapStyleURLString];
        _mlnMap = [[MLNMapView alloc] initWithFrame:self.bounds styleURL:styleURL];
        _mlnMap.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        _mlnMap.delegate = self;
        _mlnMap.logoView.hidden = NO;
        _mlnMap.attributionButton.hidden = NO;
        [self addSubview:_mlnMap];

        _osmCredit = [[UILabel alloc] initWithFrame:CGRectZero];
        _osmCredit.text = @"© OpenStreetMap contributors";
        _osmCredit.font = [UIFont systemFontOfSize:10.0];
        _osmCredit.textColor = [UIColor colorWithWhite:0.1 alpha:1.0];
        _osmCredit.backgroundColor = [[UIColor whiteColor] colorWithAlphaComponent:0.75];
        _osmCredit.userInteractionEnabled = NO;
        [self addSubview:_osmCredit];

        UITapGestureRecognizer *tap = [[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(handleMapTap:)];
        tap.cancelsTouchesInView = NO;
        [_mlnMap addGestureRecognizer:tap];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    self.mlnMap.frame = self.bounds;
    self.mlnMap.logoView.hidden = NO;
    self.mlnMap.attributionButton.hidden = NO;
    [self.osmCredit sizeToFit];
    CGRect creditFrame = self.osmCredit.frame;
    creditFrame.origin = CGPointMake(6.0, 6.0);
    self.osmCredit.frame = creditFrame;
    [self bringSubviewToFront:self.osmCredit];
}

- (void)setMapType:(GMSMapViewType)mapType {
    // Hybrid and satellite fall back to the same free style. There is no Google imagery.
    _mapType = mapType;
    self.mlnMap.styleURL = [NSURL URLWithString:Cell411MapStyleURLString];
}

- (void)setMapStyle:(GMSMapStyle *)mapStyle {
    _mapStyle = mapStyle;
}

- (GMSCameraPosition *)camera {
    return [GMSCameraPosition cameraWithLatitude:self.mlnMap.centerCoordinate.latitude
                                       longitude:self.mlnMap.centerCoordinate.longitude
                                            zoom:(float)self.mlnMap.zoomLevel];
}

- (CLLocation *)myLocation {
    return self.mlnMap.userLocation.location;
}

- (void)applyCameraUpdate:(GMSCameraUpdate *)update animated:(BOOL)animated {
    if (update.fitsBounds) {
        if (!update.bounds.valid) {
            return;
        }
        MLNCoordinateBounds bounds = MLNCoordinateBoundsMake(update.bounds.southWest, update.bounds.northEast);
        UIEdgeInsets insets = UIEdgeInsetsMake(update.padding, update.padding, update.padding, update.padding);
        [self.mlnMap setVisibleCoordinateBounds:bounds
                                    edgePadding:insets
                                       animated:animated
                              completionHandler:nil];
        return;
    }
    if (update.hasTarget) {
        [self.mlnMap setCenterCoordinate:update.target animated:animated];
    }
}

- (void)applyCameraPosition:(GMSCameraPosition *)camera animated:(BOOL)animated {
    if (!camera) {
        return;
    }
    [self.mlnMap setCenterCoordinate:camera.target zoomLevel:camera.zoom animated:animated];
}

- (void)animateWithCameraUpdate:(GMSCameraUpdate *)cameraUpdate {
    [self applyCameraUpdate:cameraUpdate animated:YES];
}

- (void)animateToLocation:(CLLocationCoordinate2D)location {
    [self.mlnMap setCenterCoordinate:location animated:YES];
}

- (void)moveCamera:(GMSCameraUpdate *)cameraUpdate {
    [self applyCameraUpdate:cameraUpdate animated:NO];
}

- (void)setSelectedMarker:(GMSMarker *)selectedMarker {
    if (_selectedMarker == selectedMarker) {
        return;
    }
    GMSMarker *previous = _selectedMarker;
    _selectedMarker = selectedMarker;
    self.suppressSelectionCallback = YES;
    if (previous.mlnAnnotation) {
        [self.mlnMap deselectAnnotation:previous.mlnAnnotation animated:NO];
    }
    if (selectedMarker.mlnAnnotation) {
        [self.mlnMap selectAnnotation:selectedMarker.mlnAnnotation
                             animated:NO
                    completionHandler:nil];
    }
    self.suppressSelectionCallback = NO;
}

- (void)attachMarker:(GMSMarker *)marker {
    if (!marker) {
        return;
    }
    marker.mlnAnnotation.coordinate = marker.position;
    marker.mlnAnnotation.title = marker.title;
    if (![self.mlnMap.annotations containsObject:marker.mlnAnnotation]) {
        [self.mlnMap addAnnotation:marker.mlnAnnotation];
    }
    [self.markersByAnnotation setObject:marker forKey:marker.mlnAnnotation];
}

- (void)detachMarker:(GMSMarker *)marker {
    if (!marker.mlnAnnotation) {
        return;
    }
    [self.markersByAnnotation removeObjectForKey:marker.mlnAnnotation];
    if ([self.mlnMap.annotations containsObject:marker.mlnAnnotation]) {
        [self.mlnMap removeAnnotation:marker.mlnAnnotation];
    }
    if (self.selectedMarker == marker) {
        _selectedMarker = nil;
    }
}

- (MLNPolyline *)overlayForPath:(GMSPath *)path {
    NSUInteger count = path.count;
    if (count == 0) {
        return nil;
    }
    CLLocationCoordinate2D *coordinates = calloc(count, sizeof(CLLocationCoordinate2D));
    if (!coordinates) {
        return nil;
    }
    for (NSUInteger index = 0; index < count; index++) {
        coordinates[index] = [path coordinateAtIndex:index];
    }
    MLNPolyline *overlay = [MLNPolyline polylineWithCoordinates:coordinates count:count];
    free(coordinates);
    return overlay;
}

- (void)attachPolyline:(GMSPolyline *)polyline {
    if (!polyline) {
        return;
    }
    if (polyline.mlnPolyline) {
        [self.mlnMap removeAnnotation:polyline.mlnPolyline];
        [self.polylinesByOverlay removeObjectForKey:polyline.mlnPolyline];
    }
    MLNPolyline *overlay = [self overlayForPath:polyline.path];
    if (!overlay) {
        return;
    }
    polyline.mlnPolyline = overlay;
    [self.polylinesByOverlay setObject:polyline forKey:overlay];
    [self.mlnMap addAnnotation:overlay];
}

- (void)detachPolyline:(GMSPolyline *)polyline {
    if (!polyline.mlnPolyline) {
        return;
    }
    [self.polylinesByOverlay removeObjectForKey:polyline.mlnPolyline];
    [self.mlnMap removeAnnotation:polyline.mlnPolyline];
    polyline.mlnPolyline = nil;
}

- (void)handleMapTap:(UITapGestureRecognizer *)recognizer {
    if (recognizer.state != UIGestureRecognizerStateEnded) {
        return;
    }
    if (self.markerConsumedTap) {
        self.markerConsumedTap = NO;
        return;
    }
    CGPoint point = [recognizer locationInView:self.mlnMap];
    CLLocationCoordinate2D coordinate = [self.mlnMap convertPoint:point toCoordinateFromView:self.mlnMap];
    if ([self.delegate respondsToSelector:@selector(mapView:didTapAtCoordinate:)]) {
        [self.delegate mapView:self didTapAtCoordinate:coordinate];
    }
}

- (BOOL)cameraReasonIsGesture:(MLNCameraChangeReason)reason {
    MLNCameraChangeReason gestures = MLNCameraChangeReasonGesturePan
        | MLNCameraChangeReasonGesturePinch
        | MLNCameraChangeReasonGestureRotate
        | MLNCameraChangeReasonGestureZoomIn
        | MLNCameraChangeReasonGestureZoomOut
        | MLNCameraChangeReasonGestureOneFingerZoom
        | MLNCameraChangeReasonGestureTilt;
    return (reason & gestures) != 0;
}

- (void)mapView:(MLNMapView *)mapView regionWillChangeWithReason:(MLNCameraChangeReason)reason animated:(BOOL)animated {
    (void)mapView;
    (void)animated;
    if ([self.delegate respondsToSelector:@selector(mapView:willMove:)]) {
        [self.delegate mapView:self willMove:[self cameraReasonIsGesture:reason]];
    }
}

- (void)mapView:(MLNMapView *)mapView regionDidChangeWithReason:(MLNCameraChangeReason)reason animated:(BOOL)animated {
    (void)mapView;
    (void)reason;
    (void)animated;
    if ([self.delegate respondsToSelector:@selector(mapView:idleAtCameraPosition:)]) {
        [self.delegate mapView:self idleAtCameraPosition:self.camera];
    }
}

- (MLNAnnotationView *)mapView:(MLNMapView *)mapView viewForAnnotation:(id<MLNAnnotation>)annotation {
    (void)mapView;
    if (![annotation isKindOfClass:[MLNPointAnnotation class]]) {
        return nil;
    }
    GMSMarker *marker = [self.markersByAnnotation objectForKey:(MLNPointAnnotation *)annotation];
    if (!marker || !marker.icon) {
        return nil;
    }
    MLNAnnotationView *view = [self.mlnMap dequeueReusableAnnotationViewWithIdentifier:kMarkerReuseID];
    if (!view) {
        view = [[MLNAnnotationView alloc] initWithReuseIdentifier:kMarkerReuseID];
    }
    for (UIView *subview in view.subviews) {
        [subview removeFromSuperview];
    }
    UIImage *icon = marker.icon;
    view.bounds = CGRectMake(0, 0, icon.size.width, icon.size.height);
    UIImageView *imageView = [[UIImageView alloc] initWithImage:icon];
    imageView.frame = view.bounds;
    imageView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [view addSubview:imageView];
    CGFloat dx = (0.5 - marker.groundAnchor.x) * icon.size.width;
    CGFloat dy = (0.5 - marker.groundAnchor.y) * icon.size.height;
    view.centerOffset = CGVectorMake(dx, dy);
    view.enabled = YES;
    return view;
}

- (UIColor *)mapView:(MLNMapView *)mapView fillColorForPolygonAnnotation:(MLNPolygon *)annotation {
    (void)mapView;
    GMSPolygon *polygon = [self.polygonsByOverlay objectForKey:annotation];
    if (polygon.fillColor) {
        return polygon.fillColor;
    }
    return [UIColor clearColor];
}

- (UIColor *)mapView:(MLNMapView *)mapView strokeColorForShapeAnnotation:(MLNShape *)annotation {
    (void)mapView;
    if ([annotation isKindOfClass:[MLNPolygon class]]) {
        GMSPolygon *polygon = [self.polygonsByOverlay objectForKey:(MLNPolygon *)annotation];
        if (polygon.strokeColor) {
            return polygon.strokeColor;
        }
    }
    if ([annotation isKindOfClass:[MLNPolyline class]]) {
        GMSPolyline *polyline = [self.polylinesByOverlay objectForKey:(MLNPolyline *)annotation];
        if (polyline.strokeColor) {
            return polyline.strokeColor;
        }
    }
    return [UIColor colorWithRed:33.0 / 255.0 green:150.0 / 255.0 blue:243.0 / 255.0 alpha:1.0];
}

- (CGFloat)mapView:(MLNMapView *)mapView lineWidthForPolylineAnnotation:(MLNPolyline *)annotation {
    (void)mapView;
    GMSPolyline *polyline = [self.polylinesByOverlay objectForKey:annotation];
    if (polyline && polyline.strokeWidth > 0) {
        return polyline.strokeWidth;
    }
    return 2.0;
}

- (void)mapView:(MLNMapView *)mapView didSelectAnnotation:(id<MLNAnnotation>)annotation {
    (void)mapView;
    if (self.suppressSelectionCallback) {
        return;
    }
    if (![annotation isKindOfClass:[MLNPointAnnotation class]]) {
        return;
    }
    GMSMarker *marker = [self.markersByAnnotation objectForKey:(MLNPointAnnotation *)annotation];
    if (!marker) {
        return;
    }
    self.markerConsumedTap = YES;
    BOOL consumed = NO;
    if ([self.delegate respondsToSelector:@selector(mapView:didTapMarker:)]) {
        consumed = [self.delegate mapView:self didTapMarker:marker];
    }
    if (!consumed) {
        _selectedMarker = marker;
        return;
    }
    if (self.selectedMarker != marker) {
        self.suppressSelectionCallback = YES;
        [self.mlnMap deselectAnnotation:annotation animated:NO];
        self.suppressSelectionCallback = NO;
    }
}

- (NSMapTable<MLNPolygon *, GMSPolygon *> *)polygonsByOverlay {
    if (!_polygonsByOverlay) {
        _polygonsByOverlay = [NSMapTable strongToStrongObjectsMapTable];
    }
    return _polygonsByOverlay;
}

- (MLNPolygon *)polygonOverlayForPath:(GMSPath *)path {
    NSUInteger count = path.count;
    if (count < 3) {
        return nil;
    }
    CLLocationCoordinate2D *coordinates = calloc(count, sizeof(CLLocationCoordinate2D));
    if (!coordinates) {
        return nil;
    }
    for (NSUInteger index = 0; index < count; index++) {
        coordinates[index] = [path coordinateAtIndex:index];
    }
    MLNPolygon *overlay = [MLNPolygon polygonWithCoordinates:coordinates count:count];
    free(coordinates);
    return overlay;
}

- (void)attachPolygon:(GMSPolygon *)polygon {
    if (!polygon) {
        return;
    }
    if (polygon.mlnPolygon) {
        [self.mlnMap removeAnnotation:polygon.mlnPolygon];
        [self.polygonsByOverlay removeObjectForKey:polygon.mlnPolygon];
        polygon.mlnPolygon = nil;
    }
    MLNPolygon *overlay = [self polygonOverlayForPath:polygon.path];
    if (!overlay) {
        return;
    }
    polygon.mlnPolygon = overlay;
    [self.polygonsByOverlay setObject:polygon forKey:overlay];
    [self.mlnMap addAnnotation:overlay];
}

- (void)detachPolygon:(GMSPolygon *)polygon {
    if (!polygon.mlnPolygon) {
        return;
    }
    [self.polygonsByOverlay removeObjectForKey:polygon.mlnPolygon];
    if ([self.mlnMap.annotations containsObject:polygon.mlnPolygon]) {
        [self.mlnMap removeAnnotation:polygon.mlnPolygon];
    }
    polygon.mlnPolygon = nil;
}

@end

#pragma mark - Geocoder

@implementation GMSAddress
@end

@implementation GMSReverseGeocodeResponse
- (GMSAddress *)firstResult {
    return self.results.firstObject;
}
@end

@implementation GMSGeocoder

+ (instancetype)geocoder {
    return [[self alloc] init];
}

- (void)reverseGeocodeCoordinate:(CLLocationCoordinate2D)coordinate
               completionHandler:(void (^)(GMSReverseGeocodeResponse *, NSError *))handler {
    if (!handler) {
        return;
    }
    NSString *urlString = [NSString stringWithFormat:@"%@/reverse?format=jsonv2&lat=%f&lon=%f",
                           kCell411NominatimBaseURL, coordinate.latitude, coordinate.longitude];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlString]];
    [request setValue:kCell411NominatimUserAgent forHTTPHeaderField:@"User-Agent"];
    [[[NSURLSession sharedSession] dataTaskWithRequest:request
                                     completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        GMSReverseGeocodeResponse *result = nil;
        NSError *resultError = error;
        if (!resultError && data) {
            NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:&resultError];
            if ([json isKindOfClass:[NSDictionary class]]) {
                NSDictionary *address = json[@"address"];
                GMSAddress *place = [[GMSAddress alloc] init];
                if ([address isKindOfClass:[NSDictionary class]]) {
                    place.locality = [GMSGeocoder localityFromAddress:address];
                    id country = address[@"country"];
                    if ([country isKindOfClass:[NSString class]]) {
                        place.country = country;
                    }
                }
                NSString *displayName = [json[@"display_name"] isKindOfClass:[NSString class]] ? json[@"display_name"] : nil;
                if (displayName.length) {
                    place.lines = [displayName componentsSeparatedByString:@", "];
                }
                result = [[GMSReverseGeocodeResponse alloc] init];
                result.results = place.locality.length || place.country.length || place.lines.count ? @[place] : @[];
            }
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            handler(result, resultError);
        });
    }] resume];
}

+ (NSString *)localityFromAddress:(NSDictionary *)address {
    NSArray<NSString *> *keys = @[@"city", @"town", @"village", @"municipality", @"hamlet", @"suburb", @"county"];
    for (NSString *key in keys) {
        id value = address[key];
        if ([value isKindOfClass:[NSString class]] && [value length] > 0) {
            return value;
        }
    }
    return nil;
}

@end

@implementation GMSServices
+ (void)provideAPIKey:(NSString *)APIKey {
    (void)APIKey;
}
@end

@implementation GMSPlacesClient
+ (void)provideAPIKey:(NSString *)APIKey {
    (void)APIKey;
}
@end

#pragma mark - Places search

@implementation GMSPlace
@end

@interface GMSAutocompleteViewController () <UITableViewDataSource, UITableViewDelegate, UISearchBarDelegate>
@property (nonatomic, strong) UISearchBar *searchBar;
@property (nonatomic, strong) UITableView *tableView;
@property (nonatomic, strong) UILabel *creditLabel;
@property (nonatomic, copy) NSArray<GMSPlace *> *places;
@property (nonatomic) NSInteger searchGeneration;
@end

@implementation GMSAutocompleteViewController

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    self.places = @[];

    UIButton *cancel = [UIButton buttonWithType:UIButtonTypeSystem];
    [cancel setTitle:NSLocalizedString(@"Cancel", nil) forState:UIControlStateNormal];
    [cancel addTarget:self action:@selector(cancelTapped) forControlEvents:UIControlEventTouchUpInside];
    cancel.translatesAutoresizingMaskIntoConstraints = NO;

    self.searchBar = [[UISearchBar alloc] init];
    self.searchBar.placeholder = NSLocalizedString(@"Search", nil);
    self.searchBar.delegate = self;
    self.searchBar.translatesAutoresizingMaskIntoConstraints = NO;

    self.tableView = [[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStylePlain];
    self.tableView.dataSource = self;
    self.tableView.delegate = self;
    self.tableView.translatesAutoresizingMaskIntoConstraints = NO;

    self.creditLabel = [[UILabel alloc] init];
    self.creditLabel.text = @"© OpenStreetMap contributors";
    self.creditLabel.font = [UIFont systemFontOfSize:12.0];
    self.creditLabel.textAlignment = NSTextAlignmentCenter;
    self.creditLabel.translatesAutoresizingMaskIntoConstraints = NO;

    [self.view addSubview:cancel];
    [self.view addSubview:self.searchBar];
    [self.view addSubview:self.tableView];
    [self.view addSubview:self.creditLabel];

    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [cancel.topAnchor constraintEqualToAnchor:safe.topAnchor constant:8.0],
        [cancel.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor constant:-12.0],
        [self.searchBar.topAnchor constraintEqualToAnchor:cancel.bottomAnchor constant:4.0],
        [self.searchBar.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [self.searchBar.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor],
        [self.tableView.topAnchor constraintEqualToAnchor:self.searchBar.bottomAnchor],
        [self.tableView.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [self.tableView.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor],
        [self.creditLabel.topAnchor constraintEqualToAnchor:self.tableView.bottomAnchor constant:4.0],
        [self.creditLabel.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [self.creditLabel.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor],
        [self.creditLabel.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor constant:-8.0],
        [self.creditLabel.heightAnchor constraintEqualToConstant:18.0],
    ]];
    [self.searchBar becomeFirstResponder];
}

- (void)cancelTapped {
    if ([self.delegate respondsToSelector:@selector(wasCancelled:)]) {
        [self.delegate wasCancelled:self];
    }
}

- (void)searchBar:(UISearchBar *)searchBar textDidChange:(NSString *)searchText {
    (void)searchBar;
    self.searchGeneration += 1;
    NSInteger generation = self.searchGeneration;
    NSString *query = [searchText stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (query.length == 0) {
        self.places = @[];
        [self.tableView reloadData];
        return;
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.35 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (generation != self.searchGeneration) {
            return;
        }
        [self runSearch:query generation:generation];
    });
}

- (void)runSearch:(NSString *)query generation:(NSInteger)generation {
    if ([self.delegate respondsToSelector:@selector(didRequestAutocompletePredictions:)]) {
        [self.delegate didRequestAutocompletePredictions:self];
    }
    NSString *encoded = [query stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLQueryAllowedCharacterSet]] ?: @"";
    NSString *urlString = [NSString stringWithFormat:@"%@/search?format=jsonv2&limit=8&q=%@", kCell411NominatimBaseURL, encoded];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlString]];
    [request setValue:kCell411NominatimUserAgent forHTTPHeaderField:@"User-Agent"];
    [[[NSURLSession sharedSession] dataTaskWithRequest:request
                                     completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (generation != self.searchGeneration) {
                return;
            }
            if ([self.delegate respondsToSelector:@selector(didUpdateAutocompletePredictions:)]) {
                [self.delegate didUpdateAutocompletePredictions:self];
            }
            if (error || !data) {
                if (error && [self.delegate respondsToSelector:@selector(viewController:didFailAutocompleteWithError:)]) {
                    [self.delegate viewController:self didFailAutocompleteWithError:error];
                }
                return;
            }
            NSArray *rows = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            NSMutableArray<GMSPlace *> *places = [NSMutableArray array];
            if ([rows isKindOfClass:[NSArray class]]) {
                for (NSDictionary *row in rows) {
                    if (![row isKindOfClass:[NSDictionary class]]) {
                        continue;
                    }
                    GMSPlace *place = [[GMSPlace alloc] init];
                    id name = row[@"name"];
                    id display = row[@"display_name"];
                    place.name = [name isKindOfClass:[NSString class]] && [name length] > 0 ? name : display;
                    place.formattedAddress = [display isKindOfClass:[NSString class]] ? display : place.name;
                    place.coordinate = CLLocationCoordinate2DMake([row[@"lat"] doubleValue], [row[@"lon"] doubleValue]);
                    place.attributions = nil;
                    [places addObject:place];
                }
            }
            self.places = places;
            [self.tableView reloadData];
        });
    }] resume];
}

- (NSInteger)tableView:(UITableView *)tableView numberOfRowsInSection:(NSInteger)section {
    (void)tableView;
    (void)section;
    return (NSInteger)self.places.count;
}

- (UITableViewCell *)tableView:(UITableView *)tableView cellForRowAtIndexPath:(NSIndexPath *)indexPath {
    UITableViewCell *cell = [tableView dequeueReusableCellWithIdentifier:@"place"];
    if (!cell) {
        cell = [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle reuseIdentifier:@"place"];
    }
    GMSPlace *place = self.places[(NSUInteger)indexPath.row];
    cell.textLabel.text = place.name;
    cell.detailTextLabel.text = place.formattedAddress;
    return cell;
}

- (void)tableView:(UITableView *)tableView didSelectRowAtIndexPath:(NSIndexPath *)indexPath {
    (void)tableView;
    GMSPlace *place = self.places[(NSUInteger)indexPath.row];
    if ([self.delegate respondsToSelector:@selector(viewController:didAutocompleteWithPlace:)]) {
        [self.delegate viewController:self didAutocompleteWithPlace:place];
    }
}

@end
