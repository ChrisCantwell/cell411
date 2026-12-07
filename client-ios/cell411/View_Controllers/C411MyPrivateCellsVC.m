//
//  C411MyPrivateCellsVC.m
//  cell411
//
//  Created by Milan Agarwal on 29/04/16.
//  Copyright © 2016 Milan Agarwal. All rights reserved.
//

#import "C411MyPrivateCellsVC.h"
#import "AppDelegate.h"
#import "UITableView+RemoveTopPadding.h"
#import "C411MyPrivateCell.h"
#import "Constants.h"
#import "CellsDelegate.h"
#import "C411AppDefaults.h"
#import <Parse/Parse.h>
#import "C411StaticHelper.h"
#import "ConfigConstants.h"
#import "MAAlertPresenter.h"
#import "C411ColorHelper.h"

#import "C411PrivateCellMembersVC.h"
#import <Parse/Parse.h>




@interface C411MyPrivateCellsVC ()<UITableViewDataSource,UITableViewDelegate,UIGestureRecognizerDelegate>


@property (weak, nonatomic) IBOutlet UILabel *lblDescription;
@property (weak, nonatomic) IBOutlet UITableView *tblVuMyPrivateCells;

@property (nonatomic, copy) NSArray<PFObject *> *privateCells;

@property (nonatomic, copy) NSDictionary *snapshotObjects;
@property (nonatomic, copy) NSDictionary *snapshotRelations;
@end

@implementation C411MyPrivateCellsVC


//****************************************************
#pragma mark - Life Cycle Methods
//****************************************************

- (void)viewDidLoad {
    [super viewDidLoad];
    // Do any additional setup after loading the view.
    //[self.tblVuMyPrivateCells removeTopPadding];
    self.tblVuMyPrivateCells.allowsSelection = YES;
    [self registerForNotifications];
    [self applyColors];
}

- (void)viewWillAppear:(BOOL)animated {
    [super viewWillAppear:animated];
    [self loadPrivateCells];
}

- (void)loadPrivateCells {
    NSString *userID = [PFUser currentUser].objectId;
    if (!userID.length) return;
    NSString *key = [@"_User:ownerOf:PrivateCell:objectId:" stringByAppendingString:userID];
    self.lblDescription.text = NSLocalizedString(@"Loading private cells…", nil);
    __weak typeof(self) weakSelf = self;
    [PFCloud callFunctionInBackground:@"relations" withParameters:@{@"dates": @{}} block:^(id result, NSError *error) {
        if (![[PFUser currentUser].objectId isEqualToString:userID]) return;
        NSDictionary *snapshot = [result isKindOfClass:[NSDictionary class]] ? result : nil;
        NSDictionary *rels = [snapshot[@"rels"] isKindOfClass:[NSDictionary class]] ? snapshot[@"rels"] : nil;
        NSDictionary *objects = [snapshot[@"objs"] isKindOfClass:[NSDictionary class]] ? snapshot[@"objs"] : nil;
        NSArray *ids = [rels[key] isKindOfClass:[NSArray class]] ? rels[key] : nil;
        NSMutableArray<PFObject *> *cells = [NSMutableArray array];
        for (id identifier in ids) {
            id object = [identifier isKindOfClass:[NSString class]] ? objects[identifier] : nil;
            if (![object isKindOfClass:[PFObject class]] || ![[object parseClassName] isEqualToString:@"PrivateCell"]) break;
            id name = object[@"name"];
            if (![name isKindOfClass:[NSString class]]) break;
            [cells addObject:object];
        }
        if (error || !ids || cells.count != ids.count) {
            weakSelf.lblDescription.text = NSLocalizedString(@"Could not load private cells.", nil);
            NSLog(@"Cell411 Private Cells load failed: %@ (%ld)", error.domain ?: @"Invalid snapshot", (long)error.code);
            return;
        }
        weakSelf.privateCells = [cells sortedArrayUsingComparator:^NSComparisonResult(PFObject *a, PFObject *b) {
            return [a[@"name"] localizedCaseInsensitiveCompare:b[@"name"]];
        }];
        weakSelf.snapshotObjects = objects;
        weakSelf.snapshotRelations = rels;
        weakSelf.lblDescription.text = cells.count ? NSLocalizedString(@"Tap a private cell to manage members.", nil) : NSLocalizedString(@"No private cells yet.", nil);
        [weakSelf.tblVuMyPrivateCells reloadData];

    }];
}

- (void)didReceiveMemoryWarning {
    [super didReceiveMemoryWarning];
    // Dispose of any resources that can be recreated.
}

-(void)dealloc
{
    NSLog(@"%s",__PRETTY_FUNCTION__);
    
    [self unregisterFromNotifications];
}

/*
#pragma mark - Navigation

// In a storyboard-based application, you will often want to do a little preparation before navigation
- (void)prepareForSegue:(UIStoryboardSegue *)segue sender:(id)sender {
    // Get the new view controller using [segue destinationViewController].
    // Pass the selected object to the new view controller.
}
*/


