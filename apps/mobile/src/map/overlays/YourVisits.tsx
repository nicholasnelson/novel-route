import React from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import FloatingPanel from './FloatingPanel';
import { CircleKind, CircleRow, MarkerIcon } from './cards';
import { Freshness } from '../../types';
import { describeStreak, Streak, streakNote } from '../../store/stats';
import { relativeDay } from '../../store/freshness';
import { TOUCH, makeStyles, usePalette } from '../../ui/theme';
import { S } from '../../ui/strings';
import { PRIVACY_POLICY_URL } from './MapKey';

export type CircleStat = { area: string; libraries: number };
export type RecentVisit = { id: string; libraryId: string; title: string; visitedAt: number; freshness: Freshness };

type Props = {
  visible: boolean;
  streak: Streak | null;
  libraries: number;
  visits: number;
  thisMonth: number;
  cleared: CircleStat | null;
  reach: CircleStat | null;
  recent: RecentVisit[];
  now: number;
  /** Shared visits ("Share what I find"). */
  sharing: boolean;
  onSharingChange(on: boolean): void;
  /** Usage statistics ("Help improve Novel Route"). */
  analytics: boolean;
  onAnalyticsChange(on: boolean): void;
  /** Show your circles on the map, framed on one of them when given (tapping its row) or on both. */
  onShowCircles(focus?: CircleKind): void;
  onOpenLibrary(id: string): void;
  onClose(): void;
};

/** "Your visits": weekly streak, totals, your circles and recent visits (docs/ux.md). */
export default function YourVisits(props: Props) {
  return (
    <FloatingPanel visible={props.visible} onClose={props.onClose}>
      {props.visible && <VisitsContent {...props} />}
    </FloatingPanel>
  );
}

