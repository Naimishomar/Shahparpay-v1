import React from 'react';
import { Pressable, Text, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { colors, radius, space, themed, type as t } from '@/theme/colors';

export const AdminFilterButton: React.FC<{
  onPress: () => void;
  count?: number;
  label?: string;
}> = ({ onPress, count = 0, label = 'Filters' }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}${count ? `, ${count} active` : ''}`} style={({ pressed }) => [styles.trigger, pressed && { opacity: 0.7 }]}>
    <MaterialCommunityIcons name="tune-variant" size={18} color={count ? colors.primary : colors.foreground} />
    <Text style={[styles.triggerText, count > 0 && styles.triggerTextActive]}>{label}</Text>
    {count > 0 && <View style={styles.count}><Text style={styles.countText}>{count}</Text></View>}
  </Pressable>
);

export const AdminFilterSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  title: string;
  onApply: () => void;
  onReset?: () => void;
  children: React.ReactNode;
}> = ({ visible, onClose, title, onApply, onReset, children }) => (
  <Sheet
    visible={visible}
    onClose={onClose}
    title={title}
    subtitle="Choose options, then apply them to the list."
    icon="tune-variant"
    footer={(
      <View style={styles.footer}>
        {!!onReset && <Button variant="outline" onPress={onReset} style={{ flex: 1 }}>Reset</Button>}
        <Button icon="check" onPress={onApply} style={{ flex: 1 }}>Apply filters</Button>
      </View>
    )}
  >
    <View style={styles.content}>{children}</View>
  </Sheet>
);

const styles = themed((c) => ({
  trigger: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.card },
  triggerText: { color: c.foreground, fontSize: t.small, fontWeight: '600' },
  triggerTextActive: { color: c.primary },
  count: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSubtle },
  countText: { color: c.primary, fontSize: 11, fontWeight: '700' },
  footer: { flexDirection: 'row', gap: space.sm },
  content: { gap: space.lg },
}));
