#import <XCTest/XCTest.h>

@interface cell411UITests : XCTestCase
@end

@implementation cell411UITests

- (void)setUp {
    [super setUp];
    self.continueAfterFailure = NO;
}

- (void)openSignIn:(XCUIApplication *)app {
    XCUIElement *signIn = app.buttons[@"Sign In"].firstMatch;
    XCTAssertTrue([signIn waitForExistenceWithTimeout:15], @"Start from a signed-out Simulator.");
    [signIn tap];
    XCTAssertTrue([app.textFields[@"login.email"] waitForExistenceWithTimeout:5]);
    XCTAssertTrue(app.secureTextFields[@"login.password"].exists);
}

- (void)testSignInForm {
    XCUIApplication *app = [[XCUIApplication alloc] init];
    [app launch];
    [self openSignIn:app];
    XCTAssertTrue(app.buttons[@"login.submit"].exists);
}

- (void)testSessionSurvivesRelaunch {
    NSDictionary *env = NSProcessInfo.processInfo.environment;
    NSString *email = env[@"CELL411_UI_TEST_EMAIL"];
    NSString *password = env[@"CELL411_UI_TEST_PASSWORD"];
    XCTAssertTrue(email.length > 0 && password.length > 0, @"Configure a dedicated test account.");

    XCUIApplication *app = [[XCUIApplication alloc] init];
    [app launch];
    [self openSignIn:app];
    XCUIElement *emailField = app.textFields[@"login.email"];
    XCUIElement *passwordField = app.secureTextFields[@"login.password"];
    [emailField tap];
    [emailField typeText:email];
    [passwordField tap];
    [passwordField typeText:password];
    [app.buttons[@"login.submit"] tap];

    XCUIElement *chats = app.tabBars.buttons[@"Chats"];
    XCTAssertTrue([chats waitForExistenceWithTimeout:30], @"Normal sign-in did not reach the main tabs.");
    [app terminate];
    [app launch];
    XCTAssertTrue([chats waitForExistenceWithTimeout:20], @"The main tabs did not return after relaunch.");
    [chats tap];
}

@end
