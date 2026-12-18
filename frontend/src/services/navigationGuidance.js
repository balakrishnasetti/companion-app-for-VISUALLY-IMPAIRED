const GEOCODING_URL = 'https://nominatim.openstreetmap.org/search';
const ROUTING_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';

export const MAX_GUIDANCE_ACCURACY_METERS = 50;
export const MAX_HAZARD_ACCURACY_METERS = 30;
export const MAX_FIX_AGE_MS = 15_000;
const MAX_ROUTE_SNAP_DISTANCE_METERS = 50;
export const MAX_OFF_ROUTE_DISTANCE_METERS = 40;

export function distanceInMeters(from, to) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude))
    * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function hasReliableNavigationFix(position, now = Date.now()) {
  return Boolean(
    position
    && Number.isFinite(position.latitude)
    && position.latitude >= -90
    && position.latitude <= 90
    && Number.isFinite(position.longitude)
    && position.longitude >= -180
    && position.longitude <= 180
    && Number.isFinite(position.accuracy)
    && position.accuracy >= 0
    && position.accuracy <= MAX_GUIDANCE_ACCURACY_METERS
    && Number.isFinite(position.timestamp)
    && now - position.timestamp >= 0
    && now - position.timestamp <= MAX_FIX_AGE_MS,
  );
}

function formatStep(step) {
  const { type, modifier, exit } = step.maneuver;
  const road = step.name ? ` onto ${step.name}` : '';
  if (type === 'arrive') return 'arrive at your destination';
  if (type === 'depart') return `start walking${step.name ? ` on ${step.name}` : ''}`;
  if (type === 'roundabout' || type === 'rotary') {
    if (!Number.isInteger(exit) || exit < 1) return '';
    return `at the roundabout, take exit ${exit}${road}`;
  }
  if (['left', 'right', 'slight left', 'slight right', 'sharp left', 'sharp right', 'uturn'].includes(modifier)) {
    return `turn ${modifier === 'uturn' ? 'around' : modifier}${road}`;
  }
  if (modifier === 'straight' && ['continue', 'new name', 'turn'].includes(type)) {
    return `continue straight${step.name ? ` on ${step.name}` : ''}`;
  }
  if (type === 'fork' && ['left', 'right'].includes(modifier)) {
    return `keep ${modifier} at the fork${road}`;
  }
  if (type === 'merge' && ['left', 'right'].includes(modifier)) {
    return `merge ${modifier}${road}`;
  }
  if (type === 'end of road' && ['left', 'right'].includes(modifier)) {
    return `at the end of the road, turn ${modifier}${road}`;
  }
  return '';
}