//****************************************************
#pragma mark - Private Method
//****************************************************

-(void)applyColors
{
    ///Set background color
    self.view.backgroundColor = [C411ColorHelper sharedInstance].backgroundColor;
    ///Set secondary text color
    self.lblDescription.textColor = [C411ColorHelper sharedInstance].secondaryTextColor;
}

-(void)registerForNotifications
{
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(privateCellsChanged:) name:kCellsListUpdatedNotification object:nil];
    [[NSNotificationCenter defaultCenter]addObserver:self selector:@selector(darkModeValueDidChanged:) name:kDarkModeValueChangedNotification object:nil];
}

-(void)unregisterFromNotifications
{
    [[NSNotificationCenter defaultCenter]removeObserver:self];
}

- (void)darkModeValueDidChanged:(NSNotification *)notification {
    [self applyColors];
    [self.tblVuMyPrivateCells reloadData];
}

- (NSInteger)tableView:(UITableView *)tableView numberOfRowsInSection:(NSInteger)section {
    return self.privateCells.count;
}

- (UITableViewCell *)tableView:(UITableView *)tableView cellForRowAtIndexPath:(NSIndexPath *)indexPath {
    C411MyPrivateCell *cell = [tableView dequeueReusableCellWithIdentifier:@"C411MyPrivateCell" forIndexPath:indexPath];
    cell.lblCellName.text = self.privateCells[indexPath.row][@"name"];
    cell.accessoryType = UITableViewCellAccessoryDisclosureIndicator;
    return cell;
}

- (void)privateCellsChanged:(NSNotification *)note {
    if (self.isViewLoaded && self.view.window) [self loadPrivateCells];
}

- (void)tableView:(UITableView *)tableView didSelectRowAtIndexPath:(NSIndexPath *)indexPath {
    [tableView deselectRowAtIndexPath:indexPath animated:YES];
    if (indexPath.row >= self.privateCells.count) return;
    PFObject *cell = self.privateCells[indexPath.row];
    NSString *userID = [PFUser currentUser].objectId;
    NSString *memberKey = [@"PrivateCell:members:_User:objectId:" stringByAppendingString:cell.objectId];
    NSString *friendKey = [@"_User:friends:_User:objectId:" stringByAppendingString:userID ?: @""];
    NSArray *members = self.snapshotRelations[memberKey];
    NSArray *friends = self.snapshotRelations[friendKey];
    if (![members isKindOfClass:[NSArray class]] || ![friends isKindOfClass:[NSArray class]]) {
        [C411StaticHelper showAlertWithTitle:nil message:NSLocalizedString(@"Could not load cell membership.", nil) onViewController:self];
        return;
    }
    NSMutableOrderedSet *ids = [NSMutableOrderedSet orderedSetWithArray:members];
    [ids addObjectsFromArray:friends];
    UIAlertController *picker = [UIAlertController alertControllerWithTitle:cell[@"name"] message:NSLocalizedString(@"Choose a friend to add or a member to remove.", nil) preferredStyle:UIAlertControllerStyleAlert];
    for (NSString *identifier in ids) {
        PFUser *person = self.snapshotObjects[identifier];
        if (![person isKindOfClass:[PFUser class]] || [identifier isEqualToString:userID]) continue;
        BOOL remove = [members containsObject:identifier];
        NSString *name = [@[person[@"firstName"] ?: @"", person[@"lastName"] ?: @""] componentsJoinedByString:@" "];
        name = [name stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (!name.length) name = [person objectForKey:@"username"] ?: NSLocalizedString(@"Unnamed member", nil);
        NSString *title = [NSString stringWithFormat:remove ? NSLocalizedString(@"Remove %@", nil) : NSLocalizedString(@"Add %@", nil), name];
        [picker addAction:[UIAlertAction actionWithTitle:title style:remove ? UIAlertActionStyleDestructive : UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            if (![[PFUser currentUser].objectId isEqualToString:userID]) return;
            PFObject *update = [PFObject objectWithoutDataWithClassName:@"PrivateCell" objectId:cell.objectId];
            PFRelation *relation = [update relationForKey:@"members"];
            if (remove) [relation removeObject:person]; else [relation addObject:person];
            [update saveInBackgroundWithBlock:^(BOOL saved, NSError *error) {
                if (![[PFUser currentUser].objectId isEqualToString:userID]) return;
                if (saved) [self loadPrivateCells];
                else [C411StaticHelper showAlertWithTitle:nil message:NSLocalizedString(@"Could not update private-cell membership.", nil) onViewController:self];
            }];
        }]];
    }
    [picker addAction:[UIAlertAction actionWithTitle:NSLocalizedString(@"Cancel", nil) style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:picker animated:YES completion:nil];
}

@end
