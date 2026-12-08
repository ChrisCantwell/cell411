// Ride-hailing screens (W2), mirrored from Android
// client-android/cell411/src/main/java/cell411/ui/ride/*.java (the working
// spec) and iOS C411RequestRideVC / C411RideDetailVC / C411RideRequestsVC /
// C411ReceivedRideResponsesVC / C411RideSettingsVC / C411RideReviewsVC.
//
// All Parse traffic goes through web/cell411-client.mjs (the vetted wrapper
// layer) and all math/format through web/ride.mjs. This module only renders
// screens and binds events. Wire contract stays iOS-compatible:
//   RideRequest.status "Pending"|"Selected"|"Cancelled",
//   RideResponse.status "WAITING"|"CONFIRMED"|"REJECTED",
//   pickupLocation GeoPoint, dropLocation "lat,lng", TTL 30 min.
//
// Live refresh choice (docs/WEB-FEATURE-LIST.md §8): each ride screen
// refetches on panel entry plus a lightweight 15-second poll while a ride
// panel is visible. A LiveQuery subscription (classes RideRequest,
// RideResponse, AdditionalNote4Ride are registered server-side) is the
// alternative; the poll was chosen because one timer cannot drop events on
// socket flaps and mirrors Android's refetch-on-observer cadence.

import * as L from "./vendor/leaflet-1.9.4/leaflet.mjs";
import { searchAreas } from "./area-geocoder.mjs";
import {
  DEFAULT_PER_MILE_COST,
  DEFAULT_PER_MIN_COST,
  DEFAULT_PICKUP_COST,
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_TITLE_LENGTH,
  MIN_RATING,
  MAX_RATING,
  TTL_MS,
  averageRating,
  distanceMeters,
  estimateOffer,
  formatCost,
  formatLatLon,
  parseCost,
  parseDropLatLon,
  perKmToPerMile,
  perMileToPerKm,
  radiusMiles,
  radiusProgress,
  requestExpired,
  requestOpen,
  requestStatusText,
  responseOpen,
  responseStatusText,
  stars,
  validCurrency,
  validNote,
  validReviewComment,
  validReviewTitle,
} from "./ride.mjs?v=ride-20261208";
import {
  addRideNote,
  cancelRideRequest,
  declineRideRequest,
  getDriverProfile,
  listDriverRideRequests,
  listMyRideRequests,
  listMyRideResponses,
  listRideNotes,
  listRideResponses,
  listRideReviews,
  markRideResponseSeen,
  resolveRideResponse,
  saveDriverProfile,
  saveUser,
  sendRideRequest,
  sendRideResponse,
  submitReview,
  updateRideStatus,
} from "./cell411-client.mjs?v=ride-20261208";

/** Android ConfigDepot parity: the whole feature stays behind one flag. */
export const RIDE_HAILING_ENABLED = true;

const TTL_MIN = TTL_MS / 60000;
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const RIDE_PANELS = new Set([
  "ride-request", "my-rides", "ride-offers", "ride-detail",
  "ride-requests", "ride-request-detail", "ride-settings", "ride-reviews",
]);
const POLL_MS = 15000;

/** Never render "null null" (the Android bug): name, then username/email. */
export function displayName(user) {
  const parts = [user?.firstName, user?.lastName]
    .filter((part) => typeof part === "string" && part.trim() && part.trim().toLowerCase() !== "null");
  const name = parts.join(" ").trim();
  return name || (typeof user?.username === "string" && user.username.trim())
    || (typeof user?.email === "string" && user.email.trim())
    || "Someone";
}

/** "Expires in N min" like Android RideRequestsFragment; "Expired" past TTL. */
export function expiresText(createdAt, nowMs = Date.now()) {
  const createdMs = Date.parse(createdAt || "");
  if (!Number.isFinite(createdMs)) return "Expired";
  const ageMin = Math.floor((nowMs - createdMs) / 60000);
  if (ageMin >= TTL_MIN) return "Expired";
  return `Expires in ${TTL_MIN - ageMin} min`;
}

/** UUID v4 ids for rideRequestId/rideResponseId (server's deterministic-id
 *  retry contract). crypto.randomUUID needs a secure context; plain http
 *  (local serving, tests) falls back to the same v4 shape. */
