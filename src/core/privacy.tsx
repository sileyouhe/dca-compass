import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const PRIVACY_STORAGE_KEY = 'dca-compass:privacy';

interface PrivacyContextValue {
  hidden: boolean;
  toggle: () => void;
  maskMoney: (text: string) => string;
  maskSignedMoney: (n: number, text: string) => string;
  maskValue: (text: string) => string;
}

const DEFAULT_CTX: PrivacyContextValue = {
  hidden: false,
  toggle: () => {},
  maskMoney: (text) => text,
  maskSignedMoney: (_n, text) => text,
  maskValue: (text) => text,
};

const PrivacyContext = createContext<PrivacyContextValue>(DEFAULT_CTX);

function readInitialPrivacy(): boolean {
  try {
    return window.localStorage.getItem(PRIVACY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState<boolean>(readInitialPrivacy);

  const toggle = useCallback(() => {
    setHidden((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(PRIVACY_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // 忽略存储权限异常
      }
      return next;
    });
  }, []);

  const value = useMemo<PrivacyContextValue>(
    () => ({
      hidden,
      toggle,
      maskMoney: (text: string) => (hidden ? '¥****' : text),
      maskSignedMoney: (n: number, text: string) =>
        hidden
          ? n > 0
            ? '+¥****'
            : n < 0
              ? '-¥****'
              : '¥****'
          : text,
      maskValue: (text: string) => (hidden ? '****' : text),
    }),
    [hidden, toggle],
  );

  return (
    <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>
  );
}

export function usePrivacy(): PrivacyContextValue {
  return useContext(PrivacyContext);
}
