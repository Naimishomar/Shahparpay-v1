import { useState, useEffect, useRef } from 'react';
import { AppState, AppStateStatus, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export function useAppState() {
  const [appState, setAppState] = useState(AppState.currentState);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  return appState;
}

export function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debouncedValue;
}

export function useInterval(callback: () => void, delay: number | null) {
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (delay === null) return;
    const id = setInterval(() => savedCallback.current(), delay);
    return () => clearInterval(id);
  }, [delay]);
}

export function usePrevious<T>(value: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref.current;
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    // For React Native, we can't use window.matchMedia
    // This is a placeholder for web compatibility
    setMatches(false);
  }, [query]);

  return matches;
}
export { useResponsive } from './useResponsive';
export { useAsync, useAction } from './useAsync';
export { useKycCallback } from './useKycCallback';
export { useLocationReady } from './useLocationReady';

/**
 * Safe-area insets for a full-screen `<Modal statusBarTranslucent>`. On Android
 * the modal is a separate window drawn under the status bar, where the
 * provider's top inset reads 0 — so the status bar height is taken directly.
 */
export function useModalInsets() {
  const insets = useSafeAreaInsets();
  return { ...insets, top: Math.max(insets.top, StatusBar.currentHeight ?? 0) };
}
