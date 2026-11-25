import React from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import FloatingPanel from './FloatingPanel';
import { MarkerIcon } from './cards';
import { sendFeedback } from '../../feedback';
import { FRESHNESS_LABELS } from '../../store/freshness';
import { Freshness } from '../../types';
import { makeStyles, usePalette } from '../../ui/theme';
import { S } from '../../ui/strings';

const STATES: Freshness[] = ['never', 'fresh', 'recent', 'old'];

export const PRIVACY_POLICY_URL = 'https://novelroute.app/privacy';
export const REGISTER_LIBRARY_URL = 'https://streetlibrary.org.au/';

/** Map legend plus a few lines on what the app does. */
export default function MapKey({ visible, onClose, onAddMissing }: { visible: boolean; onClose(): void; onAddMissing(): void }) {
  const styles = useStyles();
  const colors = usePalette();
  return (
    <FloatingPanel visible={visible} onClose={onClose}>
      <View style={styles.header}>
        <Text style={styles.title}>Map key</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={styles.close}>
          <Ionicons name="close" size={22} color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {STATES.map((state) => (
          <View key={state} style={styles.row}>
            <MarkerIcon freshness={state} size={36} />
            <Text style={styles.label}>{FRESHNESS_LABELS[state]}</Text>
          </View>
        ))}
        <View style={styles.row}>
          <View style={styles.clusterGroup}>
            <View style={[styles.cluster, { borderColor: colors.amber }]}><Text style={styles.clusterText}>12</Text></View>
            <View style={[styles.cluster, { borderColor: colors.green }]}><Text style={styles.clusterText}>4</Text></View>
          </View>
          <Text style={styles.label}>Groups of libraries. Amber means at least one you haven&apos;t visited. Tap to zoom in.</Text>
        </View>

        <Text style={styles.heading}>Using Novel Route</Text>
        <Text style={styles.paragraph}>• Tap a library for directions or to mark a visit.</Text>
        <Text style={styles.paragraph}>
          • The bottom card points to the nearest library to visit. A solid arrow follows the way you&apos;re
          facing; a pale one follows the map (north up).
        </Text>
        <Text style={styles.paragraph}>• When you&apos;re standing at one, mark your visit in one tap.</Text>
        <Text style={styles.paragraph}>
          • The ••• button at the top has libraries nearby, walks you can plan and your visits.
        </Text>
        <Text style={styles.paragraph}>
          • On a walk, the arrow follows the footpaths to the next library. Distances marked &quot;in a straight line&quot; are
          shorter than the walk.
        </Text>
        <Text style={styles.paragraph}>• Your visit history stays on this phone.</Text>

        <Text style={styles.heading}>What do you think?</Text>
        <Text style={styles.paragraph}>
          Something not working, or an idea to make it better? Every note gets read.
        </Text>
        <Pressable style={styles.feedback} onPress={sendFeedback} accessibilityRole="button">
          <Ionicons name="mail-outline" size={18} color={colors.green} />
          <Text style={styles.feedbackText}>Send feedback</Text>
        </Pressable>
        <Text style={[styles.paragraph, styles.spaced]}>Found a street library that isn&apos;t on the map?</Text>
        <Pressable style={styles.feedback} onPress={onAddMissing} accessibilityRole="button">
          <Ionicons name="camera-outline" size={18} color={colors.green} />
          <Text style={styles.feedbackText}>{S.menu.addMissing}</Text>
        </Pressable>

        <Text style={styles.heading}>About</Text>
        <Text style={styles.paragraph}>
          Library locations come from Street Library Australia; Novel Route isn&apos;t affiliated with them. Look
          after a library that isn&apos;t on the map?{' '}
          <Text style={styles.link} onPress={() => Linking.openURL(REGISTER_LIBRARY_URL).catch(() => {})}>Register it with them</Text>.
        </Text>
        <Text style={[styles.paragraph, styles.link]} onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}>
          Privacy policy
        </Text>
      </ScrollView>
    </FloatingPanel>
  );
}

const serif = Platform.select({ ios: 'Georgia', android: 'serif' });

const useStyles = makeStyles((colors) => StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 6,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    fontFamily: serif,
    color: colors.ink,
  },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.greenTint,
  },
  scroll: {
    flexGrow: 0,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 28,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 8,
  },
  label: {
    flex: 1,
    fontSize: 15,
    color: colors.ink,
  },
  clusterGroup: {
    width: 36,
    alignItems: 'center',
    gap: 4,
  },
  cluster: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 3,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clusterText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.ink,
  },
  feedback: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    marginTop: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.greenTint,
  },
  feedbackText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.link,
  },
  heading: {
    fontSize: 17,
    fontWeight: '700',
    fontFamily: serif,
    color: colors.ink,
    marginTop: 20,
    marginBottom: 6,
  },
  paragraph: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink,
    marginBottom: 6,
  },
  spaced: {
    marginTop: 14,
  },
  link: {
    color: colors.link,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
}));
