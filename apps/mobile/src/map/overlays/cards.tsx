import React from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Freshness, Library, VisitSummary } from '../../types';
import { NearbyCardState } from '../../store/nearby';
import { describeLastVisit } from '../../store/freshness';
import { compassPoint, formatDistance, normalizeDegrees } from '../../geo/bearing';
import { formatDuration, MAX_WALK_STOPS } from '../../geo/walk';
import { S } from '../../ui/strings';
import { LARGE_MARKER_IMAGES } from '../markerImages';
import { radius, shadow, TOUCH, makeStyles, usePalette } from '../../ui/theme';

/** White rounded card that sits in the bottom slot over the map. */
export function BottomCard({ children, style, onPress, accessibilityLabel }: {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.card, style, pressed && onPress ? styles.pressed : null]}
    >
      {children}
    </Pressable>
  );
}

export function MarkerIcon({ freshness, size = 30 }: { freshness: Freshness; size?: number }) {
  return (
    <Image
      source={LARGE_MARKER_IMAGES[freshness]}
      style={{ width: size, height: (size * 4) / 3 }}
      accessibilityIgnoresInvertColors
    />
  );
}

export function PrimaryButton({ label, onPress, icon, style, disabled }: {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={disabled ? { disabled } : undefined}
      style={({ pressed }) => [styles.primaryButton, disabled && styles.primaryButtonDisabled, style, pressed && styles.pressed]}
    >
      {icon && <Ionicons name={icon} size={18} color={colors.onGreen} />}
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress, icon, style, hint }: {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
  /** What happens beyond the label, for screen readers (e.g. "Opens Google Maps"). */
  hint?: string;
}) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={hint}
      style={({ pressed }) => [styles.secondaryButton, style, pressed && styles.pressed]}
    >
      {icon && <Ionicons name={icon} size={18} color={colors.ink} />}
      <Text style={styles.secondaryButtonText}>{label}</Text>
    </Pressable>
  );
}

function CloseButton({ onPress, label }: { onPress: () => void; label: string }) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={10} style={styles.close}>
      <Ionicons name="close" size={20} color={colors.inkSoft} />
    </Pressable>
  );
}

// --- Nearby card ---

export type DirectionReference = { degrees: number; source: 'compass' | 'course' } | null;

type NearbyCardProps = {
  state: NearbyCardState;
  freshness: Freshness;
  summary: VisitSummary | undefined;
  now: number;
  /** What "up" means for the arrow: the way the user is facing, or null for north-up (the map). */
  reference: DirectionReference;
  onPress(): void;
  onLogVisit(): void;
  onDismiss(): void;
};

export function NearbyCard({ state, freshness, summary, now, reference, onPress, onLogVisit, onDismiss }: NearbyCardProps) {
  const styles = useStyles();
  const colors = usePalette();
  if (state.kind === 'arrived') {
    return (
      <BottomCard onPress={onPress} accessibilityLabel={`You're at ${state.library.title}. Open details`}>
        <View style={styles.row}>
          <MarkerIcon freshness={freshness} />
          <View style={styles.grow}>
            <Text style={styles.kicker}>You&apos;re here</Text>
            <Text style={styles.title} numberOfLines={2}>{state.library.title}</Text>
          </View>
          <PrimaryButton label={S.visit.iVisited} onPress={onLogVisit} />
        </View>
      </BottomCard>
    );
  }

  if (state.kind === 'suggestion' && !state.library) {
    return (
      <BottomCard>
        <View style={styles.row}>
          <Ionicons name="checkmark-circle" size={30} color={colors.green} />
          <View style={styles.grow}>
            <Text style={styles.kicker}>All caught up</Text>
            <Text style={styles.body}>You&apos;ve visited every library near you this week.</Text>
          </View>
          <CloseButton onPress={onDismiss} label="Dismiss" />
        </View>
      </BottomCard>
    );
  }

  const library = state.library as Library;
  const distance = state.distance as number;
  const bearing = state.bearing as number;
  const arrowRotation = normalizeDegrees(bearing - (reference?.degrees ?? 0));
  const isSuggestion = state.kind === 'suggestion';

  return (
    <BottomCard
      onPress={onPress}
      accessibilityLabel={`${isSuggestion ? 'Nothing due nearby. Nearest to visit' : 'Nearest to visit'}: ${library.title}, ${formatDistance(distance)} ${compassPoint(bearing)}. Show on map`}
    >
      <View style={styles.row}>
        <MarkerIcon freshness={freshness} />
        <View style={styles.grow}>
          <Text style={styles.kicker}>{isSuggestion ? 'Nothing due nearby' : 'Nearest to visit'}</Text>
          <Text style={styles.title} numberOfLines={2}>{library.title}</Text>
          <Text style={styles.sub} numberOfLines={2}>{describeLastVisit(summary, now)}</Text>
        </View>
        <View style={styles.direction}>
          <Text style={styles.distance}>{formatDistance(distance)}</Text>
          <View style={[styles.arrowBadge, !reference && styles.arrowBadgeMap]}>
            <Ionicons
              name="arrow-up"
              size={18}
              color={reference ? colors.onGreen : colors.link}
              style={{ transform: [{ rotate: `${arrowRotation}deg` }] }}
            />
          </View>
        </View>
        {isSuggestion && <CloseButton onPress={onDismiss} label="Dismiss suggestion" />}
      </View>
    </BottomCard>
  );
}

