import { CmssyLink } from "@/components/cmssy-link";
import { fields, type CmssyBlockContext } from "@cmssy/react";
import type { Post } from "./load-posts";
import styles from "./BlogIndex.module.css";

export const blogIndexProps = {
  parentPage: fields.pageSelector({
    label: "Parent page",
    multiple: false,
    helperText: "Posts are the children of this page.",
    localized: false,
  }),
  postsPerPage: fields.number({ label: "Posts per page", defaultValue: 20 }),
};

export default function BlogIndex({
  data,
  context,
}: {
  data?: { items?: Post[]; hasMore?: boolean } | null;
  context?: CmssyBlockContext;
}) {
  const items = data?.items ?? [];
  const locale = context?.locale;

  if (items.length === 0) {
    return <div className={styles.empty}>No posts yet.</div>;
  }

  return (
    <div className={styles.grid}>
      {items.map((post) => {
        const title = post.displayName || post.seoTitle || post.slug;
        const excerpt = post.seoDescription;
        return (
          <CmssyLink
            key={post.id}
            href={`/${post.fullSlug.replace(/^\/+/, "")}`}
            className={`shop-card ${styles.card}`}
          >
            {post.publishedAt && (
              <time dateTime={post.publishedAt} className={styles.date}>
                {new Date(post.publishedAt).toLocaleDateString(
                  locale?.current,
                  { timeZone: "UTC" },
                )}
              </time>
            )}
            <h3 className={styles.title}>{title}</h3>
            {excerpt && <p className={styles.excerpt}>{excerpt}</p>}
          </CmssyLink>
        );
      })}
    </div>
  );
}
