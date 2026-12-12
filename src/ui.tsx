// Shared building blocks for the sporty, neutral look.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { fonts, radius, useTheme } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function tap() {
  Haptics.selectionAsync().catch(() => {});
}

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: string }) {
  const { c } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? c.text} />;
}

// Big italic condensed headline, always uppercase. Already large, so it grows less with the phone's text size,
// keeping long titles on screen.
export function Display({ size = 40, style, children, ...rest }: TextProps & { size?: number }) {
  const { c } = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={size >= 30 ? 1.3 : 1.6}
      {...rest}
      style={[
        { fontFamily: fonts.display, fontSize: size, lineHeight: size * 0.95, color: c.text, textTransform: 'uppercase' },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

// Small tracked uppercase label.
export function Label({ style, muted, children, ...rest }: TextProps & { muted?: boolean }) {
  const { c } = useTheme();
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: fonts.label,
          fontSize: 14,
          letterSpacing: 1.4,
          textTransform: 'uppercase',
          color: muted ? c.textMuted : c.text,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Body({ style, muted, children, ...rest }: TextProps & { muted?: boolean }) {
  const { c } = useTheme();
  return (
    <Text
      {...rest}
      style={[{ fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: muted ? c.textMuted : c.text }, style]}
    >
      {children}
    </Text>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'outline' | 'danger';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ title, onPress, icon, variant = 'primary', disabled, style }: ButtonProps) {
  const { c } = useTheme();
  const bg = variant === 'primary' ? c.inverse : 'transparent';
  const fg = variant === 'primary' ? c.onInverse : variant === 'danger' ? c.danger : c.text;
  const border = variant === 'primary' ? c.inverse : variant === 'danger' ? c.danger : c.border;
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={18} color={fg} />}
      <Label style={{ color: fg, fontSize: 16 }}>{title}</Label>
    </Pressable>
  );
}

// Round icon button. `onImage` gives it a dark glass look for use over photos.
export function IconButton({
  name,
  onPress,
  onImage,
  label,
  style,
}: {
  name: IconName;
  onPress: () => void;
  onImage?: boolean;
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.iconButton,
        onImage
          ? { backgroundColor: 'rgba(0,0,0,0.45)' }
          : { backgroundColor: c.surface, borderColor: c.border, borderWidth: StyleSheet.hairlineWidth },
        { opacity: pressed ? 0.7 : 1 },
        style,
      ]}
    >
      <Ionicons name={name} size={22} color={onImage ? '#fff' : c.text} />
    </Pressable>
  );
}

export function Chip({ title, selected, onPress }: { title: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="togglebutton"
      accessibilityLabel={title}
      accessibilityState={{ selected }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[
        styles.chip,
        selected ? { backgroundColor: c.inverse, borderColor: c.inverse } : { borderColor: c.border },
      ]}
    >
      <Label style={{ color: selected ? c.onInverse : c.textMuted }}>{title}</Label>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }, style]}>{children}</View>;
}

// Thumbnail with a neutral placeholder when there's no image.
// Links to the post's own thumbnail stop working after a while; then the placeholder shows instead.
export function Thumb({ uri, style, iconSize = 40 }: { uri?: string; style?: StyleProp<ViewStyle>; iconSize?: number }) {
  const { c } = useTheme();
  const [failed, setFailed] = useState<string | null>(null); // the uri that didn't load
  return (
    <View style={[{ backgroundColor: c.surfaceAlt, overflow: 'hidden' }, style]}>
      {uri && failed !== uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(uri)} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Ionicons name="restaurant-outline" size={iconSize} color={c.textFaint} />
        </View>
      )}
    </View>
  );
}

// Dark fade so white text stays readable over any photo.
export function Shade({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <LinearGradient
      colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.85)']}
      locations={[0, 0.45, 1]}
      style={[StyleSheet.absoluteFill, style]}
      pointerEvents="none"
    />
  );
}

export function Spinner({ color }: { color?: string }) {
  const { c } = useTheme();
  return <ActivityIndicator color={color ?? c.text} />;
}

export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={[styles.sectionHeader, { borderBottomColor: c.text }]}>
      <Display size={28}>{title}</Display>
      {typeof right === 'string' ? <Label muted>{right}</Label> : right}
    </View>
  );
}

export const textOnImage: TextStyle = { color: '#fff' };

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: 22,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chip: { borderWidth: 1.5, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 7 },
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  center: { alignItems: 'center', justifyContent: 'center' },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderBottomWidth: 2,
    paddingBottom: 8,
    marginTop: 36,
    marginBottom: 6,
  },
});