function VisitsContent({ streak, libraries, visits, thisMonth, cleared, reach, recent, now, sharing, onSharingChange, analytics, onAnalyticsChange, onShowCircles, onOpenLibrary, onClose }: Props) {
  const styles = useStyles();
  const colors = usePalette();
  const streakTitle = streak ? describeStreak(streak) : null;
  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <Text style={styles.heading} accessibilityRole="header">{S.visits.title}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.round}>
          <Ionicons name="close" size={22} color={colors.ink} />
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {streak && (
          <View style={styles.streak} accessible accessibilityLabel={`${streakTitle ?? S.visits.noStreak}. ${streakNote(streak)}`}>
            <View style={styles.streakTitleRow}>
              <Ionicons name="flame" size={26} color="#ffb44a" />
              <Text style={styles.streakTitle}>{streakTitle ?? S.visits.noStreak}</Text>
            </View>
            <Text style={styles.streakNote}>{streakNote(streak)}</Text>
            <View style={styles.weeks}>
              {streak.recentWeeks.map((visited, i) => (
                <View
                  key={i}
                  style={[styles.week, visited && styles.weekVisited, i === streak.recentWeeks.length - 1 && styles.weekNow]}
                />
              ))}
            </View>
            <View style={styles.weekLabels}>
              <Text style={styles.weekLabel}>{streak.recentWeeks.length} weeks ago</Text>
              <Text style={styles.weekLabel}>This week</Text>
            </View>
          </View>
        )}

        <View style={styles.stats}>
          <Stat value={libraries} label={libraries === 1 ? 'library' : 'libraries'} />
          <Stat value={visits} label={visits === 1 ? 'visit' : 'visits'} />
          <Stat value={thisMonth} label="this month" />
        </View>

        {(cleared || reach) && (
          <>
            <Text style={styles.section}>{S.visits.circles}</Text>
            <View style={styles.circles}>
              {cleared && (
                <CircleRow
                  kind="cleared"
                  label={S.visits.explored}
                  area={cleared.area}
                  libraries={cleared.libraries}
                  detail={S.visits.exploredDetail(S.visits.libraries(cleared.libraries))}
                  onPress={() => onShowCircles('cleared')}
                />
              )}
              {reach && (
                <CircleRow
                  kind="reach"
                  label={S.visits.furthest}
                  area={reach.area}
                  libraries={reach.libraries}
                  detail={S.visits.furthestDetail(reach.libraries)}
                  onPress={() => onShowCircles('reach')}
                />
              )}
              {!reach && <Text style={styles.circleNote}>{S.visits.secondForFurthest}</Text>}
              <Pressable onPress={() => onShowCircles()} accessibilityRole="button" hitSlop={8} style={styles.link}>
                <Ionicons name="map-outline" size={16} color={colors.green} />
                <Text style={styles.linkText}>{S.visits.showOnMap}</Text>
              </Pressable>
            </View>
          </>
        )}

        {recent.length > 0 ? (
          <>
            <Text style={styles.section}>{S.visits.recent}</Text>
            {recent.map((r) => (
              <Pressable
                key={r.id}
                onPress={() => onOpenLibrary(r.libraryId)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.recent, pressed && styles.pressed]}
              >
                <MarkerIcon freshness={r.freshness} size={22} />
                <View style={styles.grow}>
                  <Text style={styles.recentTitle} numberOfLines={2}>{r.title}</Text>
                  <Text style={styles.recentSub}>
                    {new Date(r.visitedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {relativeDay(r.visitedAt, now)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </>
        ) : (
          <Text style={styles.empty}>{S.visits.empty}</Text>
        )}

        <Text style={styles.section}>{S.sharing.section}</Text>
        <Pressable
          onPress={() => onSharingChange(!sharing)}
          accessibilityRole="switch"
          accessibilityState={{ checked: sharing }}
          style={styles.switchRow}
        >
          <View style={styles.grow}>
            <Text style={styles.switchLabel}>{S.sharing.switchLabel}</Text>
            <Text style={styles.switchNote}>{S.sharing.switchNote}</Text>
          </View>
          <Switch
            value={sharing}
            onValueChange={onSharingChange}
            trackColor={{ true: colors.green, false: colors.line }}
            thumbColor="#ffffff"
            importantForAccessibility="no-hide-descendants"
          />
        </Pressable>
        <Pressable
          onPress={() => onAnalyticsChange(!analytics)}
          accessibilityRole="switch"
          accessibilityState={{ checked: analytics }}
          style={[styles.switchRow, styles.switchRowNext]}
        >
          <View style={styles.grow}>
            <Text style={styles.switchLabel}>{S.analytics.switchLabel}</Text>
            <Text style={styles.switchNote}>
              {S.analytics.switchNote}{' '}
              <Text style={styles.policyLink} onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}>{S.analytics.privacy}</Text>
            </Text>
          </View>
          <Switch
            value={analytics}
            onValueChange={onAnalyticsChange}
            trackColor={{ true: colors.green, false: colors.line }}
            thumbColor="#ffffff"
            importantForAccessibility="no-hide-descendants"
          />
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const serif = Platform.select({ ios: 'Georgia', android: 'serif' });

const useStyles = makeStyles((colors) => StyleSheet.create({
  fill: {
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  heading: {
    fontSize: 22,
    fontWeight: '700',
    fontFamily: serif,
    color: colors.ink,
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
  scroll: {
    flexGrow: 0,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
  },
  streak: {
    backgroundColor: colors.hint,
    borderRadius: 18,
    padding: 14,
  },
  streakTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  streakTitle: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '700',
    fontFamily: serif,
  },
  streakNote: {
    color: '#cfe3d4',
    fontSize: 13,
    marginTop: 2,
  },
  weeks: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 12,
  },
  week: {
    flex: 1,
    height: 18,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  weekVisited: {
    backgroundColor: colors.toastAction,
  },
  weekNow: {
    borderWidth: 2,
    borderColor: '#fff',
  },
  weekLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  weekLabel: {
    color: '#cfe3d4',
    fontSize: 11,
  },
  stats: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  stat: {
    flex: 1,
    backgroundColor: colors.muted,
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 22,
    fontFamily: serif,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 12,
    color: colors.inkSoft,
  },
  section: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.inkSoft,
    marginTop: 20,
    marginBottom: 6,
  },
  circles: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  circleNote: {
    fontSize: 12.5,
    color: colors.inkSoft,
    paddingVertical: 4,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: TOUCH - 8,
  },
  linkText: {
    color: colors.link,
    fontWeight: '600',
  },
  recent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: TOUCH + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: {
    opacity: 0.7,
  },
  grow: {
    flex: 1,
    minWidth: 0,
  },
  recentTitle: {
    fontSize: 15,
    color: colors.ink,
  },
  recentSub: {
    fontSize: 12.5,
    color: colors.inkSoft,
  },
  empty: {
    color: colors.inkSoft,
    textAlign: 'center',
    marginTop: 20,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TOUCH,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  switchRowNext: {
    marginTop: 8,
  },
  policyLink: {
    color: colors.link,
    fontWeight: '600',
  },
  switchLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  switchNote: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
    marginTop: 2,
  },
}));
