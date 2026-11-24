import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid, DateTimePickerEvent } from '@react-native-community/datetimepicker';
import BottomDrawer from './BottomDrawer';
import { MarkerIcon, PrimaryButton } from './cards';
import { Freshness, Library, Visit, VisitSummary } from '../../types';
import { describeDoors, describeVisits, relativeDay } from '../../store/freshness';
import { track } from '../../data/analytics';
import { visitedToday } from '../../store/nearby';
import { formatDistance } from '../../geo/bearing';
import { radius, TOUCH, makeStyles, usePalette } from '../../ui/theme';
import { S } from '../../ui/strings';

type Props = {
  library: Library | null;
  freshness: Freshness;
  summary: VisitSummary | undefined;
  visits: Visit[];
  now: number;
  distance: number | null;
  /** False within a minute of the last visit (a second log would be ignored as a double tap). */
  canLogAgain: boolean;
  /** A visit just logged from this panel, offered for undo. */
  justLogged: Visit | null;
  onUndoLog(): void;
  onLogVisit(): void;
  /** Log a visit on an earlier date. */
  onLogPastVisit(visitedAt: number): void;
  onDeleteVisit(visit: Visit): void;
  onUndoDelete(visit: Visit): void;
  onClearHistory(): void;
  onDirections(): void;
  /** Plan a walk that starts (and finishes) at this library. */
  onWalkFromHere(): void;
  /** Opens the map key (from the doors line). */
  onMapKey(): void;
  /** Someone else's latest sighting or "couldn't find it" (shared visits), if it's news. */
  others: { kind: 'seen' | 'missing'; text: string } | null;
  /** Sharing is on, you're near it and haven't already reported it today: "Couldn't find it?" is offered. */
  canReportMissing: boolean;
  /** "Couldn't find it" was just reported here (offered for undo for a few seconds). */
  missingJustReported: boolean;
  onReportMissing(): void;
  onUndoReportMissing(): void;
  onClose(): void;
  /** The height the drawer settles at, for keeping the library clear of it on the map. */
  onHeightChange?(height: number): void;
};

function formatVisitDate(timestamp: number, now: number): { primary: string; secondary: string } {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = relativeDay(timestamp, now);
  if (day === 'today' || day === 'yesterday') {
    return { primary: `${day[0].toUpperCase()}${day.slice(1)}, ${time}`, secondary: '' };
  }
  return {
    primary: date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    secondary: day,
  };
}

/**
 * A library's details in a drawer over the bottom of the map (docs/ux.md "Library drawer"),
 * opened straight from its marker. It opens far enough to show the visit button and actions;
 * your visits are further down.
 */
export default function LibraryDetail(props: Props) {
  if (!props.library) return null;
  // Keyed, so another library starts fresh (no undo or menu left over from the last one).
  return <DetailContent key={props.library.id} {...props} library={props.library} />;
}