function normalizeRoute(route) {
  const steps = route?.legs?.[0]?.steps;
  if (!Array.isArray(steps) || steps.length < 2) {
    throw new Error('The walking route did not include enough step details for spoken guidance.');
  }
  const normalizedSteps = [];
  const segments = [];
  let geometryDistance = 0;
  for (const step of steps) {
    const location = step?.maneuver?.location;
    if (
      !Array.isArray(location)
      || location.length < 2
      || !Number.isFinite(Number(location[0]))
      || !Number.isFinite(Number(location[1]))
      || !Number.isFinite(step.distance)
      || step.distance < 0
      || !step?.maneuver
      || typeof step.maneuver.type !== 'string'
    ) {
      throw new Error('The walking route returned incomplete step details. Try Google Maps walking directions instead.');
    }
    const description = formatStep(step);
    if (!description) {
      throw new Error('This route contains a step that spoken guidance cannot read. Try Google Maps walking directions instead.');
    }

    const maneuverLocation = { longitude: Number(location[0]), latitude: Number(location[1]) };
    const rawCoordinates = step.geometry?.coordinates;
    const coordinates = Array.isArray(rawCoordinates)
      ? rawCoordinates.map((point) => ({
        longitude: Array.isArray(point) ? Number(point[0]) : Number.NaN,
        latitude: Array.isArray(point) ? Number(point[1]) : Number.NaN,
      }))
      : step.maneuver.type === 'arrive' ? [maneuverLocation] : [];
    if (
      coordinates.length < (step.maneuver.type === 'arrive' ? 1 : 2)
      || coordinates.some((point) => (
        !Number.isFinite(point.longitude)
        || point.longitude < -180
        || point.longitude > 180
        || !Number.isFinite(point.latitude)
        || point.latitude < -90
        || point.latitude > 90
      ))
      || distanceInMeters(maneuverLocation, coordinates[0]) > 25
    ) {
      throw new Error('The walking route did not include reliable path geometry for spoken guidance. Try Google Maps walking directions instead.');
    }

    normalizedSteps.push({
      description,
      distance: step.distance,
      startDistance: geometryDistance,
      type: step.maneuver.type,
    });
    for (let index = 1; index < coordinates.length; index += 1) {
      const from = coordinates[index - 1];
      const to = coordinates[index];
      const length = distanceInMeters(from, to);
      if (length <= 0) continue;
      segments.push({ from, to, startDistance: geometryDistance, length });
      geometryDistance += length;
    }
  }
  if (!Number.isFinite(route.distance) || route.distance < 0 || !Number.isFinite(route.duration) || route.duration < 0) {
    throw new Error('The walking route returned an invalid distance or duration.');
  }
  if (Math.abs(geometryDistance - route.distance) > Math.max(100, route.distance * 0.2)) {
    throw new Error('The walking route geometry does not match its reported distance. Try Google Maps walking directions instead.');
  }
  return {
    distance: route.distance,
    duration: route.duration,
    steps: normalizedSteps,
    segments,
  };
}

async function fetchJson(url, message, signal) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error(message);
  }
  if (!response.ok) throw new Error(message);
  try {
    return await response.json();
  } catch {
    throw new Error(message);
  }
}

export async function searchOpenStreetMapPlaces(destination, { signal } = {}) {
  const query = destination.trim();
  if (query.length < 2 || query.length > 200) {
    throw new Error('Enter a destination between 2 and 200 characters.');
  }
  const search = new URLSearchParams({ format: 'jsonv2', limit: '5', q: query });
  const places = await fetchJson(
    `${GEOCODING_URL}?${search.toString()}`,
    'OpenStreetMap search is unavailable. Try again or open Google Maps walking directions.',
    signal,
  );
  const results = Array.isArray(places) ? places.map((place) => ({
    latitude: Number(place?.lat),
    longitude: Number(place?.lon),
    label: typeof place?.display_name === 'string' ? place.display_name.slice(0, 300) : '',
  })).filter((place) => (
    Number.isFinite(place.latitude)
    && place.latitude >= -90
    && place.latitude <= 90
    && Number.isFinite(place.longitude)
    && place.longitude >= -180
    && place.longitude <= 180
    && place.label
  )) : [];
  if (!results.length) {
    throw new Error('OpenStreetMap could not find that destination. Check the name or use Google Maps walking directions.');
  }
  return results;
}

export async function getOpenStreetMapWalkingRoute(destination, origin, { signal } = {}) {
  if (
    !Number.isFinite(destination?.latitude)
    || destination.latitude < -90
    || destination.latitude > 90
    || !Number.isFinite(destination?.longitude)
    || destination.longitude < -180
    || destination.longitude > 180
    || typeof destination?.label !== 'string'
    || !destination.label
  ) {
    throw new Error('Choose a valid OpenStreetMap destination before requesting spoken guidance.');
  }
  if (
    !Number.isFinite(origin?.latitude)
    || origin.latitude < -90
    || origin.latitude > 90
    || !Number.isFinite(origin?.longitude)
    || origin.longitude < -180
    || origin.longitude > 180
  ) {
    throw new Error('Share a valid current location before requesting spoken guidance.');
  }

  const routeUrl = `${ROUTING_URL}/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?steps=true&overview=false&geometries=geojson&alternatives=false`;
  const response = await fetchJson(
    routeUrl,
    'OpenStreetMap walking routes are unavailable. Try again or open Google Maps walking directions.',
    signal,
  );
  if (response.code !== 'Ok' || !Array.isArray(response.routes) || !response.routes[0]) {
    throw new Error('OpenStreetMap could not find a walking route. Try Google Maps walking directions.');
  }
  return {
    ...normalizeRoute(response.routes[0]),
    destination: destination.label,
    destinationCoordinates: {
      latitude: destination.latitude,
      longitude: destination.longitude,
    },
  };
}

