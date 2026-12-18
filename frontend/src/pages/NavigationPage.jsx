import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, BellRing, Compass, ExternalLink, MapPin, Navigation } from 'lucide-react';
import FeatureHeader from '../components/FeatureHeader.jsx';
import { useVoiceAssistant } from '../context/VoiceAssistantContext.jsx';
import { extractNavigationDestination } from '../services/voiceCommands.js';
import { googleMapsWalkingDirectionsUrl } from '../services/googleMaps.js';
import {
  distanceInMeters,
  distanceFromRouteMeters,
  getOpenStreetMapWalkingRoute,
  getStepAnnouncement,
  hasReliableNavigationFix,
  isReliablyOffRoute,
  MAX_FIX_AGE_MS,
  MAX_HAZARD_ACCURACY_METERS,
  MAX_OFF_ROUTE_DISTANCE_METERS,
  projectPositionOntoRoute,
  searchOpenStreetMapPlaces,
} from '../services/navigationGuidance.js';
import api, { apiMessage } from '../services/api.js';
import { getCurrentLocation, getGeolocationErrorMessage } from '../utils/geolocation.js';

const HAZARD_REFRESH_DISTANCE_METERS = 100;
const HAZARD_REFRESH_INTERVAL_MS = 60_000;
const MANEUVER_REACHED_METERS = 12;
const OFF_ROUTE_FIXES_REQUIRED = 2;
const MAX_REROUTES_PER_TRIP = 3;

