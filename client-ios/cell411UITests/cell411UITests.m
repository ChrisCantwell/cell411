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

#pragma mark - Private Cell helpers

- (void)signInOnApp:(XCUIApplication *)app email:(NSString *)email password:(NSString *)password {
    [self openSignIn:app];
    XCUIElement *emailField = app.textFields[@"login.email"];
    XCUIElement *passwordField = app.secureTextFields[@"login.password"];
    [emailField tap];
    [emailField typeText:email];
    [passwordField tap];
    [passwordField typeText:password];
    [app.buttons[@"login.submit"] tap];
}

/// Opens the create-cells action sheet from the Cells screen. Its bar button is the
/// image-only "ic_cell" item wired to barBtnShowCreateCellsOptionTapped:
/// (Main.storyboard), so it has no title or accessibility identifier; try the asset name
/// first, then probe the unlabeled right-side bar buttons (the other one is the
/// notification bell, C411BaseVC.m barBtnNotificationTapped:).
- (void)openCreateCellsSheetOnApp:(XCUIApplication *)app {
    XCUIElement *cellsNav = app.navigationBars[@"Cells"];
    XCTAssertTrue([cellsNav waitForExistenceWithTimeout:10], @"The Cells screen did not open.");
    NSMutableArray<XCUIElement *> *candidates = [NSMutableArray array];
    XCUIElement *createButton = app.buttons[@"cells.createCell"];
    if (createButton.exists) {
        [candidates addObject:createButton];
    }
    XCUIElement *assetButton = app.buttons[@"ic_cell"];
    if (assetButton.exists && assetButton != createButton) {
        [candidates addObject:assetButton];
    }
    if (candidates.count == 0) {
        XCUIElementQuery *navButtons = cellsNav.buttons;
        for (NSUInteger index = 0; index < navButtons.count; index++) {
            XCUIElement *button = [navButtons elementBoundByIndex:index];
            if (button.label.length > 0) {
                continue;///titled items, e.g. the system Search item
            }
            if ((button.frame.origin.x + button.frame.size.width / 2) < (cellsNav.frame.origin.x + cellsNav.frame.size.width / 2)) {
                continue;///the left-side menu button
            }
            [candidates addObject:button];
        }
        ///rightBarButtonItems are laid out right-to-left in array order and Main.storyboard
        ///lists "ic_cell" last of the right items, so try the leftmost one first
        [candidates sortUsingComparator:^NSComparisonResult(XCUIElement *lhs, XCUIElement *rhs) {
            return [@(lhs.frame.origin.x) compare:@(rhs.frame.origin.x)];
        }];
    }
    XCTAssertTrue(candidates.count > 0, @"No create-cells bar button found on the Cells screen.");
    for (XCUIElement *candidate in candidates) {
        [candidate tap];
        if ([app.buttons[@"Create Private Cell"] waitForExistenceWithTimeout:5]) {
            return;
        }
        [self undoUnexpectedPushOnApp:app];
    }
    NSLog(@"NAV_BUTTONS_DISCOVERY %@", cellsNav.buttons.debugDescription);
    XCTFail(@"The create-cells action sheet did not open.");
}

/// Best-effort recovery when a probed bar button pushed a screen (e.g. Notifications) instead.
- (void)undoUnexpectedPushOnApp:(XCUIApplication *)app {
    [NSThread sleepForTimeInterval:1.0];///let the push animation settle
    XCUIElement *cellsNav = app.navigationBars[@"Cells"];
    if ([cellsNav isHittable]) {
        return;///nothing was pushed, so leave the Cells screen alone
    }
    XCUICoordinate *leftEdge = [app coordinateWithNormalizedOffset:CGVectorMake(0.01, 0.5)];
    XCUICoordinate *middle = [app coordinateWithNormalizedOffset:CGVectorMake(0.9, 0.5)];
    [leftEdge pressForDuration:0.1 thenDragToCoordinate:middle];///interactive pop
    [NSThread sleepForTimeInterval:1.0];
}

/// The create popup's name field only exposes its "Cell name" placeholder
/// (C411CellsVC.m showCreatePrivateCellPopup).
- (XCUIElement *)alertFieldWithPlaceholder:(NSString *)placeholder onApp:(XCUIApplication *)app {
    XCUIElement *byLabel = app.textFields[placeholder];
    if (byLabel.exists) {
        return byLabel;
    }
    return [app.textFields elementMatchingPredicate:[NSPredicate predicateWithFormat:@"placeholderValue == %@", placeholder]];
}

