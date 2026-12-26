import { useCallback, useRef, useState } from 'react';

const MAX_HISTORY = 30;

export function useProjectHistory<T>(initialValue: T) {
  const [state, setState] = useState<T>(initialValue);
  const pastRef = useRef<T[]>([]);
  const futureRef = useRef<T[]>([]);
  const [, forceTick] = useState(0);

  const set = useCallback((next: T | ((prev: T) => T), recordHistory = true) => {
    setState((prev) => {
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      if (recordHistory && prev !== null && resolved !== prev) {
        pastRef.current.push(prev);
        if (pastRef.current.length > MAX_HISTORY) {
          pastRef.current.shift();
        }
        futureRef.current = [];
        forceTick((n) => n + 1);
      }
      return resolved;
    });
  }, []);

  const reset = useCallback((value: T) => {
    pastRef.current = [];
    futureRef.current = [];
    setState(value);
    forceTick((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    if (pastRef.current.length === 0) return;
    setState((current) => {
      const previous = pastRef.current.pop();
      if (previous === undefined) return current;
      futureRef.current.push(current);
      forceTick((n) => n + 1);
      return previous;
    });
  }, []);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return;
    setState((current) => {
      const next = futureRef.current.pop();
      if (next === undefined) return current;
      pastRef.current.push(current);
      forceTick((n) => n + 1);
      return next;
    });
  }, []);

  return {
    state,
    set,
    reset,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
  };
}
