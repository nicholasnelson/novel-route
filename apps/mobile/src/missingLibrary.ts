import * as ImagePicker from 'expo-image-picker';
import * as MailComposer from 'expo-mail-composer';
import { Alert } from 'react-native';
import { distanceMeters } from '@novel-route/shared';
import { ARRIVAL_RADIUS_M, MAX_ACCURACY_ALLOWANCE_M } from './store/nearby';
import { getFreshPosition, PositionFix } from './location/location';
import { LatLng, Library } from './types';

/**
 * Street Library Australia asks for a photo and the location of unregistered libraries, by email
 * (streetlibrary.org.au/find/, "help us find them"). Checked 2026-10-30.
 */
export const MISSING_LIBRARY_EMAIL = 'mel@streetlibrary.org.au';

/** How long to wait for a GPS fix after the photo before using the last known position. */
const FIX_TIMEOUT_MS = 15000;

/** A library already on the map close enough to be the one being reported, nearest first. */
export function mappedLibraryHere(libraries: Library[], location: LatLng, accuracy: number | null): { library: Library; meters: number } | null {
  const radius = ARRIVAL_RADIUS_M + Math.min(accuracy ?? 0, MAX_ACCURACY_ALLOWANCE_M);
  let best: { library: Library; meters: number } | null = null;
  for (const library of libraries) {
    const meters = distanceMeters(location.latitude, location.longitude, library.latitude, library.longitude);
    if (meters <= radius && (!best || meters < best.meters)) best = { library, meters };
  }
  return best;
}

export function missingLibraryEmail(fix: PositionFix | null, takenAt: number): { subject: string; body: string } {
  const when = new Date(takenAt).toLocaleString('en-AU', {
    day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  let where: string;
  if (fix) {
    const coords = `${fix.latitude.toFixed(5)}, ${fix.longitude.toFixed(5)}`;
    const accuracy = fix.accuracy != null ? ` (within about ${Math.max(1, Math.round(fix.accuracy))} m)` : '';
    where = `Location: ${coords}${accuracy}\nMap: https://maps.google.com/?q=${fix.latitude.toFixed(5)},${fix.longitude.toFixed(5)}`;
  } else {
    where = "Location: my phone couldn't get a GPS fix. The address is: ";
  }
  const body =
    `Hi Mel,\n\n` +
    `I found a street library that isn't on the Street Library map. A photo of it is attached.\n\n` +
    `${where}\n` +
    `Photo taken: ${when}\n\n` +
    `Thanks!\n\n` +
    `Sent from Novel Route`;
  return { subject: 'New street library to add to the map', body };
}

/**
 * Takes a photo with the phone's camera, then opens an email to Street Library Australia with the
 * photo attached and where it was taken. Returns false if the camera was cancelled, so the card
 * can stay up for another try. `fallback` is the map's last position, used if no fresh fix comes.
 */
export async function photographMissingLibrary(fallback: PositionFix | null): Promise<boolean> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    Alert.alert('Camera not allowed', 'To take a photo of the library, allow Novel Route to use the camera in your phone’s settings.');
    return false;
  }
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
  if (result.canceled || !result.assets[0]) return false;
  const takenAt = Date.now();
  const fix = (await getFreshPosition(FIX_TIMEOUT_MS)) ?? fallback;
  const { subject, body } = missingLibraryEmail(fix, takenAt);

  if (!(await MailComposer.isAvailableAsync())) {
    Alert.alert('No email app found', `You can email the photo and where it is to ${MISSING_LIBRARY_EMAIL}.`);
    return true;
  }
  await MailComposer.composeAsync({
    recipients: [MISSING_LIBRARY_EMAIL],
    subject,
    body,
    attachments: [result.assets[0].uri],
  });
  return true;
}
