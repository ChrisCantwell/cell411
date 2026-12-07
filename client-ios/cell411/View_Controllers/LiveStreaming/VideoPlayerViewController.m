//
//  VideoPlayerViewController.m
//
//  Live broadcast screen. Wowza GoCoder is gone. Publishing is BYO RTMP via
//  HaishinKit (see C411RTMPBroadcast). The alert flow around this screen is unchanged.
//

#import "VideoPlayerViewController.h"
#import "AppDelegate.h"
#import "Constants.h"
#import "C411AppDefaults.h"

#if VIDEO_STREAMING_ENABLED
#import "C411RTMPBroadcast.h"
#if APP_GTA
#import "GTA-Swift.h"
#else
#import "cell411-Swift.h"
#endif
#endif

@interface VideoPlayerViewController ()
@property (nonatomic, weak) IBOutlet UIButton *broadcastButton;
@property (nonatomic, weak) IBOutlet UIButton *settingsButton;
@property (nonatomic, weak) IBOutlet UIButton *switchCameraButton;
@property (nonatomic, weak) IBOutlet UIButton *torchButton;
@property (nonatomic, weak) IBOutlet UIButton *micButton;
@property (nonatomic, assign, getter=isFirstTime) BOOL firstTime;
- (IBAction)barBtnBackTapped:(UIBarButtonItem *)sender;
@end

#if VIDEO_STREAMING_ENABLED
@interface VideoPlayerViewController () <C411RTMPBroadcastDelegate>
@property (nonatomic, strong) C411RTMPBroadcast *broadcast;
@property (nonatomic, assign) NSInteger liveGeneration;
@property (nonatomic, assign) BOOL didNotifyLive;
@end
#endif

@implementation VideoPlayerViewController

- (NSString *)watchURL {
#if VIDEO_STREAMING_ENABLED
    return [C411RTMPBroadcast currentWatchURL];
#else
    return nil;
#endif
}

#if VIDEO_STREAMING_ENABLED

- (void)viewDidLoad {
    [super viewDidLoad];
    [AppDelegate showToastOnView:self.view withMessage:NSLocalizedString(@"Video streaming starting...", nil)];
    self.settingsButton.hidden = YES;
    self.firstTime = YES;
    self.broadcast = [[C411RTMPBroadcast alloc] init];
    self.broadcast.delegate = self;
    UIView *preview = self.broadcast.cameraPreview;
    preview.frame = self.view.bounds;
    preview.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self.view insertSubview:preview atIndex:0];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    self.broadcast.cameraPreview.frame = self.view.bounds;
}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    self.navigationController.navigationBarHidden = NO;
    [AppDelegate sharedInstance].shouldRotate = YES;
    [[UIDevice currentDevice] setOrientation:UIInterfaceOrientationLandscapeRight];
}

- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    if (!self.isFirstTime) {
        return;
    }
    self.firstTime = NO;
    [self.broadcast startPreview];
    if ([C411RTMPBroadcast hasDestination]) {
        [self.broadcast startBroadcast];
    } else {
        [self presentDestinationForm];
    }
}

- (void)viewWillDisappear:(BOOL)animated {
    [super viewWillDisappear:animated];
    [AppDelegate sharedInstance].shouldRotate = NO;
    [[UIDevice currentDevice] setOrientation:UIInterfaceOrientationLandscapeRight];
    [[UIDevice currentDevice] setOrientation:UIInterfaceOrientationPortrait];
}

- (BOOL)prefersStatusBarHidden {
    return YES;
}

- (void)finishAndClose {
    self.liveGeneration += 1;
    [self.broadcast stopBroadcast];
    [self.delegate videoBroadcastingVCDidClosed:self];
    self.delegate = nil;
    [self.navigationController popViewControllerAnimated:YES];
}

- (IBAction)didTapBroadcastButton:(id)sender {
    (void)sender;
    if (self.broadcast.isLive) {
        [AppDelegate showToastOnView:self.view withMessage:NSLocalizedString(@"Video streaming stopping...", nil)];
        [self finishAndClose];
        return;
    }
    if (![C411RTMPBroadcast hasDestination]) {
        [self presentDestinationForm];
        return;
    }
    self.broadcastButton.enabled = NO;
    [self.broadcast startBroadcast];
}

- (IBAction)didTapSwitchCameraButton:(id)sender {
    (void)sender;
    [self.broadcast flipCamera];
}

