#import "SceneDelegate.h"
#import "AppDelegate.h"

@interface AppDelegate (Cell411SceneStartup)
- (BOOL)canShowMainInterface;
- (void)showMainInterface;
@end

@implementation SceneDelegate

- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)connectionOptions {
    if (![scene isKindOfClass:[UIWindowScene class]]) {
        return;
    }

    UIWindowScene *windowScene = (UIWindowScene *)scene;
    UIWindow *window = windowScene.windows.firstObject;
    if (window == nil) {
        // iOS 27 creates the scene but does not build a window from UISceneStoryboardFile alone.
        UIStoryboard *storyboard = [UIStoryboard storyboardWithName:@"Main" bundle:nil];
        window = [[UIWindow alloc] initWithWindowScene:windowScene];
        window.rootViewController = [storyboard instantiateInitialViewController];
        [window makeKeyAndVisible];
    }

    self.window = window;
    AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
    if (appDelegate.window == nil) {
        appDelegate.window = window;
    }
    if (appDelegate.window.rootViewController.storyboard != nil && [appDelegate canShowMainInterface]) {
        [appDelegate showMainInterface];
    }
}

@end
