"use client";
import {
  createContext,
  startTransition,
  useOptimistic,
  useLayoutEffect,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  schedulePriceRefresh,
  navigateListing,
  type UpdateListing,
} from "@/lib/listing";
import { localePath, type ShopLocale } from "@/lib/locale-path";
import { copyFor, type ShopCopy } from "@/lib/shop-copy";
import { formatMoney } from "@/lib/money";

const LocaleContext = createContext<ShopLocale>({
  locale: "en",
  defaultLocale: "en",
  locales: ["en"],
});

export function LocaleProvider({
  value,
  children,
}: {
  value: ShopLocale;
  children: ReactNode;
}) {
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useShopLocale(): ShopLocale {
  const context = useContext(LocaleContext);
  const pathname = usePathname();
  const first = pathname.split("/").filter(Boolean)[0];
  const locale =
    first && first !== context.defaultLocale && context.locales.includes(first)
      ? first
      : context.defaultLocale;
  return { ...context, locale };
}

const CurrencyContext = createContext<string | null | undefined>(undefined);

export function CurrencyProvider({
  currency,
  children,
}: {
  currency: string | null;
  children: ReactNode;
}) {
  return (
    <CurrencyContext.Provider value={currency}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useShopCurrency(): string | null {
  const currency = useContext(CurrencyContext);
  if (currency === undefined) {
    throw new Error("useShopCurrency needs a CurrencyProvider above it");
  }
  return currency;
}

export function useMoney(currency?: string | null): (minor: number) => string {
  const { locale } = useShopLocale();
  const shopCurrency = useShopCurrency();
  const shown = currency ?? shopCurrency;
  return (minor: number) => formatMoney(minor, shown, locale);
}

export function useShopCopy(): ShopCopy {
  return copyFor(useShopLocale().locale);
}

export function useLocalePath(): (path: string) => string {
  const { locale, defaultLocale } = useShopLocale();
  return (path: string) => localePath(path, locale, defaultLocale);
}

export function useShopPathname(): string {
  const { defaultLocale, locales } = useShopLocale();
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const first = segments[0];
  if (first && first !== defaultLocale && locales.includes(first)) {
    return `/${segments.slice(1).join("/")}`;
  }
  return pathname;
}

export function usePriceRefresh(
  nextChangeAt: string | null,
  serverTime: number,
) {
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    if (!nextChangeAt) return;
    // A repeat of the same expired deadline must not trigger a refresh loop.
    if (
      refreshed.current === nextChangeAt &&
      Date.parse(nextChangeAt) <= serverTime
    )
      return;
    return schedulePriceRefresh(nextChangeAt, serverTime, () => {
      refreshed.current = nextChangeAt;
      router.refresh();
    });
  }, [nextChangeAt, serverTime, router]);
}

const ListingNavigation = createContext<{
  query: string;
  updateListing: UpdateListing;
} | null>(null);

// The header and toolbar share one pending URL. A delayed search can run
// before Next commits the previous filter navigation (and vice versa).
export function ListingNavigationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const current = useSearchParams();
  const [query, setQuery] = useOptimistic(current.toString());
  const draft = useRef(query);
  useLayoutEffect(() => {
    draft.current = query;
  }, [query]);
  const updateListing: UpdateListing = (patch, replace) => {
    startTransition(() => {
      navigateListing(router, draft, patch, replace);
      setQuery(draft.current);
    });
  };
  return (
    <ListingNavigation.Provider value={{ query, updateListing }}>
      {children}
    </ListingNavigation.Provider>
  );
}

export function useListingNavigation() {
  const navigation = useContext(ListingNavigation);
  if (!navigation) throw new Error("Missing ListingNavigationProvider");
  return navigation;
}
