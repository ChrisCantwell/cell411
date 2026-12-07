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

#pragma mark - Public Cell jurisdiction lifecycle

/// Taps the save bar button, falling back to probing titled nav items when the
/// action-tagged identifier is unavailable.
- (void)tapSaveCellOnApp:(XCUIApplication *)app {
    XCUIElement *saveButton = app.buttons[@"cells.saveCell"].firstMatch;
    if (saveButton.exists) {
        [saveButton tap];
        return;
    }
    XCUIElementQuery *navButtons = app.navigationBars.firstMatch.buttons;
    for (NSUInteger index = 0; index < navButtons.count; index++) {
        XCUIElement *button = [navButtons elementBoundByIndex:index];
        if ([button.label isEqualToString:@"Create"] || [button.label isEqualToString:@"Save"]
            || [button.label isEqualToString:@"Done"]) {
            [button tap];
            return;
        }
    }
    XCTFail(@"The save bar button was not found on the create screen.");
}

- (void)navigateBackToCellsOnApp:(XCUIApplication *)app {
    for (int attempt = 0; attempt < 4 && ![app.navigationBars[@"Cells"] isHittable]; attempt++) {
        [self undoUnexpectedPushOnApp:app];
    }
    XCTAssertTrue([app.navigationBars[@"Cells"] isHittable], @"Could not navigate back to the Cells screen.");
}

/// End-to-end jurisdictional boundary lifecycle: create a public cell whose
/// coverage is an OSM jurisdiction boundary, see the boundary name on the
/// detail screen, and verify both survive a relaunch. Regression for the
/// coverage contract (coverage/radiusMeters/areaName/bounds).
- (void)testPublicCellJurisdictionLifecycle {
    NSDictionary *env = NSProcessInfo.processInfo.environment;
    NSString *email = env[@"CELL411_UI_TEST_EMAIL"] ?: env[@"TEST_RUNNER_CELL411_UI_TEST_EMAIL"];
    NSString *password = env[@"CELL411_UI_TEST_PASSWORD"] ?: env[@"TEST_RUNNER_CELL411_UI_TEST_PASSWORD"];
    XCTAssertTrue(email.length > 0 && password.length > 0, @"Configure a dedicated test account.");
    NSString *cellName = [NSString stringWithFormat:@"UITest Area %@", [[NSUUID UUID].UUIDString substringToIndex:8]];

    XCUIApplication *app = [[XCUIApplication alloc] init];
    [app launch];
    [self signInOnApp:app email:email password:password];

    XCUIElement *cellsTab = app.tabBars.buttons[@"Cells"];
    XCTAssertTrue([cellsTab waitForExistenceWithTimeout:30], @"Normal sign-in did not reach the main tabs.");
    [cellsTab tap];
    [self openCreateCellsSheetOnApp:app];
    XCUIElement *createPublicCell = app.buttons[@"Create Public Cell"];
    XCTAssertTrue([createPublicCell waitForExistenceWithTimeout:5], @"The create-cells action sheet is missing its Create Public Cell action.");
    [createPublicCell tap];

    ///Fill the form
    XCUIElement *nameField = app.textFields[@"cells.nameField"];
    XCTAssertTrue([nameField waitForExistenceWithTimeout:10], @"The create-public-cell screen did not open.");
    [nameField tap];
    [nameField typeText:cellName];
    XCUIElement *categoryField = app.textFields[@"cells.categoryField"];
    [categoryField tap];
    XCUIElement *categoryDone = app.buttons[@"cells.categoryDone"].firstMatch;
    if (!categoryDone.exists) {
        categoryDone = app.buttons[@"Done"].firstMatch;
    }
    XCTAssertTrue([categoryDone waitForExistenceWithTimeout:5], @"The category picker's Done item was not found.");
    [categoryDone tap];
    XCUIElement *descField = app.textViews[@"cells.descField"];
    [descField tap];
    [descField typeText:@"UI test jurisdiction cell"];

    ///Pick a jurisdictional boundary
    XCUIElement *jurisdictionMode = app.segmentedControls.buttons[@"Jurisdiction"];
    XCTAssertTrue([jurisdictionMode waitForExistenceWithTimeout:5], @"The coverage mode control is missing.");
    [jurisdictionMode tap];
    XCUIElement *areaField = app.textFields[@"cells.jurisdictionField"];
    XCTAssertTrue([areaField waitForExistenceWithTimeout:5], @"The jurisdiction panel did not show.");
    [areaField tap];
    [areaField typeText:@"Arnold, MD"];
    [app.buttons[@"cells.jurisdictionSearch"] tap];
    XCUIElement *choiceSheet = app.sheets.firstMatch;
    XCTAssertTrue([choiceSheet waitForExistenceWithTimeout:25], @"No area choices appeared (Nominatim reachable?).");
    NSPredicate *notCancel = [NSPredicate predicateWithFormat:@"label != %@", @"Cancel"];
    XCUIElement *firstChoice = [[choiceSheet.buttons elementMatchingPredicate:notCancel] elementBoundByIndex:0];
    XCTAssertTrue([firstChoice waitForExistenceWithTimeout:5]);
    [firstChoice tap];
    XCUIElement *areaStatus = app.staticTexts[@"cells.areaStatus"];
    XCTAssertTrue([areaStatus waitForExistenceWithTimeout:5]);
    NSPredicate *resolved = [NSPredicate predicateWithFormat:@"label CONTAINS %@ OR label CONTAINS %@", @"boundary", @"km"];
    XCTAssertTrue([resolved evaluateWithObject:areaStatus], @"The picked area did not resolve: %@", areaStatus.label);

    ///Save and verify the boundary name reaches the detail screen
    [self tapSaveCellOnApp:app];
    [NSThread sleepForTimeInterval:2.0];
    [self navigateBackToCellsOnApp:app];
    XCUIElement *publicCellsTab = app.staticTexts[@"MY PUBLIC CELLS"];
    XCTAssertTrue([publicCellsTab waitForExistenceWithTimeout:10]);
    [publicCellsTab tap];
    XCUIElement *createdCell = app.tables.staticTexts[cellName];
    XCTAssertTrue([createdCell waitForExistenceWithTimeout:30], @"The new public cell is not listed in My Public Cells.");
    [createdCell tap];
    ///The detail screen's coverage label carries the two-segment area name
    ///("Arnold, Anne Arundel County"), unlike the plain city "Arnold".
    NSPredicate *areaNameShown = [NSPredicate predicateWithFormat:@"label CONTAINS %@", @"Arnold, "];
    XCUIElement *coverageLabel = [app.staticTexts elementMatchingPredicate:areaNameShown].firstMatch;
    XCTAssertTrue([coverageLabel waitForExistenceWithTimeout:15], @"The detail screen does not show the jurisdiction area name.");

    ///Relaunch: the cell and its boundary must both survive
    [app terminate];
    [app launch];
    XCTAssertTrue([cellsTab waitForExistenceWithTimeout:20], @"The main tabs did not return after relaunch.");
    [cellsTab tap];
    XCTAssertTrue([publicCellsTab waitForExistenceWithTimeout:10]);
    [publicCellsTab tap];
    XCTAssertTrue([createdCell waitForExistenceWithTimeout:30], @"The public cell did not survive relaunch.");
    [createdCell tap];
    XCTAssertTrue([[app.staticTexts elementMatchingPredicate:areaNameShown].firstMatch waitForExistenceWithTimeout:15],
                  @"The jurisdiction boundary did not survive relaunch.");
}

@end
