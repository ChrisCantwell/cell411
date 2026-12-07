//
//  ServerUtility.m
//  cell411
//
//  Created by Milan Agarwal on 26/04/16.
//  Copyright © 2016 Milan Agarwal. All rights reserved.
//

#import "ServerUtility.h"
#import "ConfigConstants.h"
#import "Constants.h"

#define FB_LIVE_BASEURL  @"http://"CNAME":81/"

@implementation ServerUtility

+(CLLocationCoordinate2D)coordinateFromLatLongString:(NSString *)latlong
{
    NSArray *parts = [latlong componentsSeparatedByString:@","];
    if (parts.count < 2) {
        return kCLLocationCoordinate2DInvalid;
    }
    return CLLocationCoordinate2DMake([parts[0] doubleValue], [parts[1] doubleValue]);
}

+(NSURLSessionDataTask *)getAddressForCoordinate:(NSString *)latlong andCompletion:(C411WebServiceHandler)completion
{
    CLLocationCoordinate2D coordinate = [self coordinateFromLatLongString:latlong];
    NSString *urlString = [NSString stringWithFormat:@"https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=%f&lon=%f", coordinate.latitude, coordinate.longitude];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlString]];
    [request setValue:@"Cell411/1.0 (ios)" forHTTPHeaderField:@"User-Agent"];
    NSURLSessionDataTask *task = [[NSURLSession sharedSession] dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error || !data) {
            if (completion) {
                completion(error, nil);
            }
            return;
        }
        NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSDictionary *address = [json isKindOfClass:[NSDictionary class]] ? json[@"address"] : nil;
        NSString *locality = @"";
        NSString *country = @"";
        if ([address isKindOfClass:[NSDictionary class]]) {
            for (NSString *key in @[ @"city", @"town", @"village", @"municipality", @"hamlet", @"county" ]) {
                id value = address[key];
                if ([value isKindOfClass:[NSString class]] && [value length] > 0) {
                    locality = value;
                    break;
                }
            }
            if ([address[@"country"] isKindOfClass:[NSString class]]) {
                country = address[@"country"];
            }
        }
        NSString *formatted = [json[@"display_name"] isKindOfClass:[NSString class]] ? json[@"display_name"] : locality;
        NSDictionary *shaped = @{
            @"results": @[@{
                @"formatted_address": formatted ?: @"",
                @"address_components": @[
                    @{@"long_name": locality, @"short_name": locality, @"types": @[ @"locality" ]},
                    @{@"long_name": country, @"short_name": country, @"types": @[ @"country" ]}
                ]
            }]
        };
        if (completion) {
            completion(nil, shaped);
        }
    }];
    [task resume];
    return task;
}

+(NSURLSessionDataTask *)getDistanceAndDurationMatrixFromLocation:(NSString *)originLatlong toLocation:(NSString *)destLatlong andCompletion:(C411WebServiceHandler)completion
{
    CLLocationCoordinate2D origin = [self coordinateFromLatLongString:originLatlong];
    CLLocationCoordinate2D destination = [self coordinateFromLatLongString:destLatlong];
    NSString *urlString = [NSString stringWithFormat:@"%@/%f,%f;%f,%f?overview=false",
                           kCell411OSRMRouteBaseURL,
                           origin.longitude, origin.latitude,
                           destination.longitude, destination.latitude];
    NSURLSessionDataTask *task = [[NSURLSession sharedSession] dataTaskWithRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:urlString]]
                                                                 completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error || !data) {
            if (completion) {
                completion(error, nil);
            }
            return;
        }
        NSDictionary *json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSDictionary *route = nil;
        if ([json[@"routes"] isKindOfClass:[NSArray class]]) {
            route = [json[@"routes"] firstObject];
        }
        NSDictionary *shaped = @{@"rows": @[]};
        if ([route isKindOfClass:[NSDictionary class]] && [json[@"code"] isEqual:@"Ok"]) {
            shaped = @{
                @"rows": @[@{
                    @"elements": @[@{
                        @"status": @"OK",
                        @"distance": @{@"value": route[@"distance"] ?: @0},
                        @"duration": @{@"value": route[@"duration"] ?: @0}
                    }]
                }]
            };
        }
        if (completion) {
            completion(nil, shaped);
        }
    }];
    [task resume];
    return task;
}


