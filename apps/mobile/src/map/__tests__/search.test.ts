import { isSearchable, librariesAround, matchLibraries, parsePlaces, PlaceSearchError, rankPlaces, searchPlaces, shortenContext } from '../search';
import { Library } from '../../types';

const lib = (id: string, title: string, latitude: number, longitude: number): Library => ({ id, title, latitude, longitude });
// Around Neutral Bay, Sydney.
const here = { latitude: -33.8348, longitude: 151.2183 };
const libraries = [
  lib('sl:1', 'Neutral Bay Uniting Community Garden', -33.8335, 151.2205),
  lib('sl:2', "May Gibbs' Nutcote", -33.8434, 151.2216),
  lib('sl:3', 'Books on Oaks', -33.8302, 151.2210),
  lib('sl:4', 'Café Bücher Box', -33.86, 151.2),
  lib('sl:5', 'Neutral Ground Library', -37.81, 144.96),
];

/** A Geocoding v6 feature as Mapbox sends it (checked against the live API, 2026-11-25). */
const feature = (feature_type: string, name: string, place_formatted: string, latitude: number, longitude: number) => ({
  type: 'Feature',
  id: `dXJuOm1ieHBsYzo${name}`,
  geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties: { mapbox_id: `id-${name}`, feature_type, name, place_formatted, coordinates: { latitude, longitude } },
});

describe('shortenContext', () => {
  it('abbreviates the state and keeps the suburb', () => {
    expect(shortenContext('North Sydney New South Wales 2060, Australia')).toEqual({ context: 'North Sydney NSW 2060', area: 'North Sydney' });
  });
  it('handles a suburb, which only has its state', () => {
    expect(shortenContext('New South Wales, Australia')).toEqual({ context: 'NSW', area: '' });
  });
  it("doesn't mistake a suburb for a state", () => {
    expect(shortenContext('Banksia Grove Western Australia 6031, Australia').context).toBe('Banksia Grove WA 6031');
    expect(shortenContext('South Yarra Victoria 3141, Australia').area).toBe('South Yarra');
  });
});

describe('parsePlaces', () => {
  it('reads suburbs, streets and addresses, with a zoom for each', () => {
    const places = parsePlaces({
      features: [
        feature('locality', 'Neutral Bay', 'New South Wales, Australia', -33.834785, 151.21828),
        feature('street', 'Neutral Street', 'North Sydney New South Wales 2060, Australia', -33.839491, 151.212256),
        feature('address', '12 Neutral Street', 'North Sydney New South Wales 2060, Australia', -33.84005, 151.212245),
      ],
    });
    expect(places.map((p) => [p.kind, p.name, p.context])).toEqual([
      ['suburb', 'Neutral Bay', 'NSW'],
      ['street', 'Neutral Street', 'North Sydney NSW 2060'],
      ['address', '12 Neutral Street', 'North Sydney NSW 2060'],
    ]);
    expect(places[1].point).toEqual({ latitude: -33.839491, longitude: 151.212256 });
    expect(places[0].zoom).toBeLessThan(places[1].zoom);
    expect(places[1].zoom).toBeLessThanOrEqual(places[2].zoom);
  });

  it('skips other kinds of result and broken ones', () => {
    expect(parsePlaces({ features: [feature('postcode', '2089', 'Australia', -33.8, 151.2), { properties: { feature_type: 'street' } }] })).toEqual([]);
    expect(parsePlaces(null)).toEqual([]);
    expect(parsePlaces({ message: 'Not Authorized' })).toEqual([]);
  });
});

describe('rankPlaces', () => {
  it("keeps Mapbox's best match, then the nearest of the rest", () => {
    const places = parsePlaces({
      features: [
        feature('locality', 'Gibbs', 'Queensland, Australia', -27.9, 153.4),
        feature('street', 'Gibbs Street', 'Southport Queensland 4215, Australia', -27.97, 153.41),
        feature('street', 'Gibbs Street', 'Wynnum Queensland 4178, Australia', -27.44, 153.17),
        feature('street', 'Gibbs Street', 'Neutral Bay New South Wales 2089, Australia', -33.83, 151.22),
        feature('street', 'Gibbs Lane', 'Mosman New South Wales 2088, Australia', -33.82, 151.24),
      ],
    });
    expect(rankPlaces(places, here).map((p) => p.context)).toEqual(['QLD', 'Neutral Bay NSW 2089', 'Mosman NSW 2088']);
    expect(rankPlaces(places.slice(0, 1), here)).toHaveLength(1);
    expect(rankPlaces([], here)).toEqual([]);
  });
});

describe('searchPlaces', () => {
  it('asks for Australian places with the typed text only', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ features: [] }) }));
    await searchPlaces('  neutral st ', undefined, 'tok', fetchMock as unknown as typeof fetch);
    const url = new URL((fetchMock.mock.calls[0] as unknown as [string])[0]);
    expect(url.origin + url.pathname).toBe('https://api.mapbox.com/search/geocode/v6/forward');
    expect(url.searchParams.get('q')).toBe('neutral st');
    expect(url.searchParams.get('country')).toBe('au');
    // Nothing about where you are.
    expect(url.searchParams.has('proximity')).toBe(false);
  });

  it('tells "offline" apart from other failures', async () => {
    const offline = jest.fn(async () => { throw new TypeError('Network request failed'); });
    await expect(searchPlaces('neutral', undefined, 'tok', offline as unknown as typeof fetch)).rejects.toEqual(new PlaceSearchError(true));
    const refused = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }));
    await expect(searchPlaces('neutral', undefined, 'tok', refused as unknown as typeof fetch)).rejects.toMatchObject({ offline: false });
    await expect(searchPlaces('neutral', undefined, undefined)).rejects.toMatchObject({ offline: false });
  });
});

describe('matchLibraries', () => {
  it('matches the start of words in the name, nearest first', () => {
    expect(matchLibraries(libraries, 'neutral', here).map((l) => l.id)).toEqual(['sl:1', 'sl:5']);
    expect(matchLibraries(libraries, 'nutc', here).map((l) => l.id)).toEqual(['sl:2']);
    expect(matchLibraries(libraries, 'gibbs nut', here).map((l) => l.id)).toEqual(['sl:2']);
    expect(matchLibraries(libraries, 'utral', here)).toEqual([]);
  });
  it('ignores case, accents and apostrophes', () => {
    expect(matchLibraries(libraries, 'CAFE bucher', here).map((l) => l.id)).toEqual(['sl:4']);
    expect(matchLibraries(libraries, 'gibbs', here).map((l) => l.id)).toEqual(['sl:2']);
  });
  it('stops at the limit', () => {
    expect(matchLibraries(libraries, 'neutral', here, 1)).toHaveLength(1);
  });
});

describe('librariesAround', () => {
  it('counts libraries in the radius and finds the nearest', () => {
    const around = librariesAround(libraries, here, 500);
    expect(around.within).toBe(1);
    // Books on Oaks is about 590 m away.
    expect(librariesAround(libraries, here, 700).within).toBe(2);
    expect(around.nearest?.library.id).toBe('sl:1');
    expect(librariesAround([], here, 500)).toEqual({ within: 0, nearest: null });
  });
});

it('searches from the third letter', () => {
  expect(isSearchable('ne')).toBe(false);
  expect(isSearchable(' neu ')).toBe(true);
});
