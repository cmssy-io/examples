import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

const TOAST_MS = 5000;

interface CartUi {
  drawerOpen: boolean;
  toastName: string | null;
  openDrawer: () => void;
  closeDrawer: () => void;
  productName: (recordId: string, fallback: string) => string;
  announceAdded: (recordId: string, name: string) => void;
  dismissToast: () => void;
}

export const CartUiContext = createContext<CartUi | null>(null);

export function CartUiProvider({
  children,
  productNames,
}: {
  children: ReactNode;
  productNames: Record<string, string>;
}) {
  const value = useCartUiState(productNames);
  return (
    <CartUiContext.Provider value={value}>{children}</CartUiContext.Provider>
  );
}

export function useCartUiState(productNames: Record<string, string>): CartUi {
  const [addedNames, setAddedNames] = useState<Record<string, string>>({});
  const productName = useCallback(
    (recordId: string, fallback: string) =>
      addedNames[recordId] ?? productNames[recordId] ?? fallback,
    [addedNames, productNames],
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toastName, setToastName] = useState<string | null>(null);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const dismissToast = useCallback(() => setToastName(null), []);

  const announceAdded = useCallback((recordId: string, name: string) => {
    if (name) setAddedNames((previous) => ({ ...previous, [recordId]: name }));
    setToastName(name);
    setDrawerOpen(true);
  }, []);

  useEffect(() => {
    if (!toastName) return;
    const timer = setTimeout(() => setToastName(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toastName]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return useMemo(
    () => ({
      drawerOpen,
      toastName,
      openDrawer,
      closeDrawer,
      productName,
      announceAdded,
      dismissToast,
    }),
    [
      drawerOpen,
      toastName,
      openDrawer,
      closeDrawer,
      productName,
      announceAdded,
      dismissToast,
    ],
  );
}

export function useCartUi() {
  const context = useContext(CartUiContext);
  if (!context) {
    throw new Error("useCartUi must be used inside CartUiProvider");
  }
  return context;
}