export default function NavigationPage() {
  const location = useLocation();
  const voice = useVoiceAssistant();
  const destinationInput = useRef(null);
  const watchRef = useRef(null);
  const routeRef = useRef(null);
  const stepIndexRef = useRef(0);
  const routeProgressRef = useRef(0);
  const announcedStepsRef = useRef(new Set());
  const announcedHazardsRef = useRef(new Set());
  const queuedHazardsRef = useRef(new Set());
  const pendingVoiceRef = useRef([]);
  const latestFixRef = useRef(null);
  const lastHazardRequestRef = useRef({ position: null, timestamp: 0 });
  const hazardRequestInFlightRef = useRef(false);
  const hazardRequestGenerationRef = useRef(null);
  const hazardFailureAnnouncedRef = useRef(false);
  const lowAccuracyWarnedRef = useRef(false);
  const routeMismatchWarnedRef = useRef(false);
  const offRouteFixCountRef = useRef(0);
  const rerouteInProgressRef = useRef(false);
  const rerouteCountRef = useRef(0);
  const guidanceActiveRef = useRef(false);
  const guidanceGenerationRef = useRef(0);
  const routeAbortRef = useRef(null);
  const [destination, setDestination] = useState('');
  const [places, setPlaces] = useState([]);
  const [selectedPlaceIndex, setSelectedPlaceIndex] = useState('');
  const [position, setPosition] = useState(null);
  const [locating, setLocating] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [guidanceStatus, setGuidanceStatus] = useState('idle');
  const [guidanceMessage, setGuidanceMessage] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mapsUrl = googleMapsWalkingDirectionsUrl(destination, position);

  const clearGuidanceResources = useCallback(() => {
    guidanceGenerationRef.current += 1;
    guidanceActiveRef.current = false;
    window.speechSynthesis?.cancel();
    if (watchRef.current != null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
    }
    watchRef.current = null;
    routeAbortRef.current?.abort();
    routeAbortRef.current = null;
    routeRef.current = null;
    offRouteFixCountRef.current = 0;
    rerouteInProgressRef.current = false;
    pendingVoiceRef.current = [];
    queuedHazardsRef.current.clear();
    hazardRequestInFlightRef.current = false;
    hazardRequestGenerationRef.current = null;
  }, []);

  const requestAlerts = useCallback(async (coordinates, nextDestination = '', { announce = true } = {}) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const locationData = { latitude: coordinates.latitude, longitude: coordinates.longitude };
      const response = nextDestination
        ? await api.post('/navigation/route', { destination: nextDestination, ...locationData })
        : await api.get(`/navigation/alerts?latitude=${coordinates.latitude}&longitude=${coordinates.longitude}`);
      const nextAlerts = nextDestination
        ? response.data.data.alerts.map((message, index) => ({ id: `${index}`, message }))
        : response.data.data.alerts;
      setAlerts(nextAlerts);
      const resultMessage = nextDestination
        ? response.data.data.notice
        : nextAlerts.length ? 'Nearby verified reports are listed below.' : 'No verified hazards were found nearby.';
      setNotice(resultMessage);
      if (announce) voice.speak(resultMessage);
      return { success: true };
    } catch (problem) {
      const message = apiMessage(problem);
      setError(message);
      if (announce) voice.speak(message);
      return { success: false, message };
    } finally {
      setBusy(false);
    }
  }, [voice.speak]);

  const getLocation = useCallback(({ nextDestination = '' } = {}) => {
    setLocating(true);
    setPosition(null);
    setAlerts([]);
    setError('');
    setNotice('');
    getCurrentLocation({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })
      .then((fix) => {
        const coordinates = {
          latitude: fix.latitude,
          longitude: fix.longitude,
          accuracy: fix.accuracy,
          timestamp: fix.timestamp,
        };
        setPosition(coordinates);
        void requestAlerts(coordinates, nextDestination);
      })
      .catch((problem) => {
        const message = problem?.message || getGeolocationErrorMessage(problem);
        setError(message);
        voice.speak(message);
      })
      .finally(() => {
        setLocating(false);
      });
  }, [requestAlerts, voice.speak]);

  const getAlerts = async () => {
    if (!position) return;
    await requestAlerts(position);
  };

  const begin = async (event) => {
    event.preventDefault();
    if (!position) {
      setError('Choose “Share my current location” before requesting nearby navigation alerts.');
      return;
    }
    await requestAlerts(position, destination);
  };

  const refreshNearbyHazards = useCallback(async (fix, generation) => {
    if (hazardRequestInFlightRef.current) return;
    hazardRequestInFlightRef.current = true;
    hazardRequestGenerationRef.current = generation;
    try {
      const response = await api.get(`/navigation/alerts?latitude=${fix.latitude}&longitude=${fix.longitude}`);
      if (!guidanceActiveRef.current || guidanceGenerationRef.current !== generation) return;
      const currentFix = latestFixRef.current;
      if (!hasReliableNavigationFix(currentFix) || distanceInMeters(fix, currentFix) > HAZARD_REFRESH_DISTANCE_METERS) {
        lastHazardRequestRef.current = { position: null, timestamp: 0 };
        return;
      }
      const nextAlerts = response.data.data.alerts;
      if (!Array.isArray(nextAlerts)) throw new Error('BALA returned an invalid nearby-alert response.');
      setAlerts(nextAlerts);
      setError('');
      hazardFailureAnnouncedRef.current = false;

      if (currentFix.accuracy <= MAX_HAZARD_ACCURACY_METERS) {
        for (const alert of nextAlerts) {
          if (!alert.id || !Number.isFinite(alert.latitude) || !Number.isFinite(alert.longitude)) continue;
          if (announcedHazardsRef.current.has(alert.id) || queuedHazardsRef.current.has(alert.id)) continue;
          const metersAway = Math.round(distanceInMeters(currentFix, {
            latitude: alert.latitude,
            longitude: alert.longitude,
          }));
          if (metersAway > 100) continue;
          queuedHazardsRef.current.add(alert.id);
          pendingVoiceRef.current.push({ type: 'hazard', alert, queuedAt: Date.now() });
        }
      }
    } catch (problem) {
      if (!guidanceActiveRef.current || guidanceGenerationRef.current !== generation) return;
      const message = `Nearby hazard reports could not be refreshed. ${apiMessage(problem)} Continue using your usual mobility support.`;
      setError(message);
      if (!hazardFailureAnnouncedRef.current) {
        hazardFailureAnnouncedRef.current = true;
        pendingVoiceRef.current.push({ type: 'message', message });
      }
    } finally {
      if (hazardRequestGenerationRef.current === generation) {
        hazardRequestInFlightRef.current = false;
        hazardRequestGenerationRef.current = null;
      }
    }
  }, []);

  const recalculateWalkingRoute = useCallback(async (fix, generation) => {
    if (
      rerouteInProgressRef.current
      || !guidanceActiveRef.current
      || generation !== guidanceGenerationRef.current
    ) return;
    if (rerouteCountRef.current >= MAX_REROUTES_PER_TRIP) {
      clearGuidanceResources();
      setGuidanceStatus('idle');
      const message = 'You are more than 40 meters from the mapped route and the route could not be followed after several updates. Spoken guidance has stopped. Use Google Maps to review the route.';
      setGuidanceMessage(message);
      voice.speak(message);
      void api.delete('/navigation/route').catch((problem) => {
        setError(`Guidance stopped on this device, but BALA could not clear the saved route session. ${apiMessage(problem)}`);
      });
      return;
    }

    const currentRoute = routeRef.current;
    if (!currentRoute?.destinationCoordinates) {
      clearGuidanceResources();
      setGuidanceStatus('idle');
      const message = 'The confirmed destination is unavailable, so spoken guidance has stopped. Use Google Maps to review your route.';
      setGuidanceMessage(message);
      voice.speak(message);
      void api.delete('/navigation/route').catch((problem) => {
        setError(`Guidance stopped on this device, but BALA could not clear the saved route session. ${apiMessage(problem)}`);
      });
      return;
    }

    rerouteInProgressRef.current = true;
    rerouteCountRef.current += 1;
    offRouteFixCountRef.current = 0;
    const pauseMessage = 'GPS places you more than 40 meters from the mapped route. Turn instructions are paused while I request a new walking route. Keep using your usual mobility support.';
    setGuidanceMessage(pauseMessage);
    voice.speak(pauseMessage);
    const controller = new AbortController();
    routeAbortRef.current = controller;
    try {
      const nextRoute = await getOpenStreetMapWalkingRoute(
        { ...currentRoute.destinationCoordinates, label: currentRoute.destination },
        fix,
        { signal: controller.signal },
      );
      if (!guidanceActiveRef.current || generation !== guidanceGenerationRef.current) return;
      const latestFix = latestFixRef.current;
      const newRouteDistance = distanceFromRouteMeters(latestFix, nextRoute);
      if (
        !hasReliableNavigationFix(latestFix)
        || distanceInMeters(fix, latestFix) > MAX_OFF_ROUTE_DISTANCE_METERS
        || !Number.isFinite(newRouteDistance)
        || newRouteDistance > MAX_OFF_ROUTE_DISTANCE_METERS
      ) {
        throw new Error('Your location changed or still does not match the new route. Wait for a fresh GPS fix and start guidance again.');
      }

      routeRef.current = nextRoute;
      stepIndexRef.current = nextRoute.steps[0].type === 'depart' ? 1 : 0;
      routeProgressRef.current = 0;
      announcedStepsRef.current = new Set();
      routeMismatchWarnedRef.current = false;
      lastHazardRequestRef.current = { position: null, timestamp: 0 };
      routeAbortRef.current = null;
      const firstStep = nextRoute.steps[0];
      const message = `A new walking route is ready to ${nextRoute.destination}. First, ${firstStep.description}. Route and GPS data may be inaccurate. Keep using your usual mobility support.`;
      setGuidanceMessage(`Next: ${firstStep.description}.`);
      voice.speak(message);
    } catch (problem) {
      if (problem.name === 'AbortError' && generation !== guidanceGenerationRef.current) return;
      if (generation !== guidanceGenerationRef.current || !guidanceActiveRef.current) return;
      clearGuidanceResources();
      setGuidanceStatus('idle');
      const message = `A new walking route could not be confirmed, so spoken guidance has stopped. ${problem.message || 'Check your location and use Google Maps to review the route.'}`;
      setError(message);
      setGuidanceMessage(message);
      voice.speak(message);
      void api.delete('/navigation/route').catch((cleanupProblem) => {
        setError(`${message} BALA could not clear the saved route session: ${apiMessage(cleanupProblem)}`);
      });
    } finally {
      if (generation === guidanceGenerationRef.current && guidanceActiveRef.current) {
        rerouteInProgressRef.current = false;
        if (routeAbortRef.current === controller) routeAbortRef.current = null;
      }
    }
  }, [clearGuidanceResources, voice.speak]);

  const handleGuidancePosition = useCallback((browserPosition) => {
    const fix = {
      latitude: browserPosition.coords.latitude,
      longitude: browserPosition.coords.longitude,
      accuracy: browserPosition.coords.accuracy,
      timestamp: browserPosition.timestamp,
    };
    latestFixRef.current = fix;
    setPosition(fix);
    if (!guidanceActiveRef.current) return;

    if (!hasReliableNavigationFix(fix)) {
      setGuidanceMessage('GPS accuracy is too low or the fix is too old. Spoken turn updates are paused.');
      if (!lowAccuracyWarnedRef.current) {
        lowAccuracyWarnedRef.current = true;
        voice.speak('GPS accuracy is too low or outdated. Spoken turn updates are paused. Keep using your usual mobility support.');
      }
      return;
    }

    if (lowAccuracyWarnedRef.current) {
      lowAccuracyWarnedRef.current = false;
      setGuidanceMessage('GPS signal improved. Spoken route updates have resumed.');
      voice.speak('GPS signal improved. Spoken route updates have resumed.');
      return;
    }

    const route = routeRef.current;
    if (!route) return;
    if (rerouteInProgressRef.current) {
      setGuidanceMessage('Turn instructions are paused while a new walking route is checked.');
      return;
    }

    if (isReliablyOffRoute(fix, route)) {
      offRouteFixCountRef.current += 1;
      if (offRouteFixCountRef.current >= OFF_ROUTE_FIXES_REQUIRED) {
        void recalculateWalkingRoute(fix, guidanceGenerationRef.current);
        return;
      }
    } else {
      offRouteFixCountRef.current = 0;
    }

    const lastHazardRequest = lastHazardRequestRef.current;
    const movedFarEnough = !lastHazardRequest.position
      || distanceInMeters(lastHazardRequest.position, fix) >= HAZARD_REFRESH_DISTANCE_METERS;
    const waitedLongEnough = Date.now() - lastHazardRequest.timestamp >= HAZARD_REFRESH_INTERVAL_MS;
    if ((movedFarEnough || waitedLongEnough) && !hazardRequestInFlightRef.current) {
      lastHazardRequestRef.current = { position: fix, timestamp: Date.now() };
      void refreshNearbyHazards(fix, guidanceGenerationRef.current);
    }

    const projectedPosition = projectPositionOntoRoute(fix, route, routeProgressRef.current);
    if (!projectedPosition) {
      setGuidanceMessage('GPS does not match the mapped route closely enough. Turn updates are paused.');
      if (!routeMismatchWarnedRef.current) {
        routeMismatchWarnedRef.current = true;
        voice.speak('GPS does not match the mapped route closely enough. Turn updates are paused. Check your location or use Google Maps to review the route.');
      }
      return;
    }
    if (routeMismatchWarnedRef.current) {
      routeMismatchWarnedRef.current = false;
      setGuidanceMessage('GPS matches the mapped route again. Turn updates have resumed.');
      voice.speak('GPS matches the mapped route again. Turn updates have resumed.');
      return;
    }
    routeProgressRef.current = projectedPosition.progress;

    const stepIndex = stepIndexRef.current;
    const step = route.steps[stepIndex];
    if (!step) return;
    const metersToManeuver = step.startDistance - routeProgressRef.current;
    if (metersToManeuver < -MANEUVER_REACHED_METERS) {
      clearGuidanceResources();
      setGuidanceStatus('idle');
      const message = 'GPS suggests you may have passed a mapped route step. Spoken guidance has stopped; check or reroute in Google Maps.';
      setGuidanceMessage(message);
      voice.speak(message);
      void api.delete('/navigation/route').catch((problem) => {
        setError(`Guidance stopped on this device, but BALA could not clear the saved route session. ${apiMessage(problem)}`);
      });
      return;
    }
    if (metersToManeuver <= MANEUVER_REACHED_METERS) {
      if (step.type === 'arrive') {
        clearGuidanceResources();
        setGuidanceStatus('complete');
        const message = 'You are at the mapped destination point. GPS may be imprecise; check your surroundings and keep using your usual mobility support.';
        setGuidanceMessage(message);
        voice.speak(message);
        void api.delete('/navigation/route').catch((problem) => {
          setError(`Guidance ended on this device, but BALA could not clear the saved route session. ${apiMessage(problem)}`);
        });
        return;
      }
      const nextIndex = stepIndex + 1;
      const nextStep = route.steps[nextIndex];
      if (!nextStep) {
        clearGuidanceResources();
        setGuidanceStatus('complete');
        const message = 'Spoken guidance has reached the last mapped route step. Check your surroundings and use your usual mobility support.';
        setGuidanceMessage(message);
        voice.speak(message);
        void api.delete('/navigation/route').catch((problem) => {
          setError(`Guidance ended on this device, but BALA could not clear the saved route session. ${apiMessage(problem)}`);
        });
        return;
      }
      stepIndexRef.current = nextIndex;
      setGuidanceMessage(`Next: ${nextStep.description}.`);
      voice.speak(`Now, ${nextStep.description}.`);
    } else {
      const update = getStepAnnouncement(
        step,
        metersToManeuver,
        route.distance - routeProgressRef.current,
      );
      const key = update && `${stepIndex}-${update.threshold}`;
      if (update && !announcedStepsRef.current.has(key)) {
        announcedStepsRef.current.add(key);
        for (const threshold of [20, 50, 100]) {
          if (metersToManeuver <= threshold) announcedStepsRef.current.add(`${stepIndex}-${threshold}`);
        }
        const message = `${update.text} About ${update.remaining} meters remain on the mapped route.`;
        setGuidanceMessage(message);
        voice.speak(message);
      }
    }

    if (pendingVoiceRef.current.length && !window.speechSynthesis?.speaking) {
      const pending = pendingVoiceRef.current.shift();
      if (pending.type === 'hazard') {
        queuedHazardsRef.current.delete(pending.alert.id);
        const latestFix = latestFixRef.current;
        if (
          Date.now() - pending.queuedAt <= MAX_FIX_AGE_MS
          && hasReliableNavigationFix(latestFix)
          && latestFix.accuracy <= MAX_HAZARD_ACCURACY_METERS
        ) {
          const metersAway = Math.round(distanceInMeters(latestFix, {
            latitude: pending.alert.latitude,
            longitude: pending.alert.longitude,
          }));
          if (metersAway <= 100) {
            announcedHazardsRef.current.add(pending.alert.id);
            const detail = String(pending.alert.message || 'A verified hazard was reported nearby.').slice(0, 220);
            voice.speak(`A verified hazard report is about ${metersAway} meters away: ${detail} Reports may be incomplete or out of date. Keep using your usual mobility support.`);
          }
        }
      } else {
        voice.speak(pending.message);
      }
    }
  }, [clearGuidanceResources, recalculateWalkingRoute, refreshNearbyHazards, voice.speak]);

  const handleGuidanceError = useCallback((problem) => {
    clearGuidanceResources();
    const message = `GPS updates are unavailable. Spoken guidance has stopped. ${getGeolocationErrorMessage(problem)} Use Google Maps walking directions or try again when location is available.`;
    setGuidanceStatus('idle');
    setGuidanceMessage('');
    setError(message);
    voice.speak(message);
    void api.delete('/navigation/route').catch((cleanupProblem) => {
      setError(`${message} BALA could not clear the saved route session: ${apiMessage(cleanupProblem)}`);
    });
  }, [clearGuidanceResources, voice.speak]);

  const findDestinationMatches = async () => {
    if (!destination.trim()) {
      setError('Enter a destination before searching for spoken guidance.');
      return;
    }
    if (!hasReliableNavigationFix(position)) {
      const message = 'A fresh GPS fix with accuracy of 50 meters or better is required. Update your location and try again.';
      setError(message);
      voice.speak(message);
      return;
    }
    const generation = ++guidanceGenerationRef.current;
    const abortController = new AbortController();
    routeAbortRef.current = abortController;
    setBusy(true);
    setError('');
    setNotice('');
    setGuidanceMessage('');
    setPlaces([]);
    setSelectedPlaceIndex('');
    setGuidanceStatus('finding');
    try {
      const matches = await searchOpenStreetMapPlaces(destination, { signal: abortController.signal });
      if (generation !== guidanceGenerationRef.current) return;
      if (!hasReliableNavigationFix(position)) {
        throw new Error('The GPS fix became stale while searching. Update your location and search again.');
      }
      setPlaces(matches);
      setSelectedPlaceIndex('0');
      setGuidanceStatus('confirming');
      routeAbortRef.current = null;
      const notice = `OpenStreetMap found ${matches.length} possible destination${matches.length === 1 ? '' : 's'}. Confirm the correct place before starting guidance.`;
      setNotice(notice);
      voice.speak(`${notice} The first match is ${matches[0].label}. Select the intended destination in the match list before continuing.`);
    } catch (problem) {
      if (problem.name === 'AbortError' && generation !== guidanceGenerationRef.current) return;
      clearGuidanceResources();
      setGuidanceStatus('idle');
      const message = problem.name === 'AbortError'
        ? 'Destination search was cancelled.'
        : problem.message || 'OpenStreetMap could not search for that destination.';
      setError(message);
      voice.speak(message);
    } finally {
      setBusy(false);
    }
  };

  const startGuidance = async () => {
    const selectedPlace = places[Number(selectedPlaceIndex)];
    if (!selectedPlace) {
      setError('Choose the correct OpenStreetMap destination before starting guidance.');
      return;
    }
    if (!hasReliableNavigationFix(position)) {
      const message = 'A fresh GPS fix with accuracy of 50 meters or better is required. Update your location and confirm the route again.';
      setError(message);
      voice.speak(message);
      return;
    }
    if (!navigator.geolocation || typeof navigator.geolocation.watchPosition !== 'function') {
      const message = 'Continuous GPS updates are not available in this browser. Use Google Maps walking directions instead.';
      setError(message);
      voice.speak(message);
      return;
    }

    const generation = ++guidanceGenerationRef.current;
    const abortController = new AbortController();
    routeAbortRef.current = abortController;
    let serverSessionCreated = false;
    setBusy(true);
    setError('');
    setNotice('');
    setGuidanceMessage('');
    setGuidanceStatus('starting');
    try {
      const route = await getOpenStreetMapWalkingRoute(selectedPlace, position, { signal: abortController.signal });
      if (generation !== guidanceGenerationRef.current) return;
      if (!hasReliableNavigationFix(position)) {
        throw new Error('The GPS fix became stale while the route was loading. Update your location and start again.');
      }
      const alertResult = await requestAlerts(position, destination, { announce: false });
      if (alertResult.success) serverSessionCreated = true;
      if (generation !== guidanceGenerationRef.current) {
        if (serverSessionCreated) void api.delete('/navigation/route').catch((problem) => console.error('Unable to clear route session after navigation stopped.', problem));
        return;
      }
      if (!alertResult.success) {
        throw new Error(`BALA nearby hazard alerts could not be loaded. Spoken guidance was not started. ${alertResult.message}`);
      }
      if (!hasReliableNavigationFix(position)) {
        throw new Error('The GPS fix became stale while hazard alerts were loading. Update your location and start again.');
      }

      routeRef.current = route;
      stepIndexRef.current = route.steps[0].type === 'depart' ? 1 : 0;
      routeProgressRef.current = 0;
      announcedStepsRef.current = new Set();
      announcedHazardsRef.current = new Set();
      queuedHazardsRef.current.clear();
      pendingVoiceRef.current = [];
      latestFixRef.current = position;
      lastHazardRequestRef.current = { position: null, timestamp: 0 };
      hazardFailureAnnouncedRef.current = false;
      lowAccuracyWarnedRef.current = false;
      routeMismatchWarnedRef.current = false;
      offRouteFixCountRef.current = 0;
      rerouteInProgressRef.current = false;
      rerouteCountRef.current = 0;
      guidanceActiveRef.current = true;
      setGuidanceStatus('running');
      watchRef.current = navigator.geolocation.watchPosition(
        handleGuidancePosition,
        handleGuidanceError,
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
      const firstStep = route.steps[0];
      const totalMeters = Math.round(route.distance);
      const minutes = Math.round(route.duration / 60);
      const message = `OpenStreetMap route to ${selectedPlace.label} is ready: ${totalMeters} meters, about ${minutes} minutes. First, ${firstStep.description}. Route data and GPS can be inaccurate. Keep using your usual mobility support.`;
      setGuidanceMessage(`Next: ${firstStep.description}.`);
      voice.speak(message);
    } catch (problem) {
      if (problem.name === 'AbortError' && generation !== guidanceGenerationRef.current) return;
      clearGuidanceResources();
      setGuidanceStatus('idle');
      const message = problem.name === 'AbortError'
        ? 'Spoken route guidance was cancelled.'
        : problem.message || 'Spoken route guidance could not start.';
      if (serverSessionCreated) {
        try {
          await api.delete('/navigation/route');
        } catch (cleanupProblem) {
          setError(`${message} BALA could not clear the saved route session: ${apiMessage(cleanupProblem)}`);
          voice.speak(message);
          return;
        }
      }
      setError(message);
      voice.speak(message);
    } finally {
      setBusy(false);
    }
  };

  const cancelGuidanceStartup = useCallback(() => {
    clearGuidanceResources();
    setGuidanceStatus('idle');
    setGuidanceMessage('');
    setBusy(false);
    setPlaces([]);
    setSelectedPlaceIndex('');
    const message = 'Spoken guidance setup was cancelled. Your shared location remains available until you stop location alerts.';
    setNotice(message);
    voice.speak(message);
  }, [clearGuidanceResources, voice.speak]);

  const stopAlerts = useCallback(async () => {
    clearGuidanceResources();
    setGuidanceStatus('idle');
    setGuidanceMessage('');
    setBusy(true);
    setError('');
    setPosition(null);
    setAlerts([]);
    setPlaces([]);
    setSelectedPlaceIndex('');
    try {
      const response = await api.delete('/navigation/route');
      setDestination('');
      setNotice(response.data.message);
      voice.speak(response.data.message);
    } catch (problem) {
      const message = `Location tracking has stopped on this device, but BALA could not clear the saved route session. ${apiMessage(problem)}`;
      setError(message);
      voice.speak(message);
    } finally {
      setBusy(false);
    }
  }, [clearGuidanceResources, voice.speak]);

  useEffect(() => {
    const intent = location.state?.voiceIntent;
    if (intent === 'STOP_NAVIGATION') {
      void stopAlerts();
      return;
    }
    if (!['START_NAVIGATION', 'CURRENT_LOCATION', 'NAVIGATION'].includes(intent)) return;
    const phrase = location.state?.voicePhrase || '';
    const nextDestination = extractNavigationDestination(phrase);
    if (nextDestination) {
      setDestination(nextDestination);
      setPlaces([]);
      setSelectedPlaceIndex('');
    }
    window.requestAnimationFrame(() => destinationInput.current?.focus());
    getLocation({ nextDestination });
  }, [getLocation, location.key, location.state, stopAlerts]);

  useEffect(() => () => {
    const hadActiveRoute = guidanceActiveRef.current || routeAbortRef.current;
    clearGuidanceResources();
    if (hadActiveRoute) {
      void api.delete('/navigation/route').catch((problem) => console.error('Unable to clear route session after leaving navigation.', problem));
    }
  }, [clearGuidanceResources]);

  return (
    <div className="tool-page">
      <FeatureHeader titleKey="navigationTitle" description="Check verified nearby hazard reports, open Google Maps directions, or optionally receive spoken walking-route steps. GPS and map data can be inaccurate; this is not collision prevention." icon={Compass} />
      <div className="tool-layout">
        <section className="tool-card">
          <h2>Plan a route and check nearby alerts</h2>
          <p className="muted-copy">Share your current location with BALA for nearby verified hazard reports. Spoken guidance also sends your destination and current coordinates to OpenStreetMap and uses continuous GPS while active. Google Maps receives your destination and coordinates only if you choose to open its directions.</p>
          <button type="button" className={`button ${position ? 'button-outline' : 'button-dark'}`} onClick={() => getLocation()} disabled={locating || busy || guidanceStatus === 'starting' || guidanceStatus === 'running'}><MapPin size={16} />{locating ? 'Getting your location…' : position ? 'Update my location' : 'Share my current location'}</button>
          {locating && <p className="location-status" role="status">Waiting for a fresh, high-accuracy browser location fix…</p>}
          {position && <p className="location-status"><MapPin size={14} />Current fix accuracy: about {Math.round(position.accuracy)} meters.</p>}
          {position && ['finding', 'starting'].includes(guidanceStatus) && <button type="button" className="text-button" onClick={cancelGuidanceStartup}>
            {guidanceStatus === 'finding' ? 'Cancel destination search' : 'Cancel spoken guidance setup'}
          </button>}
          {position && !['finding', 'starting'].includes(guidanceStatus) && <button type="button" className="text-button" onClick={stopAlerts} disabled={busy}>
            {guidanceStatus === 'running' ? 'Stop spoken guidance and clear location' : 'Stop location alerts and clear location'}
          </button>}
          <form className="destination-form" onSubmit={begin}>
            <label htmlFor="destination">Destination</label>
            <input ref={destinationInput} id="destination" value={destination} onChange={(event) => {
              setDestination(event.target.value);
              setPlaces([]);
              setSelectedPlaceIndex('');
              setGuidanceStatus((current) => current === 'confirming' ? 'idle' : current);
            }} required minLength={2} maxLength={200} placeholder="Where are you heading?" disabled={['finding', 'starting', 'running'].includes(guidanceStatus)} />
            <button className="button button-lime" type="submit" disabled={busy || guidanceStatus === 'starting' || guidanceStatus === 'running' || !position}>
              {busy ? 'Checking nearby alerts…' : <><Navigation size={16} />Check nearby alerts</>}
            </button>
          </form>
          {mapsUrl && <a className="button button-dark google-maps-link" href={mapsUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open walking directions to ${destination.trim()} in Google Maps${position ? ' from your current location' : ''}, opens in a new tab`}><ExternalLink size={16} />Open walking directions in Google Maps</a>}
          {guidanceStatus === 'confirming' && <div className="destination-match">
            <label htmlFor="destination-match">Confirm the mapped destination</label>
            <p className="muted-copy">Choose the exact place you intend to visit. Route guidance will not start until you confirm.</p>
            <select id="destination-match" value={selectedPlaceIndex} onChange={(event) => {
              setSelectedPlaceIndex(event.target.value);
              const selected = places[Number(event.target.value)];
              if (selected) voice.speak(`Selected destination: ${selected.label}. Confirm to request the walking route.`);
            }}>
              {places.map((place, index) => <option key={`${place.latitude}-${place.longitude}-${index}`} value={String(index)}>{place.label}</option>)}
            </select>
            <button type="button" className="text-button" onClick={findDestinationMatches}>Search for destination matches again</button>
          </div>}
          {position && guidanceStatus !== 'running' && <button type="button" className="button button-lime spoken-navigation-button" onClick={guidanceStatus === 'confirming' ? startGuidance : findDestinationMatches} disabled={busy || locating || guidanceStatus === 'finding' || guidanceStatus === 'starting' || !destination.trim() || (guidanceStatus === 'confirming' && !places[Number(selectedPlaceIndex)])}>
            <Navigation size={16} />{guidanceStatus === 'finding' ? 'Searching destinations…' : guidanceStatus === 'starting' ? 'Preparing spoken route…' : guidanceStatus === 'confirming' ? 'Confirm destination and start guidance' : 'Find spoken route'}
          </button>}
          {guidanceStatus === 'running' && <p className="location-status" role="status">Spoken guidance is active. GPS accuracy updates are checked continuously.</p>}
          {guidanceStatus === 'complete' && <p className="location-status" role="status">Spoken guidance has ended at the mapped destination point.</p>}
          {guidanceMessage && <p className="guidance-status">{guidanceMessage}</p>}
          <button type="button" className="text-button" onClick={getAlerts} disabled={busy || !position || guidanceStatus === 'starting'}><BellRing size={15} />Check alerts at my location</button>
          {error && <div className="inline-error" role="alert"><AlertTriangle size={16} />{error}</div>}
          {notice && <div className="success-note" role="status">{notice}</div>}
          <p className="map-attribution">Route data and geocoding: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>.</p>
        </section>
        <aside className="side-card"><span className="side-card-icon"><Compass size={20} /></span><h3>Location stays optional</h3><p>BALA receives your coordinates after you choose to share your location. Spoken guidance sends your destination and current coordinates to OpenStreetMap services and uses GPS updates only while guidance is active. You can stop it at any time.</p><div className="side-divider" /><h3>Guidance is not a safety guarantee</h3><p>Route maps and GPS can be incomplete or inaccurate. Nearby hazard reports may be missing or out of date. BALA does not detect every obstacle or prevent collisions. Continue using your cane, guide dog, or other mobility support and judgement. If GPS or route data is unreliable, spoken turn updates pause or stop.</p></aside>
      </div>
      <section className="map-report-list"><div className="section-subheading"><div><h2>Nearby verified alerts</h2><p>Reports may be incomplete or out of date.</p></div></div>{alerts.length ? <ul className="alert-list">{alerts.map((alert) => <li key={alert.id}><span><AlertTriangle size={18} /></span><p>{alert.message}</p></li>)}</ul> : <p className="empty-state">Your nearby alert results will appear here.</p>}</section>
    </div>
  );
}
