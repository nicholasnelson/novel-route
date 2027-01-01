import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { radius, shadow, TOUCH, makeStyles, usePalette } from '../../ui/theme';
import { S } from '../../ui/strings';

export type StatusPillKind = 'loading' | 'error' | 'zoom-in' | 'not-loaded' | 'location-off' | 'picking';

/** Small status message under the status bar. `onAction` retries, fixes location, or opens the link. */
export function StatusPill({ kind, onAction }: { kind: StatusPillKind; onAction(): void }) {
  const styles = useStyles();
  switch (kind) {
    case 'loading':
      return (
        <View style={styles.pill} pointerEvents="none" accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color="#fff" />
          <Text style={styles.text}>Updating libraries…</Text>
        </View>
      );
    case 'error':
      return (
        <Pressable style={[styles.pill, styles.pillError]} onPress={onAction} accessibilityRole="button">
          <Text style={styles.text}>Couldn&apos;t update libraries</Text>
          <Text style={styles.action}>Retry</Text>
        </Pressable>
      );
    case 'zoom-in':
      return (
        <Pressable style={styles.pill} onPress={onAction} accessibilityRole="button">
          <Ionicons name="search" size={14} color="#fff" />
          <Text style={styles.text}>Zoom in to load libraries here</Text>
          <Text style={styles.action}>Zoom in</Text>
        </Pressable>
      );
    case 'not-loaded':
      return (
        <Pressable style={styles.pill} onPress={onAction} accessibilityRole="button">
          <Text style={styles.text}>Some areas haven&apos;t loaded yet</Text>
          <Text style={styles.action}>Try again</Text>
        </Pressable>
      );
    case 'picking':
      return (
        <View style={styles.pill} accessibilityLiveRegion="polite">
          <Ionicons name="hand-left-outline" size={14} color="#fff" />
          <Text style={styles.text}>{S.planner.tapToAdd}</Text>
        </View>
      );
    case 'location-off':
      return (
        <Pressable style={styles.pill} onPress={onAction} accessibilityRole="button">
          <Ionicons name="location-outline" size={14} color="#fff" />
          <Text style={styles.text}>Location is off</Text>
          <Text style={styles.action}>Turn on</Text>
        </Pressable>
      );
  }
}

/**
 * The map's menu (docs/ux.md "Menu"): one round button that opens a column of pills, short words
 * with the icons on the right so they line up under the button. `highlight` rings the button while
 * the menu hint points at it.
 */
export function MapMenu({ open, highlight, onToggle, onNearby, onPlanWalk, onMyVisits, onAddMissing, onShareApp, onHelp }: {
  open: boolean;
  highlight?: boolean;
  onToggle(): void;
  onNearby(): void;
  onPlanWalk(): void;
  onMyVisits(): void;
  onAddMissing(): void;
  onShareApp(): void;
  onHelp(): void;
}) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <View style={styles.menu}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={open ? S.menu.close : S.menu.open}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.fab, highlight && !open && styles.fabHighlight, pressed && styles.pressed]}
      >
        <Ionicons name={open ? 'close' : 'ellipsis-horizontal'} size={22} color={colors.ink} />
      </Pressable>
      {open && (
        <>
          <MenuPill label={S.menu.nearby} icon="list" onPress={onNearby} />
          <MenuPill label={S.menu.planWalk} icon="git-network-outline" onPress={onPlanWalk} />
          <MenuPill label={S.menu.myVisits} icon="journal-outline" onPress={onMyVisits} />
          <MenuPill label={S.menu.addMissing} icon="camera-outline" onPress={onAddMissing} />
          <MenuPill label={S.menu.shareApp} icon="share-social-outline" onPress={onShareApp} />
          <Pressable
            onPress={onHelp}
            accessibilityRole="button"
            accessibilityLabel={S.menu.help}
            style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
          >
            <Ionicons name="help" size={22} color={colors.ink} />
          </Pressable>
        </>
      )}
    </View>
  );
}

function MenuPill({ label, icon, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress(): void }) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.menuPill, pressed && styles.pressed]}>
      <Text style={styles.menuText}>{label}</Text>
      <Ionicons name={icon} size={19} color={colors.ink} />
    </Pressable>
  );
}

/** Shown only when the map isn't centred on you; moves it back. */
export function CentreOnMe({ onPress }: { onPress(): void }) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.menuPill, pressed && styles.pressed]}>
      <Text style={styles.menuText}>{S.menu.centreOnMe}</Text>
      <Ionicons name="navigate" size={19} color={colors.blue} />
    </Pressable>
  );
}

/** The place picked in search, at the top of the map; ✕ removes its pin (docs/ux.md "Search"). */
export function SearchChip({ label, onClear }: { label: string; onClear(): void }) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <View style={styles.chip}>
      <Ionicons name="location" size={18} color={colors.blue} />
      <Text style={styles.chipText} numberOfLines={1}>{label}</Text>
      <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel={S.search.removePin} hitSlop={10} style={styles.chipClose}>
        <Ionicons name="close" size={16} color={colors.inkSoft} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  chip: {
    minHeight: TOUCH - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    ...shadow,
  },
  chipText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  chipClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'center',
    maxWidth: '86%',
    backgroundColor: 'rgba(29, 39, 33, 0.86)',
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  pillError: {
    backgroundColor: 'rgba(160, 35, 24, 0.92)',
  },
  text: {
    color: '#fff',
    fontSize: 13,
    flexShrink: 1,
  },
  action: {
    color: colors.toastAction,
    fontWeight: '700',
    fontSize: 13,
  },
  menu: {
    gap: 10,
    alignItems: 'flex-end',
  },
  menuPill: {
    minHeight: TOUCH - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    // Puts each icon's centre under the menu button's.
    paddingRight: (TOUCH - 19) / 2,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    ...shadow,
  },
  menuText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  fab: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  fabHighlight: {
    borderWidth: 3,
    borderColor: colors.green,
  },
  pressed: {
    opacity: 0.8,
  },
}));