// --- Planned walk (docs/ux.md "Plan a walk", "Walking") ---

/** A planned walk before setting off: honest distance and time, and a reminder for long walks. */
export function WalkPlanCard({ stops, order, back, onStreets, meters, range, walkingMinutes, libraryMinutes, long, loading, onStart, onEdit, onClose }: {
  stops: number;
  order: 'set' | 'flexible';
  /** Ends back at the start (else at the last library). */
  back: boolean;
  /** The distance follows footpaths (Mapbox); otherwise it's a straight-line range. */
  onStreets: boolean;
  meters: number;
  range: [number, number];
  walkingMinutes: number;
  libraryMinutes: number;
  long: boolean;
  /** Still asking Mapbox for the footpaths. */
  loading: boolean;
  onStart(): void;
  onEdit(): void;
  onClose(): void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  const title = onStreets
    ? S.walk.onFootpaths(formatDistance(meters), back)
    : S.walk.estimated(`${formatDistance(range[0])}–${formatDistance(range[1])}`, back);
  return (
    <BottomCard>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.kicker}>{S.walk.kicker(S.visits.libraries(stops), order === 'set' ? S.walk.setOrder : S.walk.asIGo)}</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>
            {loading ? S.walk.finding : onStreets ? S.walk.time(formatDuration(walkingMinutes), formatDuration(libraryMinutes)) : S.walk.estimateNote}
          </Text>
        </View>
        <CloseButton onPress={onClose} label={S.walk.close} />
      </View>
      {long && (
        <View style={styles.warning} accessibilityRole="alert">
          <Ionicons name="sunny-outline" size={18} color={colors.amberDeep} />
          <Text style={styles.warningText}>{S.walk.longWalk}</Text>
        </View>
      )}
      <View style={styles.buttons}>
        <PrimaryButton label={S.walk.startWalking} icon="walk" onPress={onStart} style={styles.flex} />
        <RoundButton icon="list" label={S.walk.editStops} onPress={onEdit} />
      </View>
    </BottomCard>
  );
}

/** Picking a walk's libraries on the map: how it adds up so far, back to the list, or the route. */
export function WalkPickCard({ count, range, options, onClose, onList, onShowRoute }: {
  count: number;
  /** Straight-line estimate, or null with nothing picked yet. */
  range: [number, number] | null;
  /** Choices shown once something is picked (Finish). */
  options?: React.ReactNode;
  onClose(): void;
  onList(): void;
  onShowRoute(): void;
}) {
  const styles = useStyles();
  return (
    <BottomCard>
      <Text style={styles.pickSummary} accessibilityLiveRegion="polite">
        {range
          ? S.planner.pickEstimate(S.visits.libraries(count), `${formatDistance(range[0])}–${formatDistance(range[1])}`)
          : S.planner.tickUpTo(MAX_WALK_STOPS)}
      </Text>
      {options && <View style={styles.pickOptions}>{options}</View>}
      <View style={[styles.buttons, styles.pickButtons]}>
        <RoundButton icon="close" label={S.planner.close} onPress={onClose} />
        <SecondaryButton label={S.planner.list} icon="list" onPress={onList} style={styles.flex} />
        <PrimaryButton label={S.planner.showRoute} icon="map-outline" onPress={onShowRoute} disabled={count === 0} style={styles.flex} />
      </View>
    </BottomCard>
  );
}

