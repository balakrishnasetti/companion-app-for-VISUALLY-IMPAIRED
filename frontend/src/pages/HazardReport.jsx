import { useState } from 'react';
import { AlertTriangle, Check, MapPin, Send, ShieldAlert } from 'lucide-react';
import FeatureHeader from '../components/FeatureHeader.jsx';
import api, { apiMessage } from '../services/api.js';
import { enqueue } from '../services/offlineQueue.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useVoiceAssistant } from '../context/VoiceAssistantContext.jsx';
import { getCurrentLocation, getGeolocationErrorMessage } from '../utils/geolocation.js';

const categories = ['POTHOLE', 'CONSTRUCTION', 'BLOCKED_SIDEWALK', 'OBSTACLE', 'BROKEN_SIGNAL', 'UNSAFE_CROSSING', 'OTHER'];
const MAX_SOURCE_IMAGE_BYTES = 250 * 1024 * 1024;
const MAX_OFFLINE_IMAGE_BYTES = 5 * 1024 * 1024;

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('This photo could not be read. Please choose another one.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('This photo could not be read. Please choose another one.'));
    reader.readAsDataURL(file);
  });
}

export default function HazardReport() {
  const { user } = useAuth();
  const voice = useVoiceAssistant();
  const [category, setCategory] = useState('POTHOLE');
  const [description, setDescription] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imageName, setImageName] = useState('');
  const [location, setLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const getLocation = async () => {
    setLocating(true);
    setLocation(null);
    setError('');
    setMessage('');
    try {
      const coords = await getCurrentLocation({ enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
      setLocation({ latitude: coords.latitude, longitude: coords.longitude });
      voice.speak('Your current location is ready for this hazard report.');
    } catch (problem) {
      const message = problem?.message || getGeolocationErrorMessage(problem);
      setError(message);
      voice.speak(message);
    } finally {
      setLocating(false);
    }
  };

  const chooseImage = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG, or WebP photo.');
      setImageFile(null);
      setImageName('');
      event.target.value = '';
      return;
    }
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
      setError('Choose a hazard photo that is 250 MB or smaller.');
      setImageFile(null);
      setImageName('');
      event.target.value = '';
      return;
    }
    event.target.value = '';
    setImageFile(file);
    setImageName(file.name);
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const payload = { category, description: description.trim(), ...location };
    try {
      if (!navigator.onLine) {
        if (imageFile && imageFile.size > MAX_OFFLINE_IMAGE_BYTES) {
          throw new Error('Offline photo attachments are limited to 5 MB. Connect to the internet to send larger photos.');
        }
        const image = imageFile ? await fileToDataUrl(imageFile) : null;
        const queued = await enqueue('HAZARD_REPORT', { ...payload, ...(image ? { image } : {}) }, user.id);
        const confirmation = `Saved on this device for sync when you're back online. Request ${queued.requestId.slice(0, 8)}.`;
        setMessage(confirmation);
        voice.speak(confirmation);
      } else {
        const formData = new FormData();
        Object.entries(payload).forEach(([key, value]) => formData.append(key, String(value)));
        if (imageFile) formData.append('image', imageFile, imageFile.name);
        await api.post('/hazards', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: 15 * 60 * 1000,
        });
        const confirmation = 'Your report was sent to the moderation queue. It will appear on the public map only if verified.';
        setMessage(confirmation);
        voice.speak(confirmation);
      }
      setDescription('');
      setLocation(null);
      setImageFile(null);
      setImageName('');
    } catch (problem) {
      const errorMessage = problem.response ? apiMessage(problem) : `This report could not be safely saved offline: ${problem.message}`;
      setError(errorMessage);
      voice.speak(errorMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tool-page">
      <FeatureHeader titleKey="hazardTitle" description="Help the community spot an accessibility issue. A report stays private until a moderator verifies it." icon={ShieldAlert} />
      <div className="tool-layout hazard-form-layout">
        <form className="tool-card form-card" onSubmit={submit}>
          <h2>What did you notice?</h2>
          <label htmlFor="hazard-category">Type of hazard</label>
          <select id="hazard-category" value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option value={item} key={item}>{item.replaceAll('_', ' ').toLowerCase()}</option>)}</select>
          <label htmlFor="hazard-description">Description</label>
          <textarea id="hazard-description" required minLength={3} maxLength={500} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe what someone might encounter…" />
          <div className="char-count">{description.length}/500</div>
          <label htmlFor="hazard-photo">Photo (optional)</label>
          <input id="hazard-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage} disabled={busy} />
          <p className="privacy-note">{imageName ? `Selected: ${imageName}. ` : ''}Online photo uploads support files up to 250 MB. Offline queued photos are limited to 5 MB. Photos are stored as private Cloudinary assets for administrator review; GPS coordinates are stored separately in MongoDB.</p>
          {imageFile && <button type="button" className="text-button" onClick={() => { setImageFile(null); setImageName(''); }}>Remove selected photo</button>}
          <fieldset className="location-fieldset"><legend>Report location</legend><p>Your location is only requested after you press this button. GPS coordinates are stored in MongoDB with the report. If verified, the report location is shown to signed-in users on the hazard map.</p><button type="button" className="button button-outline" onClick={getLocation} disabled={locating || busy}><MapPin size={16} />{locating ? 'Getting your location…' : location ? 'Update location' : 'Use my current location'}</button>{locating && <span className="location-status" role="status">Waiting for your browser’s location fix…</span>}{location && <span className="location-status"><Check size={14} />Location ready and attached to this report.</span>}</fieldset>
          {error && <div className="inline-error" role="alert"><AlertTriangle size={16} />{error}</div>}
          {message && <div className="success-note" role="status"><Check size={16} />{message}</div>}
          <button className="button button-dark full-button" type="submit" disabled={busy || locating || !location}>{busy ? 'Sending…' : <><Send size={16} />Submit report</>}</button>
          {!navigator.onLine && <p className="privacy-note"><AlertTriangle size={15} />Offline reports are held in this browser until the connection returns. Do not use a shared device.</p>}
        </form>
        <aside className="side-card"><span className="side-card-icon"><ShieldCheckIcon /></span><h3>Verified before sharing</h3><p>A report is marked “pending” and only appears on the community map once an administrator verifies it.</p><div className="side-divider" /><h3>Your privacy</h3><p>Your name and contact details are not shown on the map. The report location is shown to signed-in users after verification.</p></aside>
      </div>
    </div>
  );
}

function ShieldCheckIcon() {
  return <Check size={20} />;
}
