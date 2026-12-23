import { useEffect, useReducer, useRef } from 'react';
import { playChime, prepareChime } from './chime';
import { initialTimer, timerReducer } from './timer';

export function usePomodoroTimer(userId?: string) {
  const [state, dispatch] = useReducer(timerReducer, undefined, () =>
    initialTimer(),
  );
  const audio = useRef<AudioContext | null>(null);
  function start() {
    audio.current = prepareChime(audio.current);
    dispatch({ type: 'start', now: Date.now() });
  }
  useEffect(() => {
    return () => {
      void audio.current?.close();
      audio.current = null;
    };
  }, [userId]);

  useEffect(() => {
    if (state.announcement && audio.current)
      playChime(audio.current, state.phase);
  }, [state.announcement, state.phase]);

  useEffect(() => {
    if (state.deadline === null) return;
    const tick = () => dispatch({ type: 'tick', now: Date.now() });
    const interval = window.setInterval(tick, 250);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [state.deadline]);
  return { state, dispatch, start };
}