+(NSURLSessionDataTask *)streamVideoToFBPageWithDetails:(NSDictionary *)dictStreamDetails andCompletion:(C411WebServiceHandler)completion
{
    NSString *strStreamVideoToFBPageUrl =  [NSString stringWithFormat:@"%@%@",FB_LIVE_BASEURL,kStreamVideoToSocialMediaAPIName];
    NSString *strUrlWithParams = [self stringByAppendingParams:dictStreamDetails toUrlString:strStreamVideoToFBPageUrl];
    AFHTTPSessionManager *manager = [AFHTTPSessionManager manager];
    AFHTTPResponseSerializer *responseSerializer = [AFHTTPResponseSerializer serializer];
    manager.responseSerializer = responseSerializer;
    NSString *strEncodedUrl = [strUrlWithParams stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    NSLog(@"#m->\nParams = %@\nurl=%@\n<--#m",dictStreamDetails,strEncodedUrl);
    NSURLSessionDataTask *dataTask = [manager GET:strEncodedUrl parameters:nil progress:nil success:^(NSURLSessionDataTask * _Nonnull task, id  _Nullable responseObject) {
        
        if(completion != NULL){
        
            completion(nil,responseObject);
            
        }
        
    } failure:^(NSURLSessionDataTask * _Nullable task, NSError * _Nonnull error) {
        
        if(completion != NULL){
            
            completion(error,nil);
            
        }
        
    }];
    
    return dataTask;

}

+(NSURLSessionDataTask *)sendAlertToSecurityGuardsWithDetails:(NSDictionary *)dictAlertDetails andCompletion:(C411WebServiceHandler)completion
{
    NSString *strSendAlertToPortalUrl = [API_BASE_URL stringByAppendingString:ALERT_PORTAL_USERS_API_NAME_BROADCAST_ALERT];
    return [self createPOSTRequestWithParams:dictAlertDetails urlString:strSendAlertToPortalUrl andCompletion:completion];

}

// Direct Twilio access removed. Implement authenticated, rate-limited server-side SMS.
+(NSURLSessionDataTask *)sendSms:(NSString *)strMessage onNumber:(NSString *)strContactNumber withCompletion:(C411WebServiceHandler)completion
{
    if (completion) completion([NSError errorWithDomain:@"Cell411.LegacyDisabled" code:1 userInfo:@{NSLocalizedDescriptionKey: @"SMS requires a configured backend; client-side provider credentials are prohibited."}], nil);
    return nil;
}

+(NSURLSessionDataTask *)uploadImage:(NSData *)imageData withType:(NSString *)strImageType imageName:(NSString *)strImageName forUserWithId:(NSString *)strUserId withCompletion:(C411WebServiceHandler)completion
{
    NSString *strModeType = @"";
#if DEBUG
    strModeType = MODE_TYPE_DEV;
#else
    strModeType = MODE_TYPE_PROD;

#endif
    
    NSString *strUserIdWithImageName = [strUserId stringByAppendingString:strImageName];
    NSDictionary *dictParams = @{UPDATE_PIC_API_PARAM_USER_ID:strUserIdWithImageName,
                                 UPDATE_PIC_API_PARAM_IMAGE_TYPE:strImageType,
                                 UPDATE_PIC_API_PARAM_MODE:strModeType,
                                 UPDATE_PIC_API_PARAM_APP_ID:CLIENT_FIRM_ID
                                 };
    NSString *strUpdatePicUrl = [API_BASE_URL stringByAppendingString:API_NAME_UPDATE_PIC];
    NSString *strUrlWithParams = [self stringByAppendingParams:dictParams toUrlString:strUpdatePicUrl];
    NSString *strEncodedUrl = [strUrlWithParams stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    
    NSMutableURLRequest *uploadImageRequest = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:strEncodedUrl]];
    [uploadImageRequest setHTTPMethod:@"PUT"];
    [uploadImageRequest addValue:@"image/png" forHTTPHeaderField:@"Content-Type"];
    [uploadImageRequest setHTTPBody:imageData];
    
    [NSURLConnection sendAsynchronousRequest:uploadImageRequest queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *response, NSData *data, NSError *connectionError) {
        
        if (completion != NULL) {
           
            id jsonData = nil;
            if (data && ![data isKindOfClass:[NSNull class]]) {
               
                NSError *error = nil;
                jsonData = [NSJSONSerialization JSONObjectWithData:data options:NSJSONReadingMutableContainers error:&error];
                
            }
        
            completion(connectionError,jsonData);
        }
        
        
    }];

