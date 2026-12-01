import { useEffect, useRef, useState } from 'react';
import { Palette } from '@phosphor-icons/react/dist/csr/Palette';
import { X } from '@phosphor-icons/react/dist/csr/X';
import { Link } from 'react-router-dom';
import { AmbientBackground } from './AmbientBackground';

const themes = ['koi', 'abyss', 'firefly', 'sky'] as const;
const themeNames = {
  koi: 'Koi Garden',
  abyss: 'Abyss',
  firefly: 'Firefly Terminal',
  sky: 'Paper Sky',
};
const legacyThemes: Record<string, string> = {
  matrix: 'koi',
  terminal: 'firefly',
  dracula: 'abyss',
  akira: 'sky',
};
const fonts = ['plex', 'fira'] as const;
const key = 'donee-appearance';
function read() {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}') as Record<
      string,
      unknown
    >;
    const storedTheme =
      typeof value.theme === 'string'
        ? legacyThemes[value.theme] || value.theme
        : '';
    return {
      paused: value.paused === true,
      theme: themes.find((theme) => theme === storedTheme) || 'koi',
      font: fonts.find((font) => font === value.font) || 'plex',
      remember: themes.some((theme) => theme === storedTheme),
    };
  } catch {
    return {
      theme: 'koi' as const,
      font: 'plex' as const,
      remember: false,
      paused: false,
    };
  }
}

export function Appearance() {
  const [value, setValue] = useState(read);
  const [saved, setSaved] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === key || event.key === null) {
        // Respect another tab clearing the saved preference without changing this tab's theme.
        if (event.newValue === null)
          setValue((current) => ({ ...current, remember: false }));
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = value.theme;
    document.documentElement.dataset.font = value.font;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        getComputedStyle(document.documentElement)
          .getPropertyValue('--color-bg')
          .trim(),
      );
  }, [value]);
  function update(next: typeof value) {
    setValue(next);
    try {
      if (next.remember)
        localStorage.setItem(
          key,
          JSON.stringify({
            theme: next.theme,
            font: next.font,
            paused: next.paused,
          }),
        );
      else localStorage.removeItem(key);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }
  return (
    <>
      <AmbientBackground theme={value.theme} paused={value.paused} />
      <button
        ref={trigger}
        type="button"
        className="appearance-trigger"
        aria-label="Appearance"
        title="Appearance"
        onClick={() => dialog.current?.showModal()}
      >
        <Palette size={20} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        className="appearance-dialog"
        aria-labelledby="appearance-title"
        onClose={() => trigger.current?.focus()}
        onClick={(event) => {
          if (event.target === dialog.current) {
            const bounds = dialog.current.getBoundingClientRect();
            if (
              event.clientX < bounds.left ||
              event.clientX > bounds.right ||
              event.clientY < bounds.top ||
              event.clientY > bounds.bottom
            )
              dialog.current.close();
          }
        }}
      >
        <div className="appearance-heading">
          <div>
            <h2 id="appearance-title">Appearance</h2>
          </div>
          <button
            className="icon-button"
            onClick={() => dialog.current?.close()}
            aria-label="Close appearance"
          >
            <X size={20} />
          </button>
        </div>
        <fieldset>
          <legend>Color theme</legend>
          <div className="theme-choices">
            {themes.map((theme) => (
              <button
                key={theme}
                data-palette={theme}
                aria-pressed={value.theme === theme}
                onClick={() => update({ ...value, theme })}
              >
                <span className="theme-swatch" aria-hidden="true" />
                {themeNames[theme]}
                <span aria-hidden="true">
                  {value.theme === theme ? '●' : '○'}
                </span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>
            Typeface <span className="muted">/ inputs & small details</span>
          </legend>
          <div className="font-choices">
            {fonts.map((font) => (
              <button
                key={font}
                className={`font-${font}`}
                aria-pressed={value.font === font}
                onClick={() => update({ ...value, font })}
              >
                <span className="font-sample" aria-hidden="true">
                  Aa
                </span>
                <span>{font === 'plex' ? 'IBM Plex Mono' : 'Fira Code'}</span>
                <span aria-hidden="true">
                  {value.font === font ? '●' : '○'}
                </span>
              </button>
            ))}
          </div>
        </fieldset>
        <label className="registration-age">
          <input
            type="checkbox"
            checked={value.paused}
            onChange={(event) =>
              update({ ...value, paused: event.target.checked })
            }
          />
          <span>Pause background animation</span>
        </label>
        <p className="appearance-note">
          System reduced-motion settings also pause the background.{' '}
          <a
            href="/licenses/ascii-animals.txt"
            target="_blank"
            rel="noreferrer"
          >
            Animation license
          </a>
        </p>
        <label className="registration-age">
          <input
            type="checkbox"
            checked={value.remember}
            onChange={(event) =>
              update({ ...value, remember: event.target.checked })
            }
          />
          <span>Remember appearance on this device</span>
        </label>
        <p className="appearance-note" role="status">
          {!saved
            ? 'Browser storage could not be updated. Clear this site’s data in browser settings to remove older saved choices.'
            : value.remember
              ? 'Your appearance settings are saved on this device. Turn this off to remove them.'
              : 'Your choices apply until you reload. No appearance preference is saved.'}
        </p>
        <p className="appearance-note">
          <Link to="/legal/storage" onClick={() => dialog.current?.close()}>
            About browser storage
          </Link>
        </p>
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done <span aria-hidden="true">↵</span>
        </button>
      </dialog>
    </>
  );
}
