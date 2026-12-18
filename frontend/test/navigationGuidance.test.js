import assert from 'node:assert/strict';
import test from 'node:test';
import {
  distanceInMeters,
  distanceFromRouteMeters,
  getOpenStreetMapWalkingRoute,
  getStepAnnouncement,
  hasReliableNavigationFix,
  isReliablyOffRoute,
  projectPositionOntoRoute,
  searchOpenStreetMapPlaces,
} from '../src/services/navigationGuidance.js';

const origin = { latitude: 51.5, longitude: -0.1 };

test('navigation guidance requires fresh GPS with bounded accuracy', () => {
  assert.equal(hasReliableNavigationFix({ ...origin, accuracy: 10, timestamp: 1000 }, 1000), true);
  assert.equal(hasReliableNavigationFix({ ...origin, accuracy: 51, timestamp: 1000 }, 1000), false);
  assert.equal(hasReliableNavigationFix({ ...origin, accuracy: 10, timestamp: 0 }, 20_000), false);
  assert.equal(hasReliableNavigationFix({ ...origin, accuracy: 10, timestamp: 1000, latitude: 91 }, 1000), false);
});

test('distance and step announcements use route coordinates and supported maneuver details', () => {
  const meters = distanceInMeters(origin, { latitude: 51.5009, longitude: -0.1 });
  assert.ok(meters > 95 && meters < 105);

  const step = { description: 'turn left onto Oak Road', distance: 60 };
  const update = getStepAnnouncement(step, 40, 100);
  assert.deepEqual(update, {
    text: 'In about 40 meters, turn left onto Oak Road.',
    threshold: 50,
    remaining: 100,
  });
  assert.equal(getStepAnnouncement(step, 150, 100), null);
});

test('walking route uses OSM geocoding and foot routing results', async () => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    if (requests.length === 1) {
      return { ok: true, json: async () => [{ lat: '51.51', lon: '-0.11', display_name: 'Central Library, London' }] };
    }
    return {
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{
          distance: 124,
          duration: 120,
          legs: [{
            steps: [
            { distance: 70, name: 'Main Road', maneuver: { type: 'depart', location: [-0.1, 51.5] }, geometry: { coordinates: [[-0.1, 51.5], [-0.099, 51.5]] } },
            { distance: 54, name: 'Oak Road', maneuver: { type: 'turn', modifier: 'left', location: [-0.099, 51.5] }, geometry: { coordinates: [[-0.099, 51.5], [-0.0982, 51.5]] } },
            { distance: 0, name: '', maneuver: { type: 'arrive', location: [-0.0982, 51.5] }, geometry: { coordinates: [[-0.0982, 51.5]] } },
            ],
          }],
        }],
      }),
    };
  };
  try {
    const places = await searchOpenStreetMapPlaces('Central Library');
    const route = await getOpenStreetMapWalkingRoute(places[0], origin);
    assert.equal(route.distance, 124);
    assert.deepEqual(route.destinationCoordinates, { latitude: 51.51, longitude: -0.11 });
    assert.equal(route.steps[1].description, 'turn left onto Oak Road');
    assert.ok(route.steps[1].startDistance > 65 && route.steps[1].startDistance < 75);
    const projection = projectPositionOntoRoute({
      latitude: 51.5,
      longitude: -0.0995,
      accuracy: 10,
    }, route);
    assert.ok(projection.progress > 30 && projection.progress < 40);
    const offRouteDistance = distanceFromRouteMeters({
      latitude: 51.5009,
      longitude: -0.0995,
    }, route);
    assert.ok(offRouteDistance > 90 && offRouteDistance < 110);
    const fixTime = Date.now();
    assert.equal(isReliablyOffRoute({
      latitude: 51.50035,
      longitude: -0.0995,
      accuracy: 10,
      timestamp: fixTime,
    }, route), false);
    assert.equal(isReliablyOffRoute({
      latitude: 51.50038,
      longitude: -0.0995,
      accuracy: 10,
      timestamp: fixTime,
    }, route), true);
    assert.equal(isReliablyOffRoute({
      latitude: 51.5009,
      longitude: -0.0995,
      accuracy: 35,
      timestamp: fixTime,
    }, route), false);
    assert.equal(distanceFromRouteMeters(origin, { segments: [] }), null);
    assert.equal(projectPositionOntoRoute({ latitude: 51.51, longitude: -0.1, accuracy: 10 }, route), null);
    assert.match(requests[0], /nominatim\.openstreetmap\.org/);
    assert.match(requests[1], /routed-foot\/route\/v1\/foot/);
    assert.match(requests[1], /steps=true/);
    assert.match(requests[1], /geometries=geojson/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('walking route rejects missing destinations and unsupported route steps', async () => {
  await assert.rejects(searchOpenStreetMapPlaces(''), /Enter a destination/);

  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () => String(url).includes('nominatim')
      ? [{ lat: '51.51', lon: '-0.11', display_name: 'Central Library, London' }]
      : {
        code: 'Ok',
        routes: [{
          distance: 10,
          duration: 10,
          legs: [{
            steps: [
              { distance: 5, name: '', maneuver: { type: 'depart', location: [-0.1, 51.5] }, geometry: { coordinates: [[-0.1, 51.5], [-0.0999, 51.5]] } },
              { distance: 5, name: '', maneuver: { type: 'unknown', location: [-0.0999, 51.5] }, geometry: { coordinates: [[-0.0999, 51.5], [-0.0998, 51.5]] } },
            ],
          }],
        }],
      },
  });
  try {
    const places = await searchOpenStreetMapPlaces('Central Library');
    await assert.rejects(
      getOpenStreetMapWalkingRoute(places[0], origin),
      /spoken guidance cannot read/,
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});