/*
    NSDictionary *dictBody = @{@"Body":imageData};
    AFHTTPSessionManager *manager = [AFHTTPSessionManager manager];
    manager.requestSerializer = [AFHTTPRequestSerializer serializer];
    [manager.requestSerializer setValue:@"image/png" forHTTPHeaderField:@"Content-Type"];
    return [manager POST:strEncodedUrl parameters:dictBody progress:nil success:^(NSURLSessionDataTask * _Nonnull task, id  _Nullable responseObject) {
 
        completion(nil,responseObject);
        
    } failure:^(NSURLSessionDataTask * _Nullable task, NSError * _Nonnull error) {
        
        completion(error,nil);
    }];
*/
    
    return nil;
    
}

+(NSURLSessionDataTask *)getAppVersionsWithCompletion:(C411WebServiceHandler)completion
{
    
    NSString *strAppVersionsUrl = [API_BASE_URL stringByAppendingString:APP_VERSION_API_NAME];
    NSDictionary *dictParams = @{API_PARAM_PLATFORM:API_PLATFORM_VALUE,
                                 API_PARAM_APP_ID:CLIENT_FIRM_ID};
    return [self createGETRequestWithParams:dictParams urlString:strAppVersionsUrl andCompletion:completion];
    
    
}

+(NSURLSessionDataTask *)getOverpassAmenities:(NSArray *)arrAmenityType aroundLocation:(CLLocationCoordinate2D)locCoordinate withRadius:(NSInteger)radius andCompletion:(C411WebServiceHandler)completion {
    
    ///Contruct the data statement to pass as data param value
    NSString *strBBox = [NSString stringWithFormat:@"(around:%d,%f,%f);",(int)radius, locCoordinate.latitude, locCoordinate.longitude];
    NSMutableString *strDataValue = [NSMutableString stringWithString:kOverpassAPIStatementOut];
    [strDataValue appendString:@"("];
    for (NSString *strAmenityType in arrAmenityType) {
        [strDataValue appendFormat:kOverpassAPIStatementNodeWithDynamicAmenity,strAmenityType];
        [strDataValue appendString:strBBox];
    }
    [strDataValue appendString:@");"];
    [strDataValue appendString:kOverpassAPIStatementOutMeta];
    NSDictionary *dictParams = @{kOverpassAPIParamData: strDataValue};
     return [self createGETRequestWithParams:dictParams urlString:kOverpassAPIBaseURL andCompletion:completion];
}

#if NOTIFICATION_ACK_ENABLED
+(NSURLSessionDataTask *)sendAckForAlertNotificationWithDetails:(NSDictionary *)dictAlertAckDetails andCompletion:(C411WebServiceHandler)completion
{
    NSString *strSendAlertAckUrl = [API_BASE_URL stringByAppendingString:ACK_RECEIVED_ALERT_API_NAME];
    return [self createPOSTRequestWithParams:dictAlertAckDetails urlString:strSendAlertAckUrl andCompletion:completion];
    
}
#endif

#if APP_IER

