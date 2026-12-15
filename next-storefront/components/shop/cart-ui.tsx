"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { ProductNamesProvider } from "./product-names";

const TOAST_MS = 5000;

interface CartUi {
  drawerOpen: boolean;
  toastName: string | null;
  openDrawer: () => void;
  closeDrawer: () => void;
  rememberName: (recordId: string, name: string) => void;
  announceAdded: (recordId: string, name: string) => void;
  dismissToast: () => void;
}

const CartUiContext = createContext<CartUi | null>(null);

export function CartUiProvider({
  children,
  productNames,
}: {
  children: ReactNode;
  productNames: Record<string, string>;
}) {
  const [addedNames, setAddedNames] = useState<Record<string, string>>({});
  const names = useMemo(
    () => ({ ...productNames, ...addedNames }),
    [productNames, addedNames],
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toastName, setToastName] = useState<string | null>(null);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    setToastName(null);
  }, []);
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const dismissToast = useCallback(() => setToastName(null), []);

  const rememberName = useCallback((recordId: string, name: string) => {
    // A cart created during this visit has no localized server snapshot yet.
    if (name) setAddedNames((previous) => ({ ...previous, [recordId]: name }));
  }, []);

  const announceAdded = useCallback(
    (recordId: string, name: string) => {
      rememberName(recordId, name);
      setToastName(name);
      setDrawerOpen(true);
    },
    [rememberName],
  );

  useEffect(() => {
    if (!toastName) return;
    const timer = setTimeout(() => setToastName(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toastName]);

  const value = useMemo(
    () => ({
      drawerOpen,
      toastName,
      openDrawer,
      closeDrawer,
      rememberName,
      announceAdded,
      dismissToast,
    }),
    [
      drawerOpen,
      toastName,
      openDrawer,
      closeDrawer,
      rememberName,
      announceAdded,
      dismissToast,
    ],
  );

  return (
    <CartUiContext.Provider value={value}>
      <ProductNamesProvider names={names}>{children}</ProductNamesProvider>
    </CartUiContext.Provider>
  );
}

export function useCartUi() {
  const context = useContext(CartUiContext);
  if (!context) {
    throw new Error("useCartUi must be used inside CartUiProvider");
  }
  return context;
}
