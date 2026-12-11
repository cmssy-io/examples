"use client";

import { createContext, useContext, type ReactNode } from "react";

const ProductNamesContext = createContext<Readonly<Record<string, string>>>({});

export function ProductNamesProvider({
  names,
  children,
}: {
  names: Readonly<Record<string, string>>;
  children: ReactNode;
}) {
  return (
    <ProductNamesContext.Provider value={names}>
      {children}
    </ProductNamesContext.Provider>
  );
}

export function useProductName(): (
  recordId: string,
  fallback: string,
) => string {
  const names = useContext(ProductNamesContext);
  return (recordId, fallback) => names[recordId] ?? fallback;
}