+(NSURLSessionDataTask *)postIERAlertWithDetails:(NSDictionary *)dictAlertDetails  andCompletion:(C411WebServiceHandler)completion
{
    /*LMA_INTEGRATION
    return [self callIERAPIEndpointWithId:LMA_ALERT_API_ID apiKey:LMA_ALERT_API_KEY apiParams:dictAlertDetails andCompletion:completion];
    */
    NSString *strSendIERAlertsUrl = [IER_API_BASE_URL stringByAppendingString:IER_API_NAME_ALERT];
    return [self createPOSTRequestWithParams:dictAlertDetails urlString:strSendIERAlertsUrl andCompletion:completion];
}

// Removed obsolete multipart integration containing personal/test identifiers.
+(NSURLSessionDataTask *)postIERPhotoAlert:(UIImage *)imgPhoto withDetails:(NSDictionary *)dictAlertDetails andCompletion:(C411WebServiceHandler)completion
{
    if (completion) completion([NSError errorWithDomain:@"Cell411.LegacyDisabled" code:2 userInfo:@{NSLocalizedDescriptionKey: @"Photo integration requires backend adaptation."}], nil);
    return nil;
}

+(NSURLSessionDataTask *)registerIERUserWithDetails:(NSDictionary *)dictRegDetails  andCompletion:(C411WebServiceHandler)completion
{
    /*LMA_INTEGRATION
     return [self callIERAPIEndpointWithId:LMA_REG_API_ID apiKey:LMA_REG_API_KEY apiParams:dictRegDetails andCompletion:completion];
    */
    
    NSString *strRegisterIERUserUrl = [IER_API_BASE_URL stringByAppendingString:IER_API_NAME_REG];
    return [self createPOSTRequestWithParams:dictRegDetails urlString:strRegisterIERUserUrl andCompletion:completion];

    
}

+(NSURLSessionDataTask *)updateIERUserWithDetails:(NSDictionary *)dictUserDetails  andCompletion:(C411WebServiceHandler)completion
{
    /*LMA_INTEGRATION
     return [self callIERAPIEndpointWithId:LMA_REG_API_ID apiKey:LMA_REG_API_KEY apiParams:dictRegDetails andCompletion:completion];
     */
    
    NSString *strUpdateIERUserUrl = [IER_API_BASE_URL stringByAppendingString:IER_API_NAME_UPDATE_PROFILE];
    return [self createPOSTRequestWithParams:dictUserDetails urlString:strUpdateIERUserUrl andCompletion:completion];
    
    
}


/*LMA_INTEGRATION
 +(NSURLSessionDataTask *)callIERAPIEndpointWithId:(NSString *)strApiId apiKey:(NSString *)strApiKey apiParams:(NSDictionary *)dictApiParams andCompletion:(C411WebServiceHandler)completion
{
    NSString *strIERApiUrl=[LMA_API_BASE_URL stringByAppendingString:strApiId];
    
    AFHTTPSessionManager *manager = [AFHTTPSessionManager manager];
    manager.requestSerializer = [AFJSONRequestSerializer serializer];
    AFJSONResponseSerializer *responseSerializer = [AFJSONResponseSerializer serializer];
    responseSerializer.removesKeysWithNullValues = YES;
    manager.responseSerializer = responseSerializer;
    [manager.requestSerializer setValue:strApiKey forHTTPHeaderField:LMA_API_HEADER_NDX_KEY];
    NSString *strEncodedUrl = [strIERApiUrl stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    NSURLSessionDataTask *dataTask = [manager POST:strEncodedUrl parameters:dictApiParams constructingBodyWithBlock:^(id<AFMultipartFormData>  _Nonnull formData) {
        
        
    } progress:nil success:^(NSURLSessionDataTask * _Nonnull task, id  _Nullable responseObject) {
        
        completion(nil,responseObject);
        //NSLog(@"Success: %@", responseObject);
        
    } failure:^(NSURLSessionDataTask * _Nullable task, NSError * _Nonnull error) {
        
        completion(error,nil);
        NSLog(@"Error: %@", error);
        
    }];
    
    return dataTask;
    
    
}
*/

#endif


//****************************************************
#pragma mark - Helper Method for POST and GET request
//****************************************************