/** Walking: the next stop, an arrow to follow, and how far there is to go. */
export function WalkingCard({ visited, total, nextTitle, walkLeft, straightLine, arrowRotation, compass, onGoogleMaps, onEdit, onEnd }: {
  visited: number;
  total: number;
  nextTitle: string;
  /** Metres left along the footpath to the next stop, if known. */
  walkLeft: number | null;
  straightLine: number;
  /** Arrow direction, degrees clockwise from the top of the screen. */
  arrowRotation: number;
  /** The arrow follows the compass or walking direction (else it's north-up, like the map). */
  compass: boolean;
  onGoogleMaps(): void;
  onEdit(): void;
  onEnd(): void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  const parts = [walkLeft !== null ? S.walk.walkLeft(formatDistance(walkLeft)) : null, S.walk.straightLine(formatDistance(straightLine))];
  return (
    <BottomCard>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.kicker}>{S.walk.progress(visited, total)}</Text>
          <Text style={styles.title} numberOfLines={2}>{S.walk.next(nextTitle)}</Text>
          <Text style={styles.sub}>{parts.filter(Boolean).join(' · ')}</Text>
        </View>
        <View style={[styles.arrowBadgeLarge, !compass && styles.arrowBadgeMap]}>
          <Ionicons
            name="arrow-up"
            size={22}
            color={compass ? colors.onGreen : colors.link}
            style={{ transform: [{ rotate: `${arrowRotation}deg` }] }}
          />
        </View>
      </View>
      <View style={styles.buttons}>
        <SecondaryButton label={S.walk.googleMaps} icon="walk" onPress={onGoogleMaps} style={styles.flex} hint={S.directions.hint} />
        <RoundButton icon="list" label={S.walk.editStops} onPress={onEdit} />
        <RoundButton icon="close" label={S.walk.end} onPress={onEnd} />
      </View>
    </BottomCard>
  );
}

/** At a stop: mark it visited or skip it. */
export function WalkArrivedCard({ number, total, library, freshness, summary, now, onVisited, onSkip }: {
  number: number;
  total: number;
  library: Library;
  freshness: Freshness;
  summary: VisitSummary | undefined;
  now: number;
  onVisited(): void;
  onSkip(): void;
}) {
  const styles = useStyles();
  return (
    <BottomCard>
      <View style={styles.row}>
        <MarkerIcon freshness={freshness} />
        <View style={styles.grow}>
          <Text style={styles.kicker}>{S.walk.stopHere(number, total)}</Text>
          <Text style={styles.title} numberOfLines={2}>{library.title}</Text>
          <Text style={styles.sub}>{describeLastVisit(summary, now)}</Text>
        </View>
      </View>
      <View style={styles.buttons}>
        <PrimaryButton label={S.visit.iVisited} icon="checkmark" onPress={onVisited} style={styles.flex} />
        <SecondaryButton label={S.walk.skip} onPress={onSkip} style={styles.flex} />
      </View>
    </BottomCard>
  );
}

/** Every stop visited or skipped. */
export function WalkDoneCard({ visited, streakWeeks, onDone }: { visited: number; streakWeeks: number; onDone(): void }) {
  const styles = useStyles();
  return (
    <BottomCard>
      <Text style={styles.kicker}>{S.walk.doneKicker}</Text>
      <Text style={styles.title}>{S.walk.doneTitle(visited)}</Text>
      <Text style={styles.sub}>{streakWeeks > 0 ? S.walk.doneStreak(streakWeeks) : S.walk.doneNoStreak}</Text>
      <View style={styles.buttons}>
        <PrimaryButton label={S.walk.doneButton} onPress={onDone} style={styles.flex} />
      </View>
    </BottomCard>
  );
}

// --- Add a missing library ---

/**
 * Explains the photo-and-email report before the camera opens. With `mapped`, a library already on
 * the map is right here, so it asks whether that's the one first.
 */