/// Best-effort cleanup. Tapping a My Private Cells row only offers member add/remove and
/// Cancel (C411MyPrivateCellsVC.m didSelectRowAtIndexPath:), so there is normally no delete
/// action to tap; accept one if the UI ever grows it, otherwise just dismiss the picker.
- (void)deletePrivateCellNamed:(NSString *)cellName onApp:(XCUIApplication *)app {
    XCUIElement *row = app.tables.staticTexts[cellName];
    if (![row waitForExistenceWithTimeout:5]) {
        return;
    }
    [row tap];
    NSPredicate *deleteAction = [NSPredicate predicateWithFormat:@"label BEGINSWITH[c] %@", @"Delete"];
    XCUIElement *deleteButton = [app.buttons elementMatchingPredicate:deleteAction];
    if ([deleteButton waitForExistenceWithTimeout:3]) {
        [deleteButton tap];
        XCUIElement *confirmButton = [app.buttons elementMatchingPredicate:deleteAction];
        if ([confirmButton waitForExistenceWithTimeout:3]) {
            [confirmButton tap];
        }
        return;
    }
    for (NSString *dismissLabel in @[@"Cancel", @"Ok", @"OK"]) {
        XCUIElement *dismissButton = app.buttons[dismissLabel];
        if (dismissButton.exists) {
            [dismissButton tap];
            return;
        }
    }
}

- (void)testPrivateCellLifecycleSurvivesRelaunch {
    NSDictionary *env = NSProcessInfo.processInfo.environment;
    NSString *email = env[@"CELL411_UI_TEST_EMAIL"] ?: env[@"TEST_RUNNER_CELL411_UI_TEST_EMAIL"];
    NSString *password = env[@"CELL411_UI_TEST_PASSWORD"] ?: env[@"TEST_RUNNER_CELL411_UI_TEST_PASSWORD"];
    XCTAssertTrue(email.length > 0 && password.length > 0, @"Configure a dedicated test account.");
    NSString *cellName = [NSString stringWithFormat:@"UITest Cell %@", [[NSUUID UUID].UUIDString substringToIndex:8]];

    XCUIApplication *app = [[XCUIApplication alloc] init];
    [app launch];
    [self signInOnApp:app email:email password:password];

    XCUIElement *cellsTab = app.tabBars.buttons[@"Cells"];
    XCTAssertTrue([cellsTab waitForExistenceWithTimeout:30], @"Normal sign-in did not reach the main tabs.");
    [cellsTab tap];
    [self openCreateCellsSheetOnApp:app];
    XCUIElement *createPrivateCell = app.buttons[@"Create Private Cell"];
    XCTAssertTrue(createPrivateCell.exists, @"The create-cells action sheet is missing its Create Private Cell action.");
    [createPrivateCell tap];
    XCTAssertTrue([app.staticTexts[@"Create new Private Cell"] waitForExistenceWithTimeout:5], @"The create-private-cell popup did not open.");
    XCUIElement *nameField = [self alertFieldWithPlaceholder:@"Cell name" onApp:app];
    XCTAssertTrue([nameField waitForExistenceWithTimeout:5]);
    [nameField tap];
    [nameField typeText:cellName];
    XCUIElement *ok = app.buttons[@"OK"];
    XCTAssertTrue([ok waitForExistenceWithTimeout:5]);
    [ok tap];

    XCUIElement *privateCellsTab = app.staticTexts[@"MY PRIVATE CELLS"];
    XCTAssertTrue([privateCellsTab waitForExistenceWithTimeout:10]);
    [privateCellsTab tap];
    XCUIElement *createdCell = app.tables.staticTexts[cellName];
    XCTAssertTrue([createdCell waitForExistenceWithTimeout:30], @"The new private cell is not listed in My Private Cells.");

    [app terminate];
    [app launch];
    XCTAssertTrue([cellsTab waitForExistenceWithTimeout:20], @"The main tabs did not return after relaunch.");
    [cellsTab tap];
    XCTAssertTrue([privateCellsTab waitForExistenceWithTimeout:10]);
    [privateCellsTab tap];
    XCTAssertTrue([createdCell waitForExistenceWithTimeout:30], @"The private cell did not survive relaunch.");

    [self deletePrivateCellNamed:cellName onApp:app];
}

@end