- (IBAction)didTapTorchButton:(id)sender {
    (void)sender;
    [self.broadcast toggleTorch];
}

- (IBAction)didTapMicButton:(id)sender {
    (void)sender;
    [self.broadcast toggleMuted];
    BOOL muted = self.broadcast.isMuted;
    [self.micButton setImage:[UIImage imageNamed:(muted ? @"mic_off_button" : @"mic_on_button")] forState:UIControlStateNormal];
}

- (IBAction)didTapSettingsButton:(id)sender {
    (void)sender;
    [self presentDestinationForm];
}

- (IBAction)barBtnBackTapped:(UIBarButtonItem *)sender {
    (void)sender;
    [self finishAndClose];
}

- (void)presentDestinationForm {
    UIAlertController *form = [UIAlertController alertControllerWithTitle:NSLocalizedString(@"Stream setup", nil)
                                                                   message:NSLocalizedString(@"Bring your own RTMP server. The stream key stays on this device and is not sent to Cell411. Leave the key blank to keep the saved one.", nil)
                                                            preferredStyle:UIAlertControllerStyleAlert];
    [form addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"rtmp:// or rtmps:// ingest URL";
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
        field.keyboardType = UIKeyboardTypeURL;
    }];
    [form addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"Stream key";
        field.secureTextEntry = YES;
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
    }];
    [form addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"Username (optional)";
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
    }];
    [form addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"Password (optional)";
        field.secureTextEntry = YES;
    }];
    [form addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"Watch URL (optional, https://)";
        field.keyboardType = UIKeyboardTypeURL;
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
        NSString *watch = [C411RTMPBroadcast currentWatchURL];
        if (watch.length > 0) {
            field.text = watch;
        }
    }];
    __weak typeof(self) weakSelf = self;
    [form addAction:[UIAlertAction actionWithTitle:NSLocalizedString(@"Cancel", nil) style:UIAlertActionStyleCancel handler:nil]];
    [form addAction:[UIAlertAction actionWithTitle:NSLocalizedString(@"Save", nil) style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        (void)action;
        NSArray<UITextField *> *fields = form.textFields;
        NSString *problem = [C411RTMPBroadcast saveDestinationWithIngestURL:fields[0].text ?: @""
                                                                  streamKey:fields[1].text ?: @""
                                                                   username:fields[2].text ?: @""
                                                                   password:fields[3].text ?: @""
                                                                   watchURL:fields[4].text ?: @""];
        if (problem.length > 0) {
            [weakSelf showMessage:problem];
            return;
        }
        if (!weakSelf.broadcast.isLive) {
            [weakSelf.broadcast startBroadcast];
        }
    }]];
    [self presentViewController:form animated:YES completion:nil];
}

- (void)showMessage:(NSString *)message {
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:NSLocalizedString(@"Live streaming", nil)
                                                                    message:message
                                                             preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:NSLocalizedString(@"OK", nil) style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}

#pragma mark - C411RTMPBroadcastDelegate

- (void)rtmpBroadcastDidGoLive:(C411RTMPBroadcast *)broadcast {
    (void)broadcast;
    self.broadcastButton.enabled = YES;
    [self.broadcastButton setImage:[UIImage imageNamed:@"pause_button"] forState:UIControlStateNormal];
    self.micButton.hidden = NO;
    self.micButton.enabled = YES;
    if (self.didNotifyLive) {
        return;
    }
    self.liveGeneration += 1;
    NSInteger generation = self.liveGeneration;
    __weak typeof(self) weakSelf = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(10 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (!weakSelf || generation != weakSelf.liveGeneration || !weakSelf.broadcast.isLive || weakSelf.didNotifyLive) {
            return;
        }
        weakSelf.didNotifyLive = YES;
        [weakSelf.delegate videoBroadcastingVCDidStartBroadcasting:weakSelf];
    });
}

- (void)rtmpBroadcastDidStop:(C411RTMPBroadcast *)broadcast {
    (void)broadcast;
    [self.broadcastButton setImage:[UIImage imageNamed:@"play_button"] forState:UIControlStateNormal];
    self.broadcastButton.enabled = YES;
}

- (void)rtmpBroadcast:(C411RTMPBroadcast *)broadcast failedWithRedactedMessage:(NSString *)message {
    (void)broadcast;
    self.broadcastButton.enabled = YES;
    [self showMessage:message];
}

#endif

@end
