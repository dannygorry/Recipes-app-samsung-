// Catches a screen that crashes while drawing (e.g. a recipe in an unexpected shape), so the app shows a way
// back instead of a blank screen. Saved recipes are untouched.
import { Component, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { Body, Button, Display, Icon } from './ui';

type Props = { children: ReactNode; onReset: () => void };

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Screen crashed', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Crashed
        onBack={() => {
          this.setState({ failed: false });
          this.props.onReset();
        }}
      />
    );
  }
}

function Crashed({ onBack }: { onBack: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: 32, paddingTop: insets.top }}
    >
      <Icon name="alert-circle-outline" size={36} />
      <Display size={32} style={{ textAlign: 'center', marginTop: 12 }}>
        Something went wrong
      </Display>
      <Body muted style={{ textAlign: 'center', marginTop: 8, marginBottom: 24 }}>
        This screen couldn&apos;t be shown. Your recipes are safe.
      </Body>
      <Button title="Back to recipes" icon="arrow-back" onPress={onBack} />
    </View>
  );
}