function projectOntoSegment(position, segment) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeScale = 6_371_000 * Math.PI / 180;
  const meanLatitude = radians((segment.from.latitude + segment.to.latitude + position.latitude) / 3);
  const longitudeScale = latitudeScale * Math.cos(meanLatitude);
  const fromX = segment.from.longitude * longitudeScale;
  const fromY = segment.from.latitude * latitudeScale;
  const segmentX = (segment.to.longitude - segment.from.longitude) * longitudeScale;
  const segmentY = (segment.to.latitude - segment.from.latitude) * latitudeScale;
  const positionX = position.longitude * longitudeScale - fromX;
  const positionY = position.latitude * latitudeScale - fromY;
  const squaredLength = segmentX ** 2 + segmentY ** 2;
  const fraction = squaredLength ? Math.max(0, Math.min(1, (positionX * segmentX + positionY * segmentY) / squaredLength)) : 0;
  const nearestX = fromX + segmentX * fraction;
  const nearestY = fromY + segmentY * fraction;
  return {
    distance: Math.hypot(positionX - (nearestX - fromX), positionY - (nearestY - fromY)),
    progress: segment.startDistance + segment.length * fraction,
  };
}

export function distanceFromRouteMeters(position, route) {
  if (
    !Number.isFinite(position?.latitude)
    || !Number.isFinite(position?.longitude)
    || !Array.isArray(route?.segments)
    || route.segments.length === 0
  ) return null;
  return Math.min(...route.segments.map((segment) => projectOntoSegment(position, segment).distance));
}

export function isReliablyOffRoute(position, route, now = Date.now()) {
  return Boolean(
    hasReliableNavigationFix(position, now)
    && position.accuracy <= MAX_HAZARD_ACCURACY_METERS
    && distanceFromRouteMeters(position, route) > MAX_OFF_ROUTE_DISTANCE_METERS,
  );
}

export function projectPositionOntoRoute(position, route, previousProgress = 0) {
  if (!position || !Array.isArray(route?.segments) || route.segments.length === 0) return null;
  const maximumSnapDistance = Math.min(
    MAX_ROUTE_SNAP_DISTANCE_METERS,
    Math.max(25, position.accuracy),
  );
  const maximumAdvance = Math.max(100, position.accuracy * 4);
  const minimumProgress = Math.max(0, previousProgress - 10);
  const maximumProgress = Math.min(route.distance, previousProgress + maximumAdvance);
  const candidates = route.segments
    .map((segment) => ({ ...projectOntoSegment(position, segment), segment }))
    .filter((candidate) => (
      candidate.distance <= maximumSnapDistance
      && candidate.progress >= minimumProgress
      && candidate.progress <= maximumProgress
    ))
    .sort((left, right) => left.distance - right.distance);
  const nearest = candidates[0];
  if (!nearest) return null;
  const ambiguous = candidates.some((candidate, index) => (
    index > 0
    && candidate.distance - nearest.distance <= 8
    && Math.abs(candidate.progress - nearest.progress) > 30
  ));
  if (ambiguous) return null;
  return {
    progress: Math.max(previousProgress, nearest.progress),
    distanceFromRoute: nearest.distance,
  };
}

export function getStepAnnouncement(step, metersToManeuver, metersRemaining) {
  if (!step || !Number.isFinite(metersToManeuver) || !Number.isFinite(metersRemaining)) return null;
  const thresholds = [20, 50, 100];
  const threshold = thresholds.find((value) => metersToManeuver <= value);
  if (!threshold) return null;
  const distance = Math.max(0, Math.round(metersToManeuver / 10) * 10);
  return {
    text: `In about ${distance} meters, ${step.description}.`,
    threshold,
    remaining: Math.max(0, Math.round(metersRemaining)),
  };
}
