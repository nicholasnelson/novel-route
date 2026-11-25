import { mappedLibraryHere, missingLibraryEmail } from '../missingLibrary';
import { Library } from '../types';

// Native modules aren't available under Jest; these tests only use the pure helpers.
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-mail-composer', () => ({}));
jest.mock('expo-location', () => ({}));

const here = { latitude: -37.79876, longitude: 144.96712 };
const library = (id: string, latitude: number, longitude: number): Library => ({ id, title: id, latitude, longitude });

describe('missingLibraryEmail', () => {
  it('gives the coordinates, accuracy and a map link', () => {
    const { subject, body } = missingLibraryEmail({ ...here, accuracy: 7.6, course: null, speed: null }, Date.UTC(2026, 9, 30, 4, 42));
    expect(subject).toBe('New street library to add to the map');
    expect(body).toContain('Location: -37.79876, 144.96712 (within about 8 m)');
    expect(body).toContain('https://maps.google.com/?q=-37.79876,144.96712');
    expect(body).toContain('2026');
  });

  it('asks for the address when there was no fix', () => {
    const { body } = missingLibraryEmail(null, Date.now());
    expect(body).toContain("couldn't get a GPS fix");
    expect(body).not.toContain('maps.google.com');
  });
});

describe('mappedLibraryHere', () => {
  it('finds the nearest mapped library within the arrival radius', () => {
    const near = library('sl:1', -37.79886, 144.96712); // about 11 m
    const nearer = library('sl:2', -37.79880, 144.96712); // about 4 m
    const far = library('sl:3', -37.80076, 144.96712); // about 220 m
    expect(mappedLibraryHere([near, far, nearer], here, 5)?.library.id).toBe('sl:2');
  });

  it('returns null when nothing on the map is that close', () => {
    expect(mappedLibraryHere([library('sl:3', -37.80076, 144.96712)], here, 5)).toBeNull();
  });
});