function DetailContent({
  library,
  freshness,
  summary,
  visits,
  now,
  distance,
  canLogAgain,
  justLogged,
  onUndoLog,
  onLogVisit,
  onLogPastVisit,
  onDeleteVisit,
  onUndoDelete,
  onClearHistory,
  onDirections,
  onWalkFromHere,
  onMapKey,
  others,
  canReportMissing,
  missingJustReported,
  onReportMissing,
  onUndoReportMissing,
  onClose,
  onHeightChange,
}: Props & { library: Library }) {
  const styles = useStyles();
  const colors = usePalette();
  const [menuOpen, setMenuOpen] = useState(false);
  const [lastDeleted, setLastDeleted] = useState<Visit | null>(null);
  // The date the past-visit picker opened on (iOS). Fixed while it's open: a new value re-renders
  // the picker and would undo the date being chosen.
  const [pickingDate, setPickingDate] = useState<Date | null>(null);
  const [bounce] = useState(() => new Animated.Value(1));
  /** Where the first part (visit button and actions) ends: the drawer opens that far. */
  const [peek, setPeek] = useState<number | null>(null);
  const previousFreshness = useRef(freshness);

  // A little bounce when the doors change (e.g. a visit was just logged).
  useEffect(() => {
    if (previousFreshness.current === freshness) return;
    previousFreshness.current = freshness;
    Animated.sequence([
      Animated.spring(bounce, { toValue: 1.18, useNativeDriver: true, speed: 40, bounciness: 12 }),
      Animated.spring(bounce, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 8 }),
    ]).start();
  }, [freshness, bounce]);

  const today = visitedToday(summary, now);
  const doors = describeDoors(summary, now);

  const confirmClear = () => {
    setMenuOpen(false);
    Alert.alert(
      'Clear visit history?',
      `This removes every visit you've logged at ${library.title}. It will show as not visited.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear history', style: 'destructive', onPress: () => { setLastDeleted(null); onClearHistory(); } },
      ]
    );
  };

  const handlePastDate = (event: DateTimePickerEvent, date?: Date) => {
    setPickingDate(null);
    if (event.type !== 'set' || !date) return;
    // A past day is logged at midday; today keeps the current time.
    const current = Date.now();
    const picked = new Date(date);
    const isToday = picked.toDateString() === new Date(current).toDateString();
    if (!isToday) picked.setHours(12, 0, 0, 0);
    onLogPastVisit(isToday ? current : picked.getTime());
  };

  const pickPastDate = () => {
    const initial = new Date();
    // On Android the picker component re-opens its dialog whenever its props change (GPS fixes,
    // the clock tick), resetting the chosen date, so the dialog is opened once from here instead.
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ value: initial, mode: 'date', maximumDate: initial, onChange: handlePastDate });
    } else {
      setPickingDate(initial);
    }
  };

  const share = () => {
    const message = library.permalink ? `${library.title}\n${library.permalink}` : library.title;
    track('share');
    Share.share({ message }).catch(() => {});
  };

  const header = (
    <View style={styles.header}>
      <Animated.View style={{ transform: [{ scale: bounce }] }}>
        <MarkerIcon freshness={freshness} size={40} />
      </Animated.View>
      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header">{library.title}</Text>
        {distance !== null && <Text style={styles.meta}>{formatDistance(distance)} away</Text>}
      </View>
      <View style={styles.tools}>
        {visits.length > 0 && (
          <Pressable
            onPress={() => setMenuOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel="More options"
            style={styles.round}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.ink} />
          </Pressable>
        )}
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.round}>
          <Ionicons name="close" size={22} color={colors.ink} />
        </Pressable>
      </View>
      {menuOpen && (
        <View style={styles.menu}>
          <Pressable onPress={confirmClear} accessibilityRole="button" style={styles.menuItem}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.menuDanger}>Clear visit history</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <BottomDrawer header={header} peek={peek} resetKey={library.id} onClose={onClose} onHeightChange={onHeightChange}>
      <View style={styles.body}>
        <View onLayout={(e) => setPeek(e.nativeEvent.layout.y + e.nativeEvent.layout.height + 16)}>
          <Text style={[styles.status, doors && styles.statusWithDoors]}>{describeVisits(summary, now)}</Text>
          {doors && (
            <Pressable
              onPress={onMapKey}
              accessibilityRole="button"
              accessibilityLabel={`${doors}. Map key`}
              hitSlop={6}
              style={({ pressed }) => [styles.doors, pressed && styles.pressed]}
            >
              <Text style={styles.doorsText}>{doors}</Text>
              <Ionicons name="help-circle-outline" size={17} color={colors.green} />
            </Pressable>
          )}
          {others && (
            <View style={styles.others}>
              <Ionicons
                name={others.kind === 'missing' ? 'alert-circle-outline' : 'eye-outline'}
                size={16}
                color={others.kind === 'missing' ? colors.amberText : colors.inkSoft}
              />
              <Text style={[styles.othersText, others.kind === 'missing' && styles.othersMissing]}>{others.text}</Text>
            </View>
          )}

          {today ? (
            <View>
              <View style={styles.doneButton}>
                <Ionicons name="checkmark-circle" size={20} color={colors.green} />
                <Text style={styles.doneText}>{S.visit.visitedToday}</Text>
              </View>
              {canLogAgain ? (
                <Pressable onPress={onLogVisit} accessibilityRole="button" hitSlop={8}>
                  <Text style={styles.linkCentered}>{S.visit.iVisitedAgain}</Text>
                </Pressable>
              ) : (
                <Text style={styles.noteCentered}>Logged just now</Text>
              )}
            </View>
          ) : (
            <PrimaryButton label={S.visit.iVisited} icon="checkmark" onPress={onLogVisit} />
          )}
          <View style={styles.linkRow}>
            <Pressable onPress={pickPastDate} accessibilityRole="button" hitSlop={8} style={styles.rowLink}>
              <Text style={styles.linkInRow}>{S.visit.addPastVisit}</Text>
            </Pressable>
            {canReportMissing && !today && !missingJustReported && (
              <>
                <Text style={styles.linkDot}>·</Text>
                <Pressable onPress={onReportMissing} accessibilityRole="button" hitSlop={8} style={styles.rowLink}>
                  <Text style={styles.noteLink}>{S.sharing.notThere}</Text>
                </Pressable>
              </>
            )}
          </View>
          {missingJustReported && (
            <View style={styles.undoBar} accessibilityLiveRegion="polite">
              <Text style={styles.undoText}>{S.sharing.thanks}</Text>
              <Pressable onPress={onUndoReportMissing} accessibilityRole="button" hitSlop={10}>
                <Text style={styles.undoAction}>{S.sharing.undo}</Text>
              </Pressable>
            </View>
          )}
          {pickingDate && (
            <DateTimePicker value={pickingDate} mode="date" maximumDate={pickingDate} onChange={handlePastDate} />
          )}

          {justLogged && (
            <View style={styles.undoBar}>
              <Text style={styles.undoText}>Visit logged</Text>
              <Pressable onPress={onUndoLog} accessibilityRole="button" hitSlop={10}>
                <Text style={styles.undoAction}>Undo</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.actions}>
            <Action icon="walk" label={S.directions.label} caption={S.directions.opensGoogle} hint={S.directions.hint} onPress={onDirections} />
            <Action icon="git-network-outline" label={S.planner.walkFromHere} onPress={onWalkFromHere} />
            {library.permalink && (
              <Action
                icon="book-outline"
                label={S.streetLibrary.label}
                caption={S.streetLibrary.caption}
                hint={S.streetLibrary.hint}
                onPress={() => { track('street_library_page'); Linking.openURL(library.permalink!).catch(() => {}); }}
              />
            )}
            <Action icon="share-outline" label="Share" onPress={share} />
          </View>
        </View>

        {lastDeleted && (
          <View style={styles.undoBar}>
            <Text style={styles.undoText}>Visit deleted</Text>
            <Pressable onPress={() => { onUndoDelete(lastDeleted); setLastDeleted(null); }} accessibilityRole="button" hitSlop={10}>
              <Text style={styles.undoAction}>Undo</Text>
            </Pressable>
          </View>
        )}

        {visits.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionHeading}>Your visits</Text>
            {visits.map((visit) => {
              const { primary, secondary } = formatVisitDate(visit.visitedAt, now);
              const tag = visit.source === 'nearby_prompt' ? 'Logged when nearby' : '';
              const sub = [secondary, tag].filter(Boolean).join(' · ');
              return (
                <View key={visit.id} style={styles.visitRow}>
                  <View style={styles.grow}>
                    <Text style={styles.visitDate}>{primary}</Text>
                    {sub ? <Text style={styles.visitSub}>{sub}</Text> : null}
                  </View>
                  <Pressable
                    onPress={() => { onDeleteVisit(visit); setLastDeleted(visit); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete visit, ${primary}`}
                    style={styles.iconButton}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.inkSoft} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </BottomDrawer>
  );
}

