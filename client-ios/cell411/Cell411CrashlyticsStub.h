//
//  Cell411CrashlyticsStub.h
//
//  Local no-op stand-in for the removed Fabric and Crashlytics pods.
//

#import <Foundation/Foundation.h>

@interface Crashlytics : NSObject
+ (instancetype)sharedInstance;
- (void)setUserIdentifier:(NSString *)identifier;
- (void)setUserName:(NSString *)name;
@end

@interface Fabric : NSObject
+ (instancetype)with:(NSArray *)kitClasses;
@end

#define CrashlyticsKit [Crashlytics sharedInstance]
