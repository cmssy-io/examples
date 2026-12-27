import { canResizeImage } from "@cmssy/next/image-loader";
import Image from "next/image";
import { CmssyLink } from "@/components/cmssy-link";
import { fields, mediaUrl, type BlockProps } from "@cmssy/react";
import styles from "./Hero.module.css";

export const heroProps = {
  badgeText: fields.text({ label: "Badge" }),
  heading: fields.text({ label: "Heading", required: true }),
  headingHighlight: fields.text({ label: "Heading highlight" }),
  subheading: fields.textarea({ label: "Subheading" }),
  primaryButtonText: fields.text({ label: "Primary button text" }),
  primaryButtonUrl: fields.link({ label: "Primary button URL" }),
  secondaryButtonText: fields.text({ label: "Secondary button text" }),
  secondaryButtonUrl: fields.link({ label: "Secondary button URL" }),
  media: fields.media({ label: "Media (image or video)" }),
};

const isVideo = (src: string) => /\.(mp4|webm|ogg)$/i.test(src);

export default function Hero({ content }: BlockProps<typeof heroProps>) {
  const {
    badgeText,
    heading,
    headingHighlight,
    subheading,
    primaryButtonText,
    primaryButtonUrl,
    secondaryButtonText,
    secondaryButtonUrl,
    media,
  } = content;
  const mediaSrc = mediaUrl(media);

  if (!heading && !headingHighlight) return null;

  return (
    <section className={styles.hero}>
      <div className={styles.inner}>
        {badgeText && <span className={styles.badge}>{badgeText}</span>}

        <h1 className={styles.title}>
          {heading}
          {headingHighlight && (
            <>
              {heading ? " " : ""}
              <span className={styles.highlight}>{headingHighlight}</span>
            </>
          )}
        </h1>

        {subheading && <p className={styles.subheading}>{subheading}</p>}

        {((primaryButtonText && primaryButtonUrl) ||
          (secondaryButtonText && secondaryButtonUrl)) && (
          <div className={styles.actions}>
            {primaryButtonText && primaryButtonUrl && (
              <CmssyLink
                href={primaryButtonUrl}
                className="shop-btn shop-btn-primary"
              >
                {primaryButtonText}
              </CmssyLink>
            )}
            {secondaryButtonText && secondaryButtonUrl && (
              <CmssyLink
                href={secondaryButtonUrl}
                className="shop-btn"
              >
                {secondaryButtonText}
              </CmssyLink>
            )}
          </div>
        )}

        {mediaSrc && (
          <div className={styles.media}>
            <div className={styles.mediaFrame}>
              {isVideo(mediaSrc) ? (
                <video
                  src={mediaSrc}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className={styles.video}
                />
              ) : (
                <Image
                  src={mediaSrc}
                  unoptimized={!canResizeImage(mediaSrc)}
                  alt={heading ?? ""}
                  fill
                  sizes="(max-width: 768px) 100vw, 768px"
                  style={{ objectFit: "cover" }}
                  preload
                />
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
