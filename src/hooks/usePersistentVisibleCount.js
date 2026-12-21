import { useEffect, useRef, useState } from 'react';

export default function usePersistentVisibleCount(key, pageSize, resetKey = '') {
  const [visibleCount, setVisibleCount] = useState(() => {
    const saved = window.history.state?.[key];
    return Number.isInteger(saved) && saved >= pageSize ? saved : pageSize;
  });
  const previousResetKey = useRef(resetKey);

  useEffect(() => {
    if (previousResetKey.current === resetKey) return;
    previousResetKey.current = resetKey;
    setVisibleCount(pageSize);
  }, [pageSize, resetKey]);

  useEffect(() => {
    const state = window.history.state || {};
    if (state[key] === visibleCount) return;
    window.history.replaceState({ ...state, [key]: visibleCount }, '');
  }, [key, visibleCount]);

  return [visibleCount, setVisibleCount];
}
