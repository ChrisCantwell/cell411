//
//  C411RTMPBroadcast.h
//
//  ObjC surface for the HaishinKit RTMP publisher. The class is implemented in Swift.
//

#import <Foundation/Foundation.h>

@class C411RTMPBroadcast;

NS_ASSUME_NONNULL_BEGIN

@protocol C411RTMPBroadcastDelegate <NSObject>
- (void)rtmpBroadcastDidGoLive:(C411RTMPBroadcast *)broadcast;
- (void)rtmpBroadcastDidStop:(C411RTMPBroadcast *)broadcast;
/// Message is already redacted. It never contains the stream key or password.
- (void)rtmpBroadcast:(C411RTMPBroadcast *)broadcast failedWithRedactedMessage:(NSString *)message;
@end

NS_ASSUME_NONNULL_END