export function AddMissingCard({ mapped, busy, onTakePhoto, onCancel, onThatsIt }: {
  mapped: { title: string; distance: string } | null;
  busy: boolean;
  onTakePhoto(): void;
  onCancel(): void;
  onThatsIt(): void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <BottomCard>
      <View style={styles.row}>
        <View style={styles.cameraBadge}>
          <Ionicons name="camera-outline" size={18} color={colors.green} />
        </View>
        <View style={styles.grow}>
          <Text style={styles.kicker}>{S.addMissing.kicker}</Text>
          <Text style={styles.title}>{mapped ? S.addMissing.isItThis(mapped.title) : S.addMissing.title}</Text>
          <Text style={styles.sub}>{mapped ? S.addMissing.alreadyHere(mapped.distance) : S.addMissing.body}</Text>
        </View>
      </View>
      <View style={styles.buttons}>
        {mapped ? (
          <>
            <SecondaryButton label={S.addMissing.thatsIt} onPress={onThatsIt} style={styles.flex} />
            <PrimaryButton label={S.addMissing.different} onPress={onTakePhoto} disabled={busy} style={styles.flex} />
          </>
        ) : (
          <>
            <SecondaryButton label={S.addMissing.cancel} onPress={onCancel} style={styles.flex} />
            <PrimaryButton label={S.addMissing.takePhoto} icon="camera-outline" onPress={onTakePhoto} disabled={busy} style={styles.flex} />
          </>
        )}
      </View>
    </BottomCard>
  );
}

function RoundButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress(): void }) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.roundButton, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={20} color={colors.ink} />
    </Pressable>
  );
}

// --- Your circles ---

export type CircleKind = 'cleared' | 'reach';

export function CirclesCard({ cleared, reach, onShow, onClose }: {
  cleared: { area: string; libraries: number } | null;
  reach: { area: string; libraries: number } | null;
  /** Tap a row to frame that circle on the map. */
  onShow?(kind: CircleKind): void;
  onClose(): void;
}) {
  const styles = useStyles();
  return (
    <BottomCard>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.kicker}>{S.visits.circles}</Text>
          {cleared && (
            <CircleRow
              kind="cleared"
              label={S.visits.explored}
              area={cleared.area}
              libraries={cleared.libraries}
              onPress={onShow && (() => onShow('cleared'))}
            />
          )}
          {reach && (
            <CircleRow
              kind="reach"
              label={S.visits.furthest}
              area={reach.area}
              libraries={reach.libraries}
              onPress={onShow && (() => onShow('reach'))}
            />
          )}
        </View>
        <CloseButton onPress={onClose} label="Hide circles" />
      </View>
    </BottomCard>
  );
}