+(NSURLSessionDataTask *)createPOSTRequestWithParams:(NSDictionary *)dictParams urlString:(NSString *)strUrl andCompletion:(C411WebServiceHandler)completion
{
    AFHTTPSessionManager *manager = [AFHTTPSessionManager manager];
    manager.requestSerializer = [AFJSONRequestSerializer serializer];
    AFJSONResponseSerializer *responseSerializer = [AFJSONResponseSerializer serializer];
    responseSerializer.removesKeysWithNullValues = YES;
    manager.responseSerializer = responseSerializer;
    
    NSString *strEncodedUrl = [strUrl stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    NSURLSessionDataTask *dataTask = [manager POST:strEncodedUrl parameters:dictParams progress:nil success:^(NSURLSessionDataTask * _Nonnull task, id  _Nullable responseObject) {
        
        if(completion != NULL){
            
            completion(nil,responseObject);
        }
        
    } failure:^(NSURLSessionDataTask * _Nullable task, NSError * _Nonnull error) {
        
        if(completion != NULL){
            
            completion(error,nil);
        }
    }];
    
    return dataTask;
}

+(NSURLSessionDataTask *)createGETRequestWithParams:(NSDictionary *)dictParams urlString:(NSString *)strUrl andCompletion:(C411WebServiceHandler)completion
{
    NSString *strUrlWithParams = [self stringByAppendingParams:dictParams toUrlString:strUrl];
    AFHTTPSessionManager *manager = [AFHTTPSessionManager manager];
    AFJSONResponseSerializer *responseSerializer = [AFJSONResponseSerializer serializer];
    responseSerializer.removesKeysWithNullValues = YES;
    manager.responseSerializer = responseSerializer;
    NSString *strEncodedUrl = [strUrlWithParams stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    NSURLSessionDataTask *dataTask = [manager GET:strEncodedUrl parameters:nil progress:nil success:^(NSURLSessionDataTask * _Nonnull task, id  _Nullable responseObject) {
       
        if(completion != NULL){
            
            completion(nil,responseObject);
        }

    } failure:^(NSURLSessionDataTask * _Nullable task, NSError * _Nonnull error) {
        
        if(completion != NULL){
            
            completion(error,nil);
        }

    }];
    
    return dataTask;
}

+(NSString *)stringByAppendingParams:(NSDictionary *)dictParams toUrlString:(NSString *)strUrl
{
    if (strUrl.length > 0) {
        
        NSMutableString *strUrlWithParams = [NSMutableString stringWithString:strUrl];
        if (dictParams.count > 0) {
            ///Append ? for first param
            [strUrlWithParams appendString:@"?"];
            
            for (id paramName in [dictParams allKeys]) {
                
                ///Get value associated to param name
                id paramVal = [dictParams objectForKey:paramName];
                
                ///Append Param
                [strUrlWithParams appendFormat:@"%@=%@&",paramName,paramVal];
            }
            
            ///Remove & from last
            NSRange lastCharRange = NSMakeRange(strUrlWithParams.length - 1, 1);
            [strUrlWithParams deleteCharactersInRange:lastCharRange];
            
        }
        
        return strUrlWithParams;
    }
    
    return nil;
}

+(NSDictionary *)getParamsFromUrl:(NSURL *)url
{
    NSString *strUrl = [url absoluteString];
    NSMutableDictionary *dictParams = nil;

    NSArray *arrUrlParts = [strUrl componentsSeparatedByString:@"?"];
    if (arrUrlParts.count == 2) {
        
        NSString *strParamsPart = arrUrlParts[1];
        NSArray *arrParams = [strParamsPart componentsSeparatedByString:@"&"];
            dictParams = [NSMutableDictionary dictionary];
            
            for (NSString *strKeyValuePair in arrParams) {
                
                NSArray *arrKeyValuePair = [strKeyValuePair componentsSeparatedByString:@"="];
                
                if (arrKeyValuePair.count == 2) {
                    
                    dictParams[arrKeyValuePair[0]] = arrKeyValuePair[1];
                    
                }
                
                
                
            }
            
     }
    
    return dictParams;
}

@end
