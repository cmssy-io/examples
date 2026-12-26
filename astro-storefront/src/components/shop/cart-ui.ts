import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { createContext, useContext } from "react";

export const ProductNamesContext = createContext<Record<string, string>>({});
export const $addedNames = atom<Record<string, string>>({});

export function useProductName() {
  const names = useContext(ProductNamesContext);
  const added = useStore($addedNames);
  return (recordId: string, fallback: string) =>
    added[recordId] ?? names[recordId] ?? fallback;
}

export const TOAST_MS = 5000;

export const $drawerOpen = atom(false);
export const $toastName = atom<string | null>(null);

export function openDrawer(): void {
  $drawerOpen.set(true);
}

export function closeDrawer(): void {
  $drawerOpen.set(false);
}

export function dismissToast(): void {
  $toastName.set(null);
}

export function announceAdded(recordId: string, name: string): void {
  if (name) $addedNames.set({ ...$addedNames.get(), [recordId]: name });
  $toastName.set(name);
  openDrawer();
}

export function useCartUi() {
  const drawerOpen = useStore($drawerOpen);
  const toastName = useStore($toastName);
  return {
    drawerOpen,
    toastName,
    openDrawer,
    closeDrawer,
    announceAdded,
    dismissToast,
  };
}
