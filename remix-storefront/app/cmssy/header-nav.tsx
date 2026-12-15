import { CmssyLink } from "../components/cmssy-link";
import { useShopCopy } from "../components/shop/locale-ui";
import { ChevronIcon, MenuIcon } from "../components/shop/ui/icons";
import type { MegaCategory } from "./load-mega";
import { MegaMenu } from "./mega-menu";
import styles from "./site-header.module.css";

export function HeaderNav({
  categories,
  megaOpen,
  activeIndex,
  onOpenChange,
  onActivate,
  onClose,
  notes,
}: {
  categories: MegaCategory[];
  megaOpen: boolean;
  activeIndex: number;
  onOpenChange: (open: boolean) => void;
  onActivate: (index: number) => void;
  onClose: () => void;
  notes: string[];
}) {
  const copy = useShopCopy();
  return (
    <nav className={styles.nav} aria-label={copy.categoriesAria}>
      <button
        className={styles.navTrigger}
        aria-expanded={megaOpen}
        type="button"
        aria-label={copy.catalog}
        onClick={() => onOpenChange(!megaOpen)}
      >
        <MenuIcon />
        <span>{copy.catalog}</span>
        <ChevronIcon />
      </button>
      {megaOpen && (
        <div className={styles.mega}>
          <CmssyLink href="/c/all" className={styles.all} onClick={onClose}>
            {copy.allProducts} <ChevronIcon />
          </CmssyLink>
          <MegaMenu
            categories={categories}
            activeIndex={activeIndex}
            onActivate={onActivate}
            onClose={onClose}
          />
          {notes.length > 0 && (
            <div className={styles.notes}>
              {notes.map((note, index) => (
                <span key={index}>{note}</span>
              ))}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