function Action({ icon, label, caption, hint, onPress }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  /** A small second line, e.g. which app it opens. */
  caption?: string;
  hint?: string;
  onPress(): void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={hint}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={20} color={colors.green} />
      <Text style={styles.actionText} numberOfLines={2}>{label}</Text>
      {caption && <Text style={styles.actionCaption} numberOfLines={1}>{caption}</Text>}
    </Pressable>
  );
}

const serif = Platform.select({ ios: 'Georgia', android: 'serif' });

const useStyles = makeStyles((colors) => StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 4,
    zIndex: 2,
  },
  heading: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },
  tools: {
    flexDirection: 'row',
    gap: 8,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menu: {
    position: 'absolute',
    top: 56,
    right: 66,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 4,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    minHeight: TOUCH,
  },
  menuDanger: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: '600',
  },
  body: {
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '700',
    fontFamily: serif,
    color: colors.ink,
  },
  meta: {
    fontSize: 14,
    color: colors.inkSoft,
    marginTop: 2,
  },
  status: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
    marginTop: 8,
    marginBottom: 12,
  },
  statusWithDoors: {
    marginBottom: 2,
  },
  others: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -4,
    marginBottom: 10,
  },
  othersText: {
    fontSize: 14,
    color: colors.inkSoft,
  },
  othersMissing: {
    color: colors.amberText,
    fontWeight: '600',
  },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    columnGap: 8,
    marginTop: 4,
  },
  rowLink: {
    minHeight: TOUCH - 4,
    justifyContent: 'center',
  },
  linkInRow: {
    color: colors.link,
    fontWeight: '600',
  },
  linkDot: {
    color: colors.inkSoft,
  },
  noteLink: {
    fontWeight: '600',
    color: colors.inkSoft,
  },
  doors: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    minHeight: TOUCH - 4,
    marginBottom: 2,
  },
  doorsText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.link,
  },
  doneButton: {
    minHeight: TOUCH - 4,
    borderRadius: radius.pill,
    backgroundColor: colors.greenTint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  doneText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.link,
  },
  linkCentered: {
    textAlign: 'center',
    color: colors.link,
    fontWeight: '600',
    marginTop: 12,
  },
  noteCentered: {
    textAlign: 'center',
    color: colors.inkSoft,
    marginTop: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  action: {
    flex: 1,
    minHeight: 64,
    borderRadius: 16,
    backgroundColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
    gap: 4,
  },
  actionText: {
    fontSize: 12.5,
    color: colors.ink,
    textAlign: 'center',
  },
  actionCaption: {
    fontSize: 11,
    color: colors.inkSoft,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  section: {
    marginTop: 20,
  },
  sectionHeading: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.inkSoft,
    marginBottom: 4,
  },
  visitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TOUCH + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  grow: {
    flex: 1,
  },
  visitDate: {
    fontSize: 15,
    color: colors.ink,
  },
  visitSub: {
    fontSize: 12.5,
    color: colors.inkSoft,
    marginTop: 1,
  },
  iconButton: {
    width: TOUCH,
    height: TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.toast,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 16,
  },
  undoText: {
    color: '#fff',
  },
  undoAction: {
    color: colors.toastAction,
    fontWeight: '700',
  },
}));
