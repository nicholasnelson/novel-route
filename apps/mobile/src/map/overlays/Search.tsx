import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { distanceMeters } from '@novel-route/shared';
import { MarkerIcon } from './cards';
import { LatLng, Library, VisitSummary } from '../../types';
import { describeLastVisit, freshnessFor } from '../../store/freshness';
import { formatDistance } from '../../geo/bearing';
import { isSearchable, matchLibraries, Place, PLACE_DEBOUNCE_MS, PlaceSearchError, rankPlaces, searchPlaces } from '../search';
import { radius, TOUCH, makeStyles, usePalette } from '../../ui/theme';
import { S } from '../../ui/strings';

/** The search field at the top of "Nearby libraries" (docs/ux.md "Search"). */
export function SearchField({ value, onChange }: { value: string; onChange(text: string): void }) {
  const styles = useStyles();
  const colors = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, focused && styles.fieldFocused]}>
      <Ionicons name="search" size={18} color={colors.inkSoft} />
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={S.search.placeholder}
        placeholderTextColor={colors.inkSoft}
        accessibilityLabel={S.search.label}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="search"
        style={styles.input}
      />
      {value.length > 0 && (
        <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel={S.search.clear} hitSlop={10}>
          <Ionicons name="close-circle" size={18} color={colors.inkSoft} />
        </Pressable>
      )}
    </View>
  );
}

type PlaceState = { query: string; places: Place[]; error: 'offline' | 'failed' | null; loading: boolean };

/** Places for the typed text, asked for once typing pauses; the previous request is cancelled. */
function usePlaces(query: string): PlaceState {
  const trimmed = query.trim();
  const [state, setState] = useState<PlaceState>({ query: '', places: [], error: null, loading: false });
  useEffect(() => {
    if (!isSearchable(trimmed)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(trimmed, controller.signal)
        .then((places) => setState({ query: trimmed, places, error: null, loading: false }))
        .catch((err) => {
          if (controller.signal.aborted) return;
          const offline = err instanceof PlaceSearchError && err.offline;
          setState({ query: trimmed, places: [], error: offline ? 'offline' : 'failed', loading: false });
        });
    }, PLACE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);
  // Until the answer for this text arrives (earlier places stay up meanwhile).
  if (!isSearchable(trimmed)) return { query: '', places: [], error: null, loading: false };
  const waiting = state.query !== trimmed;
  return { ...state, loading: waiting, error: waiting ? null : state.error };
}

const PLACE_ICONS = { suburb: 'location-outline', street: 'trail-sign-outline', address: 'home-outline' } as const;

/** Places and libraries matching the typed text, in place of the list. */
export function SearchResults({ query, libraries, summaries, now, from, onSelectPlace, onSelectLibrary }: {
  query: string;
  libraries: Library[];
  summaries: Map<string, VisitSummary>;
  now: number;
  /** Where library distances are measured from (as the list). */
  from: LatLng;
  onSelectPlace(place: Place): void;
  onSelectLibrary(id: string): void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  const places = usePlaces(query);
  const matches = useMemo(() => matchLibraries(libraries, query, from), [libraries, query, from]);
  const shownPlaces = useMemo(() => rankPlaces(places.places, from), [places.places, from]);
  const showPlaces = shownPlaces.length > 0;
  const nothing = !places.loading && !places.error && !showPlaces && matches.length === 0;

  return (
    <ScrollView style={styles.results} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {matches.length > 0 && (
        <>
          <Text style={styles.heading} accessibilityRole="header">{S.search.libraries}</Text>
          {matches.map((library) => {
            const summary = summaries.get(library.id);
            const status = describeLastVisit(summary, now);
            const distance = formatDistance(distanceMeters(from.latitude, from.longitude, library.latitude, library.longitude));
            return (
              <Pressable
                key={library.id}
                onPress={() => onSelectLibrary(library.id)}
                accessibilityRole="button"
                accessibilityLabel={`${library.title}. ${status}. ${distance}. ${S.list.showOnMap}`}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={styles.icon}>
                  <MarkerIcon freshness={freshnessFor(summary, now)} size={22} />
                </View>
                <View style={styles.grow}>
                  <Text style={styles.title} numberOfLines={2}>{library.title}</Text>
                  <Text style={styles.sub} numberOfLines={1}>{status}</Text>
                </View>
                <Text style={styles.distance}>{distance}</Text>
              </Pressable>
            );
          })}
        </>
      )}

      {showPlaces && (
        <>
          <Text style={styles.heading} accessibilityRole="header">{S.search.places}</Text>
          {shownPlaces.map((place) => (
            <Pressable
              key={place.id}
              onPress={() => onSelectPlace(place)}
              accessibilityRole="button"
              accessibilityLabel={`${place.name}, ${place.context}. ${S.search[place.kind]}`}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={styles.icon}>
                <Ionicons name={PLACE_ICONS[place.kind]} size={20} color={colors.green} />
              </View>
              <View style={styles.grow}>
                <Text style={styles.title} numberOfLines={1}>{place.name}</Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {place.context ? `${S.search[place.kind]} · ${place.context}` : S.search[place.kind]}
                </Text>
              </View>
            </Pressable>
          ))}
        </>
      )}

      {places.error && (
        <View style={styles.notice}>
          <Ionicons name={places.error === 'offline' ? 'cloud-offline-outline' : 'alert-circle-outline'} size={18} color={colors.inkSoft} />
          <Text style={styles.noticeText}>{places.error === 'offline' ? S.search.offline : S.search.failed}</Text>
        </View>
      )}
      {nothing && <Text style={styles.empty}>{S.search.nothing}</Text>}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 18,
    marginTop: 12,
    paddingHorizontal: 12,
    minHeight: TOUCH - 2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  fieldFocused: {
    borderColor: colors.green,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: colors.ink,
    paddingVertical: 8,
  },
  results: {
    flexGrow: 0,
    paddingHorizontal: 18,
    marginTop: 4,
    marginBottom: 12,
  },
  heading: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.inkSoft,
    marginTop: 12,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: TOUCH + 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: {
    opacity: 0.7,
  },
  icon: {
    width: 24,
    alignItems: 'center',
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    color: colors.ink,
  },
  sub: {
    fontSize: 12.5,
    color: colors.inkSoft,
    marginTop: 1,
  },
  distance: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
  },
  notice: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    marginTop: 14,
    padding: 10,
    borderRadius: radius.card / 2,
    backgroundColor: colors.muted,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  empty: {
    textAlign: 'center',
    color: colors.inkSoft,
    paddingVertical: 24,
  },
}));
