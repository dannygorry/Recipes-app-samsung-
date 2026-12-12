// Which screen is showing. The app keeps one screen at a time; Android's back button returns to the list.
import { useEffect } from 'react';
import { BackHandler } from 'react-native';

export type Screen =
  | { name: 'list' }
  | { name: 'recipe'; id: string }
  | { name: 'settings' }
  | { name: 'shopping' }
  | { name: 'cook'; id: string }
  | { name: 'edit'; id: string }
  | { name: 'instagram'; back: Screen };

export function useBackButton(screen: Screen, setScreen: (s: Screen) => void): void {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Cook mode and the editor ask first, themselves.
      if (screen.name === 'list' || screen.name === 'cook' || screen.name === 'edit') return false;
      setScreen(screen.name === 'instagram' ? screen.back : { name: 'list' });
      return true;
    });
    return () => sub.remove();
  }, [screen, setScreen]);
}