/** One of "Your circles". With onPress it's a button (shows that circle on the map), with a chevron to say so. */
export function CircleRow({ kind, label, area, libraries, detail, onPress }: {
  kind: CircleKind;
  label: string;
  area: string;
  libraries: number;
  detail?: string;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  const accessibilityLabel = `${label} circle: ${area}, ${libraries} libraries. ${detail ?? ''}`;
  const content = (
    <>
      <View style={[styles.swatch, kind === 'cleared' ? styles.swatchCleared : styles.swatchReach]} />
      <View style={styles.grow}>
        <Text style={styles.circleLabel}>{label}</Text>
        <Text style={styles.circleDetail} numberOfLines={2}>{detail ?? S.visits.libraries(libraries)}</Text>
      </View>
      <Text style={styles.circleArea}>{area}</Text>
      {onPress && <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} />}
    </>
  );
  if (!onPress) {
    return <View style={styles.circleRow} accessible accessibilityLabel={accessibilityLabel}>{content}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={S.visits.showOnMap}
      style={({ pressed }) => [styles.circleRow, styles.circleRowTappable, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/** After picking a place in search: how many libraries are close by, and the nearest (tap to open it). */
export function SearchPlaceCard({ within, radiusLabel, nearest, onPress }: {
  within: number;
  radiusLabel: string;
  nearest: { title: string; distance: number } | null;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const title = within > 0 ? S.search.within(S.visits.libraries(within), radiusLabel) : S.search.noneWithin(radiusLabel);
  const sub = nearest ? S.search.nearest(nearest.title, formatDistance(nearest.distance)) : null;
  return (
    <BottomCard onPress={onPress} accessibilityLabel={sub ? `${title}. ${sub}` : title}>
      <Text style={styles.title}>{title}</Text>
      {sub && <Text style={styles.sub} numberOfLines={1}>{sub}</Text>}
    </BottomCard>
  );
}

// --- Hint card ---

export function HintCard({ title, body, actions, onDismiss }: {
  title?: string;
  body: React.ReactNode;
  actions?: { label: string; onPress: () => void; primary?: boolean }[];
  onDismiss?: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.card, styles.hint]} accessibilityRole="summary">
      <View style={styles.row}>
        <View style={styles.grow}>
          {title && <Text style={styles.hintTitle}>{title}</Text>}
          {typeof body === 'string' ? <Text style={styles.hintBody}>{body}</Text> : body}
        </View>
        {onDismiss && (
          <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Dismiss hint" hitSlop={10}>
            <Ionicons name="close" size={20} color="rgba(255,255,255,0.75)" />
          </Pressable>
        )}
      </View>
      {actions && (
        <View style={styles.buttons}>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={a.onPress}
              accessibilityRole="button"
              style={({ pressed }) => [styles.hintButton, a.primary && styles.hintButtonPrimary, pressed && styles.pressed]}
            >
              <Text style={[styles.hintButtonText, a.primary && styles.hintButtonTextPrimary]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

// --- Undo toast ---

export function UndoToast({ message, onUndo }: { message: string; onUndo(): void }) {
  const styles = useStyles();
  return (
    <View style={[styles.card, styles.toast]} accessibilityLiveRegion="polite">
      <Text style={styles.toastText}>{message}</Text>
      <Pressable onPress={onUndo} accessibilityRole="button" hitSlop={12}>
        <Text style={styles.toastAction}>Undo</Text>
      </Pressable>
    </View>
  );
}

const serif = Platform.select({ ios: 'Georgia', android: 'serif' });

const useStyles = makeStyles((colors) => StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...shadow,
  },
  pressed: {
    opacity: 0.85,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  flex: {
    flex: 1,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.link,
    marginBottom: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
    fontFamily: serif,
  },
  sub: {
    fontSize: 13,
    color: colors.inkSoft,
    marginTop: 1,
  },
  body: {
    fontSize: 14,
    color: colors.ink,
  },
  direction: {
    alignItems: 'center',
    gap: 4,
  },
  distance: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  arrowBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowBadgeMap: {
    backgroundColor: colors.greenTint,
  },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  buttons: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  primaryButton: {
    minHeight: TOUCH - 4,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryButtonDisabled: {
    backgroundColor: colors.line,
  },
  primaryButtonText: {
    color: colors.onGreen,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    minHeight: TOUCH - 4,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.greenTint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryButtonText: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  arrowBadgeLarge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickSummary: {
    textAlign: 'center',
    fontSize: 14,
    color: colors.inkSoft,
  },
  pickOptions: {
    marginTop: 10,
  },
  pickButtons: {
    marginTop: 10,
  },
  warning: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: colors.amberTint,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
  },
  warningText: {
    flex: 1,
    fontSize: 13.5,
    color: colors.ink,
  },
  cameraBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.greenTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundButton: {
    width: TOUCH - 4,
    height: TOUCH - 4,
    borderRadius: (TOUCH - 4) / 2,
    backgroundColor: colors.greenTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 5,
  },
  circleRowTappable: {
    minHeight: TOUCH,
  },
  swatch: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.green,
  },
  swatchCleared: {
    backgroundColor: 'rgba(31, 143, 58, 0.22)',
  },
  swatchReach: {
    borderStyle: 'dashed',
  },
  circleLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  circleDetail: {
    fontSize: 12.5,
    color: colors.inkSoft,
  },
  circleArea: {
    fontSize: 18,
    fontFamily: serif,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  hint: {
    backgroundColor: colors.hint,
  },
  hintTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  hintBody: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 14,
    lineHeight: 20,
  },
  hintButton: {
    flex: 1,
    minHeight: TOUCH - 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintButtonPrimary: {
    backgroundColor: '#fff',
    borderColor: '#fff',
  },
  hintButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 15,
  },
  hintButtonTextPrimary: {
    color: colors.hint,
  },
  toast: {
    backgroundColor: colors.toast,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  toastText: {
    color: '#fff',
    fontSize: 15,
  },
  toastAction: {
    color: colors.toastAction,
    fontWeight: '700',
    fontSize: 15,
  },
}));