export function newUuid() {
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function plain(error) {
  const message = String(error?.message || "");
  if (!message || message.includes("{") || message.includes("[")) return "That did not work. Please try again.";
  return message;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function emptyItem(text) {
  return el("li", "", text);
}

function actionButton(label, action, extraClass) {
  const button = el("button", extraClass || "", label);
  button.type = "button";
  button.dataset.rideAction = action;
  return button;
}

/** Status line writes never throw; errors surface as text (RideCloud parity). */
function setStatus(node, text, isError) {
  if (!node) return;
  node.className = isError ? "error" : "muted";
  node.textContent = text;
}

export function initRideUi({ config, getSession, getProfile, getLocation, getUnits, showPanel }) {
  const $ = (selector) => document.querySelector(selector);

  // ---- shared state --------------------------------------------------------
  let myRequests = [];
  let driverRequests = [];
  let myResponses = [];
  const rowCache = new Map(); // rideRequestId -> RideRequest row
  const reviewCache = new Map(); // userObjectId -> { average, count, reviews }
  const currencyCache = new Map(); // userObjectId -> currency symbol
  const seenSent = new Set(); // markRideResponseSeen dedupe (either role)
  let currentPanel = null;
  let offersRequestId = null;
  let trip = null; // { requestId, responseId, mode }
  let requestDetailId = null;
  let reviewsUserId = null;
  let reviewsRideId = null;
  let pendingRequestId = null; // reused across retries of ONE send (Android)
  let notice = null; // { panel, text } status shown once after navigation
  let pollTimer = 0;

  function setNotice(panel, text) {
    notice = { panel, text };
  }
  function flushNotice(panel) {
    if (!notice || notice.panel !== panel) return "";
    const text = notice.text;
    notice = null;
    return text;
  }

  const units = () => {
    try { return getUnits ? getUnits() : "kms"; } catch (_) { return "kms"; }
  };
  const metric = () => units() === "kms";

  // ---- maps (Leaflet; Android RideMapHelper parity) ------------------------
  const maps = {}; // container id -> { map, layers }
  function ensureMap(containerId, { interactive = false } = {}) {
    if (maps[containerId]) return maps[containerId];
    const container = document.getElementById(containerId);
    const map = L.map(container, {
      zoomControl: true,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });
    L.tileLayer(TILE_URL, { maxZoom: 19, referrerPolicy: "origin", attribution: TILE_ATTR }).addTo(map);
    const entry = { map, layers: [], interactive };
    maps[containerId] = entry;
    return entry;
  }
  function clearRoute(entry) {
    for (const layer of entry.layers) entry.map.removeLayer(layer);
    entry.layers.length = 0;
  }
  function zoomToPair(entry, first, second) {
    entry.map.fitBounds([[first.latitude, first.longitude], [second.latitude, second.longitude]], { padding: [30, 30] });
  }
  /** Read-only pickup/drop preview (RideMapHelper.showRoute). */
  function showRoute(containerId, pickup, drop) {
    const entry = ensureMap(containerId);
    clearRoute(entry);
    let count = 0;
    if (pickup) {
      const marker = L.marker([pickup.latitude, pickup.longitude], { title: "Pickup" }).addTo(entry.map);
      marker.bindTooltip("Pickup");
      entry.layers.push(marker);
      count++;
    }
    if (drop) {
      const marker = L.marker([drop.latitude, drop.longitude], { title: "Drop" }).addTo(entry.map);
      marker.bindTooltip("Drop");
      entry.layers.push(marker);
      count++;
    }
    if (pickup && drop) zoomToPair(entry, pickup, drop);
    else if (pickup) entry.map.setView([pickup.latitude, pickup.longitude], 15);
    else if (drop) entry.map.setView([drop.latitude, drop.longitude], 15);
    requestAnimationFrame(() => entry.map.invalidateSize());
    return count;
  }

  // ---- request form (RideRequestFragment / C411RequestRideVC) -------------
  const pinLabels = $("#ride-pin-labels");
  const pickupLabel = pinLabels?.querySelector('[data-ride-role="pickup-label"]');
  const dropLabel = pinLabels?.querySelector('[data-ride-role="drop-label"]');
  const radiusInput = $("#ride-radius");
  const radiusLabel = $("#ride-radius-label");
  const noteInput = $("#ride-note");
  const requestStatus = $("#ride-request-status");
  const searchStatus = $("#ride-search-status");
  let requestPins = null;

  function fallbackPoint() {
    const point = getLocation ? getLocation() : null;
    return point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
      ? { latitude: point.latitude, longitude: point.longitude }
      : { latitude: 42.3314, longitude: -83.0458 };
  }

  function ensureRequestPins() {
    if (requestPins) return requestPins;
    const entry = ensureMap("ride-request-map", { interactive: true });
    const point = fallbackPoint();
    const draggable = (title) => {
      const marker = L.marker([point.latitude, point.longitude], { title, draggable: true }).addTo(entry.map);
      marker.bindTooltip(title);
      marker.on("dragend", updatePinLabels);
      entry.layers.push(marker);
      return marker;
    };
    entry.map.setView([point.latitude, point.longitude], 15);
    requestPins = { pickup: draggable("Pickup"), drop: draggable("Drop") };
    return requestPins;
  }

  function updatePinLabels() {
    if (!requestPins || !pickupLabel || !dropLabel) return;
    const pickup = requestPins.pickup.getLatLng();
    const drop = requestPins.drop.getLatLng();
    pickupLabel.textContent = `Pickup: ${formatLatLon(pickup.lat, pickup.lng)}`;
    dropLabel.textContent = `Drop: ${formatLatLon(drop.lat, drop.lng)}`;
  }

  function updateRadiusLabel() {
    if (!radiusInput || !radiusLabel) return;
    radiusLabel.textContent = `Driver search radius: ${radiusMiles(Number(radiusInput.value))} mi`;
  }

  function resetRequestForm() {
    if (!$("#panel-ride-request")) return;
    ensureRequestPins();
    updatePinLabels();
    if (radiusInput.value === "") radiusInput.value = String(radiusProgress(30));
    updateRadiusLabel();
    requestAnimationFrame(() => maps["ride-request-map"]?.map.invalidateSize());
  }

  radiusInput?.addEventListener("input", updateRadiusLabel);

  $("#ride-address-search")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const query = String(new FormData(form).get("query") || "").trim();
    if (!query) {
      setStatus(searchStatus, "Search an address", true);
      return;
    }
    const pins = ensureRequestPins();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(searchStatus, "Looking up…", false);
    try {
      const results = await searchAreas(query);
      button.disabled = false;
      if (!results.length) {
        setStatus(searchStatus, "No match at OpenStreetMap.", true);
        return;
      }
      const target = form.querySelector('input[name="ride-target"]:checked')?.value === "drop"
        ? pins.drop : pins.pickup;
      const apply = (result) => {
        if (!result?.center) return;
        target.setLatLng([result.center.latitude, result.center.longitude]);
        maps["ride-request-map"]?.map.panTo([result.center.latitude, result.center.longitude]);
        updatePinLabels();
        setStatus(searchStatus, result.summary(), false);
      };
      const select = $("#ride-address-results");
      if (select) {
        select.replaceChildren();
        for (const [index, result] of results.entries()) select.append(new Option(result.summary(), String(index)));
        select.hidden = results.length < 2;
        select.onchange = () => apply(results[Number(select.value)] || results[0]);
      }
      apply(results[0]);
    } catch (error) {
      button.disabled = false;
      setStatus(searchStatus, plain(error), true);
    }
  });

  $("#ride-request-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const session = getSession();
    if (!session) return;
    const note = String(noteInput.value || "").trim();
    if (!validNote(note)) {
      setStatus(requestStatus, "Note not sent", true);
      return;
    }
    const pins = ensureRequestPins();
    const pickup = pins.pickup.getLatLng();
    const drop = pins.drop.getLatLng();
    // One id per action: reused on retry of THIS send, regenerated after a
    // confirmed send (Android RideRequestFragment.nextRideRequestId).
    if (!pendingRequestId) pendingRequestId = newUuid();
    const params = {
      rideRequestId: pendingRequestId,
      pickupLocation: { latitude: pickup.lat, longitude: pickup.lng },
      dropLocation: formatLatLon(drop.lat, drop.lng),
      radiusMiles: radiusMiles(Number(radiusInput.value)),
    };
    if (note) params.additionalNote = note;
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(requestStatus, "Sending…", false);
    try {
      const result = await sendRideRequest(config, session, params);
      button.disabled = false;
      if (result?.success === false) {
        // Soft-fail (e.g. "no driver available in range"): keep every field.
        setStatus(requestStatus, result.message || "Ride request not sent", true);
        return;
      }
      pendingRequestId = null;
      noteInput.value = "";
      const count = Number(result?.count) || 0;
      setNotice("my-rides", `Request sent to ${count} drivers.`);
      showPanel("my-rides");
    } catch (error) {
      button.disabled = false;
      setStatus(requestStatus, plain(error), true);
    }
  });

  // ---- data loading --------------------------------------------------------
  function rememberRows(rows) {
    for (const row of rows || []) if (row?.objectId) rowCache.set(row.objectId, row);
  }

  async function loadRequestRow(requestId) {
    const session = getSession();
    // Always refetch both sides (selection/flags change server-side); the
    // cache only covers rows a list cannot return.
    try {
      const [mine, targeted] = await Promise.all([
        listMyRideRequests(config, session),
        listDriverRideRequests(config, session),
      ]);
      rememberRows(mine);
      rememberRows(targeted);
    } catch (_) { /* stale cache beats a blank screen */ }
    return rowCache.get(requestId) || null;
  }

  async function reviewSummary(userId) {
    if (!userId) return { average: 0, count: 0, reviews: [] };
    if (reviewCache.has(userId)) return reviewCache.get(userId);
    const session = getSession();
    let reviews = [];
    try {
      reviews = await listRideReviews(config, session, userId);
    } catch (_) { /* an unreadable list still renders "No reviews yet" */ }
    const ratings = reviews.map((review) => review.rating).filter((rating) => rating != null);
    const summary = { average: averageRating(ratings), count: ratings.length, reviews };
    reviewCache.set(userId, summary);
    return summary;
  }

  function invalidateReviews(userId) {
    if (userId) reviewCache.delete(userId);
  }

  async function currencyFor(userId) {
    if (!userId) return null;
    if (currencyCache.has(userId)) return currencyCache.get(userId);
    const session = getSession();
    let symbol = null;
    try {
      const profile = await getDriverProfile(config, session, userId);
      symbol = typeof profile?.currency === "string" && profile.currency ? profile.currency : null;
    } catch (_) { /* fall back to the default symbol */ }
    currencyCache.set(userId, symbol);
    return symbol;
  }

  function ratingText(summary) {
    return summary.count === 0
      ? "No reviews yet"
      : `${stars(Math.round(summary.average))} (${summary.count} reviews)`;
  }

  async function refreshMyRides(quiet = false) {
    if (!getSession()) return;
    await renderMyRides(quiet);
  }

  async function loadMyRidesData() {
    const session = getSession();
    myRequests = await listMyRideRequests(config, session);
    rememberRows(myRequests);
    const responses = await listRideResponses(config, session, myRequests.map((row) => row.objectId));
    return { responses };
  }

  async function loadDriverData() {
    const session = getSession();
    const [targeted, mine] = await Promise.all([
      listDriverRideRequests(config, session),
      listMyRideResponses(config, session),
    ]);
    driverRequests = targeted;
    myResponses = mine;
    rememberRows(targeted);
  }

  // ---- My Rides (RideStatusFragment / C411RideStatusOverlay) ---------------
  const myRidesList = $("#my-rides-list");
  const myRidesStatus = $("#my-rides-status");

  async function hasReviewed(themId, rideId) {
    const session = getSession();
    if (!themId || !rideId) return false;
    const { reviews } = await reviewSummary(themId);
    return reviews.some((review) => review.ratedBy?.objectId === session.objectId && review.rideRequestId === rideId);
  }

  async function renderMyRides(quiet = false) {
    if (!myRidesList) return;
    const session = getSession();
    const { responses } = await loadMyRidesData().catch(() => ({ responses: [] }));
    const offersByRequest = new Map();
    for (const response of responses) {
      const id = response.rideRequestId;
      offersByRequest.set(id, (offersByRequest.get(id) || 0) + 1);
    }
    myRidesList.replaceChildren();
    const rows = myRequests.filter((row) => {
      if (row.overlayDismissed === true) return false; // dismissed overlays stay dismissed
      if (requestOpen(row.status) && requestExpired(Date.parse(row.createdAt))) return false; // TTL rule
      return true;
    });
    const built = document.createDocumentFragment();
    for (const row of rows) {
      const card = el("article", "sheet ride-request-card");
      card.dataset.rideRequestId = row.objectId;
      const status = el("p", "", requestStatusText(row.status));
      status.dataset.rideRole = "status";
      const offers = el("p", "muted", `${offersByRequest.get(row.objectId) || 0} offers`);
      offers.dataset.rideRole = "offers";
      card.append(status, offers);
      const selected = row.selectedUser || null;
      const completed = row.rideCompleted === true;
      if (row.status === "Selected" && selected) {
        const summary = await reviewSummary(selected.objectId);
        const driver = el("p", "", `Driver: ${displayName(selected)} · ${ratingText(summary)}`);
        driver.dataset.rideRole = "driver";
        card.append(driver);
        const confirmed = responses.find((response) => response.rideRequestId === row.objectId && response.status === "CONFIRMED");
        if (confirmed) {
          const symbol = await currencyFor(selected.objectId);
          const offer = el("p", "muted", `Offer: ${formatCost(symbol, confirmed.cost)}`);
          offer.dataset.rideRole = "offer";
          card.append(offer);
        }
        if (row.pickupReached === true) card.append(el("p", "muted", "Driver arrived"));
        if (completed) card.append(el("p", "muted", "Ride completed"));
        const reviewed = await hasReviewed(selected.objectId, row.objectId);
        if (completed && !reviewed) {
          const prompt = el("p", "", `How was your ride with ${displayName(selected)}?`);
          prompt.dataset.rideRole = "review-prompt";
          card.append(prompt);
        }
        const actions = el("div", "actions");
        actions.append(actionButton("View trip", "view-trip"));
        if (completed && !reviewed) actions.append(actionButton("Submit review", "submit-review"));
        actions.append(actionButton("Dismiss", "dismiss", "secondary"));
        card.append(actions);
      } else if (requestOpen(row.status)) {
        const prompt = el("p", "muted", "Waiting for offers");
        prompt.dataset.rideRole = "prompt";
        card.append(prompt);
        const actions = el("div", "actions");
        actions.append(actionButton("View offers", "view-offers"));
        actions.append(actionButton("Cancel Request", "cancel-request", "secondary"));
        actions.append(actionButton("Dismiss", "dismiss", "secondary"));
        card.append(actions);
      } else {
        const actions = el("div", "actions");
        actions.append(actionButton("Dismiss", "dismiss", "secondary"));
        card.append(actions);
      }
      built.append(card);
    }
    const empty = rows.length === 0;
    let requestAgain = $("#my-rides-request");
    if (empty) {
      built.append(el("p", "muted", "No active ride request"));
      if (!requestAgain) {
        requestAgain = actionButton("Request a ride", "request-ride", "secondary");
        requestAgain.id = "my-rides-request";
      }
      requestAgain.hidden = false;
      built.append(requestAgain);
    } else if (requestAgain) {
      requestAgain.hidden = true;
      built.append(requestAgain);
    }
    // Atomic swap: concurrent renders can interleave across awaits and must
    // never duplicate rows.
    myRidesList.replaceChildren(built);
    if (!quiet) setStatus(myRidesStatus, flushNotice("my-rides"), false);
  }

  myRidesList?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-ride-action]");
    if (!button) return;
    const card = button.closest("[data-ride-request-id]");
    const requestId = card?.dataset.rideRequestId;
    const session = getSession();
    const action = button.dataset.rideAction;
    if (action === "request-ride") return showPanel("ride-request");
    if (!requestId) return;
    if (action === "view-offers") return openOffers(requestId);
    if (action === "view-trip") {
      const confirmed = (await listRideResponses(config, session, [requestId]))
        .find((response) => response.status === "CONFIRMED");
      return openTrip(requestId, confirmed?.objectId || null, "rider");
    }
    if (action === "submit-review") {
      const row = rowCache.get(requestId);
      return openReviews(row?.selectedUser?.objectId, requestId);
    }
    button.disabled = true;
    setStatus(myRidesStatus, "Saving…", false);
    try {
      if (action === "cancel-request") {
        const result = await cancelRideRequest(config, session, requestId);
        if (result?.success === false) {
          button.disabled = false;
          setStatus(myRidesStatus, result.message || "Ride action failed", true);
          return;
        }
        setStatus(myRidesStatus, "Request cancelled.", false);
      } else if (action === "dismiss") {
        const result = await updateRideStatus(config, session, requestId, "overlayDismissed");
        if (result?.success === false) {
          button.disabled = false;
          setStatus(myRidesStatus, result.message || "Ride action failed", true);
          return;
        }
        setStatus(myRidesStatus, "Dismissed.", false);
      }
      await renderMyRides(true);
    } catch (error) {
      button.disabled = false;
      setStatus(myRidesStatus, plain(error), true);
    }
  });

  // ---- Offers (RideOffersFragment / C411ReceivedRideResponsesVC) -----------
  const offersList = $("#ride-offers-list");
  const offersRequestStatus = $("#ride-offers-request-status");
  const offersStatus = $("#ride-offers-status");

  async function openOffers(requestId) {
    offersRequestId = requestId;
    showPanel("ride-offers");
    await renderOffers();
  }

  async function markSeenOnce(response, by) {
    const id = response?.objectId;
    const already = by === "rider" ? response.seen === true : response.seenByDriver === true;
    if (!id || already || seenSent.has(`${by}:${id}`)) return;
    seenSent.add(`${by}:${id}`);
    try {
      await markRideResponseSeen(config, getSession(), id, by);
    } catch (_) { /* a lost mark is retried on the next view */ }
  }

  async function renderOffers() {
    if (!offersList) return;
    const session = getSession();
    const requestId = offersRequestId;
    const [row, responses] = await Promise.all([
      loadRequestRow(requestId),
      listRideResponses(config, session, [requestId]),
    ]);
    if (requestId !== offersRequestId) return; // navigated away mid-flight
    if (offersRequestStatus) {
      offersRequestStatus.textContent = row
        ? `Your request: ${requestStatusText(row.status)}`
        : "No active ride request";
    }
    offersList.replaceChildren();
    const built = document.createDocumentFragment();
    for (const response of responses) {
      const driver = response.respondedBy || null;
      const item = el("li", "ride-offer-card");
      item.dataset.rideResponseId = response.objectId;
      const summary = await reviewSummary(driver?.objectId);
      const name = el("strong", "", `Driver: ${displayName(driver)}`);
      name.dataset.rideRole = "driver";
      const rating = el("p", "muted", ratingText(summary));
      rating.dataset.rideRole = "rating";
      const symbol = await currencyFor(driver?.objectId);
      const cost = el("p", "", `Offer: ${formatCost(symbol, response.cost)}`);
      cost.dataset.rideRole = "cost";
      const note = response.additionalNote;
      const noteLine = el("p", "muted", note == null ? "" : note);
      noteLine.dataset.rideRole = "note";
      noteLine.hidden = !(note && String(note).length);
      const status = el("p", "", responseStatusText(response.status));
      status.dataset.rideRole = "status";
      item.append(name, rating, cost, noteLine, status);
      const pendingRequest = row ? requestOpen(row.status) : true;
      if (responseOpen(response.status) && pendingRequest) {
        const actions = el("div", "actions");
        actions.append(actionButton("Accept", "accept"), actionButton("Reject", "reject", "secondary"));
        item.append(actions);
      }
      built.append(item);
      void markSeenOnce(response, "rider"); // once per offer, never re-sent
    }
    if (!responses.length) built.append(emptyItem("No offers yet"));
    offersList.replaceChildren(built); // atomic swap against interleaved renders
  }

  offersList?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-ride-action]");
    if (!button) return;
    const item = button.closest("[data-ride-response-id]");
    const responseId = item?.dataset.rideResponseId;
    if (!responseId) return;
    const session = getSession();
    const action = button.dataset.rideAction === "accept" ? "accept" : "reject";
    button.disabled = true;
    setStatus(offersStatus, "Saving…", false);
    try {
      const result = await resolveRideResponse(config, session, responseId, action);
      if (result?.success === false) {
        button.disabled = false;
        setStatus(offersStatus, result.message || "Ride action failed", true);
        return;
      }
      setStatus(offersStatus, action === "accept" ? "Offer accepted." : "Offer rejected.", false);
      if (action === "accept") {
        await openTrip(offersRequestId, responseId, "rider");
        return;
      }
      await renderOffers();
    } catch (error) {
      button.disabled = false;
      setStatus(offersStatus, plain(error), true);
    }
  });

  $("#ride-offers-cancel")?.addEventListener("click", async (event) => {
    const session = getSession();
    const button = event.currentTarget;
    button.disabled = true;
    setStatus(offersStatus, "Saving…", false);
    try {
      const result = await cancelRideRequest(config, session, offersRequestId);
      button.disabled = false;
      if (result?.success === false) {
        setStatus(offersStatus, result.message || "Ride action failed", true);
        return;
      }
      setStatus(offersStatus, "Request cancelled.", false);
      await renderMyRides(true);
      showPanel("my-rides");
    } catch (error) {
      button.disabled = false;
      setStatus(offersStatus, plain(error), true);
    }
  });

  $("#ride-offers-back")?.addEventListener("click", () => showPanel("my-rides"));

  // ---- Trip detail (RideDetailFragment / C411RideDetailVC) -----------------
  const detailStatus = $("#ride-detail-status");
  const counterpartyLine = $("#ride-detail-counterparty");
  const flagsLine = $("#ride-detail-flags");
  const notesList = $("#ride-detail-notes");
  const driverActions = $("#ride-detail-driver-actions");
  const reviewBlock = $("#ride-review-block");
  const reviewPrompt = $("#ride-review-prompt");

  async function openTrip(requestId, responseId, mode) {
    trip = { requestId, responseId, mode };
    showPanel("ride-detail");
    await renderTrip();
  }

  /** My offer as driver, the confirmed one as rider, else the passed id. */
  function resolveResponse(responses, responseId, mode, meId) {
    let fallback = null;
    for (const response of responses) {
      if (responseId && responseId === response.objectId) return response;
      if (mode === "driver" && response.respondedBy?.objectId === meId) return response;
      if (response.status === "CONFIRMED") fallback = response;
    }
    return fallback;
  }

  async function renderTrip() {
    if (!trip) return;
    const session = getSession();
    const { requestId, responseId, mode } = trip;
    const [row, responses] = await Promise.all([
      loadRequestRow(requestId),
      listRideResponses(config, session, [requestId]),
    ]);
    if (!trip || trip.requestId !== requestId) return;
    if (!row) {
      setStatus(detailStatus, "No response from server.", true);
      return;
    }
    const response = resolveResponse(responses, responseId, mode, session.objectId);
    trip.responseId = response?.objectId || responseId || null;
    const counter = mode === "driver" ? row.requestedBy : (row.selectedUser || null);
    const summary = await reviewSummary(counter?.objectId);
    counterpartyLine.textContent = `${mode === "driver" ? "Rider" : "Driver"}: ${displayName(counter)} · ${ratingText(summary)}`;
    const flags = [];
    if (row.pickupReached === true) flags.push("Pickup reached");
    if (row.rideCompleted === true) flags.push("Ride completed");
    flagsLine.textContent = flags.join(" · ");
    flagsLine.hidden = flags.length === 0;
    const number = typeof counter?.mobileNumber === "string" ? counter.mobileNumber.trim() : "";
    const call = $("#ride-detail-call");
    if (call) {
      call.href = number ? `tel:${number}` : "#";
      call.dataset.hasPhone = number ? "true" : "false";
    }
    const pickup = row.pickUpLocation && Number.isFinite(row.pickUpLocation.latitude)
      ? { latitude: row.pickUpLocation.latitude, longitude: row.pickUpLocation.longitude } : null;
    const drop = parseDropLatLon(row.dropLocation);
    const navPickup = $("#ride-detail-nav-pickup");
    const navDrop = $("#ride-detail-nav-drop");
    const mapsLink = (point) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${point.latitude},${point.longitude}`)}`;
    if (navPickup) {
      navPickup.href = pickup ? mapsLink(pickup) : "#";
      navPickup.target = "_blank";
      navPickup.rel = "noopener noreferrer";
    }
    if (navDrop) {
      navDrop.href = drop ? mapsLink(drop) : "#";
      navDrop.target = "_blank";
      navDrop.rel = "noopener noreferrer";
    }
    showRoute("ride-detail-map", pickup, drop);
    const notesBuilt = document.createDocumentFragment();
    if (response?.objectId) {
      let notes = [];
      try {
        notes = await listRideNotes(config, session, response.objectId);
      } catch (_) { /* the thread may not be readable yet */ }
      for (const note of notes) {
        const item = el("li", "ride-note-card");
        const writer = el("strong", "", note.writerName || "Someone");
        writer.dataset.rideRole = "writer";
        const text = el("p", "", note.note || "");
        text.dataset.rideRole = "note";
        item.append(writer, text);
        notesBuilt.append(item);
      }
    }
    if (!notesBuilt.childNodes.length) notesBuilt.append(emptyItem("No notes yet"));
    notesList.replaceChildren(notesBuilt); // atomic swap against interleaved renders
    const driverActive = mode === "driver" && row.status === "Selected" && row.rideCompleted !== true;
    driverActions.hidden = !driverActive;
    const completed = row.rideCompleted === true;
    let reviewed = false;
    if (completed && counter?.objectId) reviewed = await hasReviewed(counter.objectId, requestId);
    const showReview = completed && counter?.objectId && !reviewed;
    reviewBlock.hidden = !showReview;
    if (showReview) {
      reviewPrompt.textContent = `How was your ride with ${displayName(counter)}?`;
      mountReviewForm(reviewBlock, counter, requestId, () => renderTrip());
    }
    // The driver marks the rider's decision seen exactly once.
    if (mode === "driver" && response && response.status !== "WAITING") {
      void markSeenOnce(response, "driver");
    }
  }

  $("#ride-note-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const session = getSession();
    const form = event.currentTarget;
    const note = String(new FormData(form).get("note") || "").trim();
    if (!note || !validNote(note)) {
      setStatus(detailStatus, "Note not sent", true);
      return;
    }
    const responseId = trip?.responseId;
    if (!responseId) {
      setStatus(detailStatus, "Note not sent", true);
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(detailStatus, "Sending…", false);
    try {
      const result = await addRideNote(config, session, responseId, note);
      button.disabled = false;
      if (result?.success === false) {
        setStatus(detailStatus, result.message || "Note not sent", true);
        return;
      }
      form.reset();
      setStatus(detailStatus, "", false);
      await renderTrip();
    } catch (error) {
      button.disabled = false;
      setStatus(detailStatus, plain(error), true);
    }
  });

  async function sendFlag(flag) {
    const session = getSession();
    if (!trip?.requestId) return;
    setStatus(detailStatus, "Saving…", false);
    try {
      const result = await updateRideStatus(config, session, trip.requestId, flag);
      if (result?.success === false) {
        // Soft-fail (e.g. "this ride is not active"): surfaced, never dropped.
        setStatus(detailStatus, result.message || "Ride action failed", true);
        return;
      }
      setStatus(detailStatus, flag === "pickupReached" ? "Pickup reached." : "Ride completed.", false);
      await renderTrip();
    } catch (error) {
      // Guard violations throw (e.g. "only the selected driver may update
      // ride progress"): surface the message, never crash.
      setStatus(detailStatus, plain(error), true);
    }
  }

  $("#ride-ive-arrived")?.addEventListener("click", () => sendFlag("pickupReached"));
  $("#ride-ride-completed")?.addEventListener("click", () => sendFlag("rideCompleted"));

  $("#ride-detail-call")?.addEventListener("click", (event) => {
    if (event.currentTarget.dataset.hasPhone === "true") return;
    event.preventDefault();
    setStatus(detailStatus, "No phone number on file", true);
  });

  $("#ride-detail-back")?.addEventListener("click", () => {
    showPanel(trip?.mode === "driver" ? "ride-requests" : "my-rides");
  });

  // ---- shared review form (RideReviewsFragment submit) ---------------------
  function mountReviewForm(container, target, rideRequestId, onSubmitted) {
    let form = container.querySelector("form.ride-review-form");
    if (!form) {
      form = document.createElement("form");
      form.className = "ride-review-form";
      const ratingLabel = el("label", "", "Rating ");
      const rating = document.createElement("select");
      rating.name = "rating";
      for (let value = MIN_RATING; value <= MAX_RATING; value++) {
        rating.append(new Option(stars(value), String(value)));
      }
      rating.value = "5";
      ratingLabel.append(rating);
      const titleLabel = el("label", "", "Title ");
      const title = document.createElement("input");
      title.name = "title";
      title.required = true;
      title.maxLength = MAX_REVIEW_TITLE_LENGTH;
      titleLabel.append(title);
      const commentLabel = el("label", "", "Comment (optional) ");
      const comment = document.createElement("textarea");
      comment.name = "comment";
      comment.rows = 2;
      comment.maxLength = MAX_REVIEW_COMMENT_LENGTH;
      commentLabel.append(comment);
      const submit = el("button", "", "Submit review");
      submit.type = "submit";
      const status = el("p", "muted", "");
      status.className = "muted";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      form.append(ratingLabel, titleLabel, commentLabel, submit, status);
      container.append(form);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const session = getSession();
        const data = new FormData(form);
        const ratingValue = Math.max(MIN_RATING, Math.min(MAX_RATING, Math.round(Number(data.get("rating")) || MIN_RATING)));
        const titleText = String(data.get("title") || "").trim();
        const commentText = String(data.get("comment") || "").trim();
        const statusNode = form.querySelector('[role="status"]');
        if (!validReviewTitle(titleText)) {
          setStatus(statusNode, "Enter a title (1–120 characters)", true);
          return;
        }
        if (!validReviewComment(commentText)) {
          setStatus(statusNode, "Comment must be at most 2000 characters", true);
          return;
        }
        const params = { ratedUserId: target.objectId, rating: ratingValue, title: titleText };
        if (commentText) params.comment = commentText;
        if (rideRequestId) params.rideRequestId = rideRequestId;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        setStatus(statusNode, "Saving…", false);
        try {
          const result = await submitReview(config, session, params);
          button.disabled = false;
          if (result?.success === false) {
            setStatus(statusNode, result.message || "Review not sent", true);
            return;
          }
          form.reset();
          rating.value = "5";
          invalidateReviews(target.objectId);
          setStatus(statusNode, "Review submitted", false);
          if (onSubmitted) await onSubmitted();
        } catch (error) {
          button.disabled = false;
          setStatus(statusNode, plain(error), true);
        }
      });
    }
    form.dataset.rideRequestId = rideRequestId || "";
    return form;
  }

  // ---- Ride Requests (RideRequestsFragment / C411RideRequestsVC) -----------
  const requestsList = $("#ride-requests-list");
  const requestsStatus = $("#ride-requests-status");
  const activeTripButton = $("#ride-active-trip");

  async function renderRequests(quiet = false) {
    if (!requestsList) return;
    const session = getSession();
    await loadDriverData();
    requestsList.replaceChildren();
    // Open + unexpired only (Android RideRequestsFragment); declined rows
    // (rejectedBy me) stay — iOS parity, iOS never filters rejectedBy.
    const rows = driverRequests.filter((row) => requestOpen(row.status) && !requestExpired(Date.parse(row.createdAt)));
    for (const row of rows) {
      const item = document.createElement("li");
      const button = el("button", "alert-open ride-request-row");
      button.type = "button";
      button.dataset.rideRequestId = row.objectId;
      const name = el("span", "", displayName(row.requestedBy));
      name.dataset.rideRole = "requester";
      const note = row.additionalNote;
      const noteLine = el("span", "muted", note == null ? "" : ` · ${note}`);
      noteLine.dataset.rideRole = "note";
      noteLine.hidden = !(note && String(note).length);
      const age = el("span", "muted", ` · ${expiresText(row.createdAt)}`);
      age.dataset.rideRole = "age";
      button.append(name, noteLine, age);
      item.append(button);
      requestsList.append(item);
    }
    if (!requestsList.children.length) requestsList.append(emptyItem("No ride requests right now"));
    const active = myResponses.find((response) => {
      if (response.status !== "CONFIRMED") return false;
      const row = rowCache.get(response.rideRequestId);
      return row && row.rideCompleted !== true;
    });
    activeTripButton.hidden = !active;
    activeTripButton.dataset.rideRequestId = active?.rideRequestId || "";
    activeTripButton.dataset.rideResponseId = active?.objectId || "";
    if (!quiet) setStatus(requestsStatus, flushNotice("ride-requests"), false);
  }

  requestsList?.addEventListener("click", (event) => {
    const row = event.target.closest("[data-ride-request-id]");
    if (!row) return;
    openRequestDetail(row.dataset.rideRequestId);
  });

  activeTripButton?.addEventListener("click", () => {
    const requestId = activeTripButton.dataset.rideRequestId;
    const responseId = activeTripButton.dataset.rideResponseId;
    if (requestId) openTrip(requestId, responseId || null, "driver");
  });

  // ---- Request detail (RideRequestDetailFragment / C411RequestRidePopup) ---
  const requestDetailStatus = $("#ride-request-detail-status");

  async function openRequestDetail(requestId) {
    requestDetailId = requestId;
    showPanel("ride-request-detail");
    await renderRequestDetail();
  }

  async function renderRequestDetail() {
    const requestId = requestDetailId;
    const row = await loadRequestRow(requestId);
    if (requestId !== requestDetailId || !row) {
      setStatus(requestDetailStatus, "No response from server.", true);
      return;
    }
    $("#ride-request-detail-requester").textContent = `Rider: ${displayName(row.requestedBy)}`;
    const note = row.additionalNote;
    const noteLine = $("#ride-request-detail-note");
    noteLine.textContent = note == null ? "" : note;
    noteLine.hidden = !(note && String(note).length);
    const created = row.createdAt ? new Date(row.createdAt).toLocaleString() : "";
    $("#ride-request-detail-age").textContent = [created ? `Requested ${created}` : "", expiresText(row.createdAt)]
      .filter(Boolean).join(" · ");
    const pickup = row.pickUpLocation && Number.isFinite(row.pickUpLocation.latitude)
      ? { latitude: row.pickUpLocation.latitude, longitude: row.pickUpLocation.longitude } : null;
    showRoute("ride-request-map-preview", pickup, parseDropLatLon(row.dropLocation));
  }

  $("#ride-request-detail-back")?.addEventListener("click", () => showPanel("ride-requests"));

  $("#ride-not-interested")?.addEventListener("click", async (event) => {
    const session = getSession();
    const button = event.currentTarget;
    button.disabled = true;
    setStatus(requestDetailStatus, "Saving…", false);
    try {
      const result = await declineRideRequest(config, session, requestDetailId);
      button.disabled = false;
      if (result?.success === false) {
        setStatus(requestDetailStatus, result.message || "Ride action failed", true);
        return;
      }
      setStatus(requestDetailStatus, "Declined.", false);
      showPanel("ride-requests");
    } catch (error) {
      button.disabled = false;
      setStatus(requestDetailStatus, plain(error), true);
    }
  });

  // Offer dialog: prefill estimateOffer from MY DriverProfile (iOS defaults
  // with no profile), always editable (iOS suggestion semantics).
  $("#ride-offer-ride")?.addEventListener("click", async () => {
    const session = getSession();
    const row = rowCache.get(requestDetailId);
    if (!row) return;
    const dialog = document.createElement("dialog");
    dialog.className = "ride-offer-dialog sheet";
    dialog.setAttribute("aria-label", "Offer a ride");
    dialog.append(el("h2", "", "Offer a ride"));
    const form = document.createElement("form");
    const costLabel = el("label", "", "Your cost ");
    const currency = el("span", "", "$");
    currency.id = "ride-offer-currency";
    const cost = document.createElement("input");
    cost.id = "ride-offer-cost";
    cost.name = "cost";
    cost.inputMode = "decimal";
    cost.required = true;
    costLabel.append(currency, " ", cost);
    const noteLabel = el("label", "", "Note for the rider (optional) ");
    const note = document.createElement("textarea");
    note.id = "ride-offer-note";
    note.name = "note";
    note.rows = 2;
    note.maxLength = 1000;
    noteLabel.append(note);
    const submit = el("button", "", "Offer ride");
    submit.type = "submit";
    submit.id = "ride-offer-submit";
    const cancel = el("button", "secondary", "Cancel");
    cancel.type = "button";
    cancel.id = "ride-offer-cancel";
    const status = el("p", "muted", "");
    status.id = "ride-offer-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.append(costLabel, noteLabel, submit, cancel, status);
    dialog.append(form);
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    setStatus(status, "Loading…", false);
    let pickUp = DEFAULT_PICKUP_COST;
    let perMin = DEFAULT_PER_MIN_COST;
    let perMile = DEFAULT_PER_MILE_COST;
    let symbol = "$";
    try {
      const profile = await getDriverProfile(config, session, session.objectId);
      if (profile) {
        pickUp = Number(profile.pickUpCost ?? pickUp);
        perMin = Number(profile.perMinuteCost ?? perMin);
        perMile = Number(profile.perMileCost ?? perMile);
        symbol = profile.currency || "$";
      }
    } catch (_) { /* no profile yet: the iOS defaults prefill the offer */ }
    const pickupPoint = row.pickUpLocation && Number.isFinite(row.pickUpLocation.latitude) ? row.pickUpLocation : null;
    const dropPoint = parseDropLatLon(row.dropLocation);
    const meters = pickupPoint && dropPoint
      ? distanceMeters(pickupPoint.latitude, pickupPoint.longitude, dropPoint.latitude, dropPoint.longitude)
      : 0;
    const estimate = estimateOffer(pickUp, perMin, perMile, meters);
    currency.textContent = symbol;
    cost.value = estimate.toFixed(2);
    cost.setSelectionRange(cost.value.length, cost.value.length);
    setStatus(status, "", false);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const parsed = parseCost(cost.value);
      if (parsed == null) {
        setStatus(status, "Enter a cost between 0 and 100000", true);
        return;
      }
      const noteText = String(note.value || "").trim();
      if (!validNote(noteText)) {
        setStatus(status, "Note not sent", true);
        return;
      }
      const params = {
        rideResponseId: newUuid(),
        rideRequestId: requestDetailId,
        cost: parsed,
      };
      if (noteText) params.additionalNote = noteText;
      submit.disabled = true;
      setStatus(status, "Sending…", false);
      try {
        const result = await sendRideResponse(config, session, params);
        if (result?.success === false) {
          submit.disabled = false;
          setStatus(status, result.message || "Offer not sent", true);
          return;
        }
        setStatus(status, "Offer sent", false);
        dialog.close();
        setNotice("ride-requests", "Offer sent");
        showPanel("ride-requests");
      } catch (error) {
        submit.disabled = false;
        setStatus(status, plain(error), true);
      }
    });
  });

  // ---- Ride Settings (RideSettingsFragment / C411RideSettingsVC) -----------
  const settingsForm = $("#ride-settings-form");
  const settingsStatus = $("#ride-settings-status");

  function syncDistanceUnit() {
    const label = $("#ride-cost-distance-label");
    if (label) label.textContent = metric() ? "Cost per km" : "Cost per mile";
  }

  function decimal(value) {
    return Number(value).toFixed(2);
  }

  async function renderSettings() {
    if (!settingsForm) return;
    const session = getSession();
    syncDistanceUnit();
    setStatus(settingsStatus, "Loading…", false);
    let profileRow = null;
    try {
      profileRow = await getDriverProfile(config, session, session.objectId);
    } catch (_) { /* no profile yet: the iOS defaults fill the fields */ }
    const user = getProfile ? getProfile() : null;
    $("#ride-receive-requests").checked = Boolean(user?.rideRequestAlert);
    const pickUp = Number(profileRow?.pickUpCost ?? DEFAULT_PICKUP_COST);
    const perMinute = Number(profileRow?.perMinuteCost ?? DEFAULT_PER_MIN_COST);
    const perMile = Number(profileRow?.perMileCost ?? DEFAULT_PER_MILE_COST);
    const perDistance = metric() ? perMileToPerKm(perMile) : perMile;
    $("#ride-pickup-cost").value = decimal(pickUp);
    $("#ride-per-minute-cost").value = decimal(perMinute);
    $("#ride-per-distance-cost").value = decimal(perDistance);
    $("#ride-currency").value = profileRow?.currency || "$";
    $("#ride-pay-cash").checked = Boolean(profileRow?.isCashAccepted);
    $("#ride-pay-silver").checked = Boolean(profileRow?.isSilverAccepted);
    $("#ride-pay-crypto").checked = Boolean(profileRow?.isCryptoAccepted);
    $("#ride-pay-bartering").checked = Boolean(profileRow?.isBarteringAccepted);
    $("#ride-pay-card").checked = Boolean(profileRow?.isCreditCardAccepted);
    setStatus(settingsStatus, "", false);
  }

  settingsForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const session = getSession();
    const pickUp = parseCost($("#ride-pickup-cost").value);
    const perMinute = parseCost($("#ride-per-minute-cost").value);
    const perDistance = parseCost($("#ride-per-distance-cost").value);
    const currencyValue = $("#ride-currency").value.trim();
    if (pickUp == null || perMinute == null || perDistance == null) {
      setStatus(settingsStatus, "Enter a cost between 0 and 100000", true);
      return;
    }
    if (!validCurrency(currencyValue)) {
      setStatus(settingsStatus, "Currency symbol must be 1–8 characters", true);
      return;
    }
    const perMile = metric() ? perKmToPerMile(perDistance) : perDistance;
    // rideRequestAlert lives on _User (iOS kUserRideRequestAlertKey).
    const button = settingsForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(settingsStatus, "Saving…", false);
    try {
      await saveUser(config, session, { rideRequestAlert: $("#ride-receive-requests").checked });
      const result = await saveDriverProfile(config, session, {
        pickUpCost: pickUp,
        perMinuteCost: perMinute,
        perMileCost: perMile,
        currency: currencyValue,
        isCashAccepted: $("#ride-pay-cash").checked,
        isSilverAccepted: $("#ride-pay-silver").checked,
        isCryptoAccepted: $("#ride-pay-crypto").checked,
        isBarteringAccepted: $("#ride-pay-bartering").checked,
        isCreditCardAccepted: $("#ride-pay-card").checked,
      });
      button.disabled = false;
      if (result?.success === false) {
        setStatus(settingsStatus, result.message || "Driver profile not saved", true);
        return;
      }
      currencyCache.set(session.objectId, currencyValue);
      setStatus(settingsStatus, "Driver profile saved", false);
    } catch (error) {
      button.disabled = false;
      setStatus(settingsStatus, plain(error), true);
    }
  });

  // ---- Reviews (RideReviewsFragment / C411RideReviewsVC) -------------------
  const reviewsList = $("#ride-reviews-list");
  const reviewsStatus = $("#ride-reviews-status");

  async function openReviews(userId, rideRequestId = null) {
    reviewsUserId = userId || null;
    reviewsRideId = rideRequestId || null;
    showPanel("ride-reviews");
    await renderReviews();
  }

  /** Newest completed ride between us without my review yet. */
  async function findReviewableRide(themId) {
    const session = getSession();
    const rows = [...myRequests, ...driverRequests];
    const seen = new Set();
    const candidates = rows.filter((row) => {
      if (!row?.objectId || seen.has(row.objectId)) return false;
      seen.add(row.objectId);
      if (row.status !== "Selected" || row.rideCompleted !== true) return false;
      const requester = row.requestedBy?.objectId;
      const selected = row.selectedUser?.objectId;
      return (requester === session.objectId && selected === themId)
        || (requester === themId && selected === session.objectId);
    }).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
    for (const row of candidates) {
      if (!(await hasReviewed(themId, row.objectId))) return row.objectId;
    }
    return null;
  }

  async function renderReviews() {
    if (!reviewsList) return;
    const session = getSession();
    const themId = reviewsUserId;
    if (!themId) return;
    await Promise.all([loadMyRidesData().catch(() => {}), loadDriverData().catch(() => {})]);
    invalidateReviews(themId);
    const summary = await reviewSummary(themId);
    const name = displayName(findUserAmongRows(themId) || { objectId: themId, username: themId });
    $("#ride-reviews-user").textContent = `Reviews for ${name}`;
    $("#ride-reviews-average").textContent = ratingText(summary);
    reviewsList.replaceChildren();
    const built = document.createDocumentFragment();
    for (const review of summary.reviews) {
      const item = el("li", "ride-review-card");
      const rating = el("strong", "", stars(review.rating));
      rating.dataset.rideRole = "rating";
      const title = el("p", "", review.title || "");
      title.dataset.rideRole = "title";
      const comment = el("p", "muted", review.comment || "");
      comment.dataset.rideRole = "comment";
      comment.hidden = !(review.comment && String(review.comment).length);
      const reviewer = el("p", "muted", `— ${displayName(review.ratedBy)}`);
      reviewer.dataset.rideRole = "reviewer";
      item.append(rating, title, comment, reviewer);
      built.append(item);
    }
    if (!summary.reviews.length) built.append(emptyItem("No reviews yet"));
    reviewsList.replaceChildren(built); // atomic swap against interleaved renders
    const wrap = $("#ride-review-form-wrap");
    wrap.replaceChildren();
    let rideId = reviewsRideId;
    if (!rideId) rideId = await findReviewableRide(themId);
    if (rideId) {
      mountReviewForm(wrap, { objectId: themId }, rideId, () => renderReviews());
    } else {
      wrap.append(el("p", "muted", "You can review each other once a ride is completed."));
    }
    setStatus(reviewsStatus, "", false);
    void session;
  }

  function findUserAmongRows(objectId) {
    for (const row of [...rowCache.values()]) {
      if (row.requestedBy?.objectId === objectId) return row.requestedBy;
      if (row.selectedUser?.objectId === objectId) return row.selectedUser;
    }
    return null;
  }

  $("#ride-reviews-back")?.addEventListener("click", () => showPanel("my-rides"));

  // ---- panel entry + live refresh ------------------------------------------
  async function refreshCurrent(quiet = false) {
    if (document.querySelector("dialog.ride-offer-dialog[open]")) return; // never clobber an open dialog
    switch (currentPanel) {
      case "ride-request": resetRequestForm(); return;
      case "my-rides": return renderMyRides(quiet);
      case "ride-offers": return renderOffers();
      case "ride-detail": return renderTrip();
      case "ride-requests": return renderRequests(quiet);
      case "ride-request-detail": return renderRequestDetail();
      case "ride-settings": return renderSettings();
      case "ride-reviews": return renderReviews();
      default: return;
    }
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(() => {
      if (!getSession() || !RIDE_PANELS.has(currentPanel)) return;
      refreshCurrent(true).catch(() => {});
    }, POLL_MS);
  }
  function stopPoll() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = 0;
  }

  function onShow(name) {
    currentPanel = RIDE_PANELS.has(name) ? name : null;
    // Leaving a ride screen parks its map like Android onPause.
    if (name !== "ride-request" && maps["ride-request-map"]) maps["ride-request-map"].map.closePopup?.();
    if (!currentPanel) {
      stopPoll();
      return;
    }
    if (!RIDE_HAILING_ENABLED) return;
    startPoll();
    refreshCurrent().catch((error) => {
      const status = $(`#${currentPanel}-status`) || $("#my-rides-status");
      setStatus(status, plain(error), true);
    });
  }

  // Hide the whole feature when the flag is off (Android ConfigDepot parity).
  if (!RIDE_HAILING_ENABLED) {
    for (const node of document.querySelectorAll("[data-ride-nav]")) node.hidden = true;
  }

  return { onShow, isRidePanel: (name) => RIDE_PANELS.has(name), enabled: RIDE_HAILING_ENABLED };
}
