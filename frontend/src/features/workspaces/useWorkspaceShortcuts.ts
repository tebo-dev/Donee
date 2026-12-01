import { useEffect, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';

export function useWorkspaceShortcuts({
  listRef,
  searchRef,
  onCreate,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  searchRef: RefObject<HTMLInputElement | null>;
  onCreate: (trigger?: HTMLElement) => void;
}) {
  const { pathname } = useLocation();
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (
        pathname !== '/workspaces' ||
        window.location.pathname !== pathname ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.shiftKey && event.key !== '/') ||
        event.isComposing ||
        document.querySelector(
          'dialog[open], [role="dialog"][aria-modal="true"]',
        )
      )
        return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const links = [
        ...(listRef.current?.querySelectorAll<HTMLAnchorElement>(
          '[data-workspace-link]',
        ) || []),
      ];
      if (
        target === searchRef.current &&
        ['Escape', 'ArrowDown'].includes(event.key)
      ) {
        event.preventDefault();
        (
          links[0] || document.querySelector<HTMLElement>('#main-content')
        )?.focus();
        return;
      }
      if (
        target.isContentEditable ||
        target.closest(
          'input, textarea, select, [role="textbox"], [role="combobox"]',
        )
      )
        return;
      const navigation = [
        'j',
        'k',
        'ArrowDown',
        'ArrowUp',
        'Home',
        'End',
      ].includes(event.key);
      if (event.repeat && !navigation) return;
      if (event.key === '/' && searchRef.current) {
        event.preventDefault();
        searchRef.current.focus();
        return;
      }
      if (event.key === 'a') {
        event.preventDefault();
        onCreate(target);
        return;
      }
      const index = links.findIndex(
        (link) => link === target.closest('[data-workspace-link]'),
      );
      if (navigation && links.length) {
        event.preventDefault();
        const backwards = ['k', 'ArrowUp', 'End'].includes(event.key);
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? links.length - 1
              : index < 0
                ? backwards
                  ? links.length - 1
                  : 0
                : Math.max(
                    0,
                    Math.min(links.length - 1, index + (backwards ? -1 : 1)),
                  );
        links[next]?.focus();
      }
      if (event.key === 'l' && index >= 0) {
        event.preventDefault();
        links[index]?.click();
      }
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [pathname, listRef, searchRef, onCreate]);
}
