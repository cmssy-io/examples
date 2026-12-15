import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function QuickOrderIcon() {
  return (
    <Icon>
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
      <path d="M9 13h6M9 17h3" />
    </Icon>
  );
}

export function AccountIcon() {
  return (
    <Icon>
      <circle cx="12" cy="8" r="4" />
      <path d="M6 21v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1" />
    </Icon>
  );
}

export function CartIcon() {
  return (
    <Icon>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </Icon>
  );
}

export function MenuIcon() {
  return (
    <Icon>
      <path d="M3 6h18M3 12h18M3 18h18" />
    </Icon>
  );
}

export function SearchIcon() {
  return (
    <Icon>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </Icon>
  );
}

export function ChevronIcon() {
  return (
    <Icon>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function BrandMark() {
  return (
    <svg
      aria-hidden
      width="40"
      height="30"
      viewBox="0 0 42 30"
      fill="currentColor"
    >
      <path d="M0 28 11 2h8L8 28zM11 28 22 2h8L19 28zM22 28 33 2h6l3 26h-8l-1.3-12L28 28z" />
    </svg>
  );
}

export function ArrowIcon() {
  return (
    <Icon>
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </Icon>
  );
}

export function CloseIcon() {
  return (
    <Icon>
      <path d="m6 6 12 12M6 18 18 6" />
    </Icon>
  );
}

export function PlusIcon() {
  return (
    <Icon>
      <path d="M4 12h16M12 4v16" />
    </Icon>
  );
}

export function GridIcon() {
  return (
    <Icon>
      <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
    </Icon>
  );
}

export function ListIcon() {
  return (
    <Icon>
      <path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5" />
    </Icon>
  );
}

export function CheckIcon() {
  return (
    <Icon>
      <path d="m5 12 4.5 4.5L19 7" />
    </Icon>
  );
}

export function TagIcon() {
  return (
    <Icon>
      <path d="M3 4a1 1 0 0 1 1-1h8l9 9-9 9-9-9z" />
      <circle cx="8" cy="8" r="1.25" />
    </Icon>
  );
}

export function PriceRangeIcon() {
  return (
    <Icon>
      <path d="M4 19v-5m5 5V8m6 11V5m5 14V9" strokeWidth="2.5" />
    </Icon>
  );
}

export function FilterIcon() {
  return (
    <Icon>
      <path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h3m4 0h11" />
      <circle cx="8" cy="6" r="2" />
      <circle cx="16" cy="12" r="2" />
      <circle cx="8" cy="18" r="2" />
    </Icon>
  );
}

export function TruckIcon() {
  return (
    <Icon>
      <path d="M3 17H2V5h12v12H8m6-9h4l4 5v4h-1.5M14 17h2" />
      <circle cx="5.5" cy="17.5" r="2.2" />
      <circle cx="18.2" cy="17.5" r="2.2" />
    </Icon>
  );
}

export function LayersIcon() {
  return (
    <Icon>
      <path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
    </Icon>
  );
}

export function BoltIcon() {
  return (
    <Icon>
      <path d="M13.5 2 4 14h7l-.5 8L20 10h-7z" />
    </Icon>
  );
}
