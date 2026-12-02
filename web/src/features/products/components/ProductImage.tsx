"use client";

import { useState } from "react";
import { Droplet } from "lucide-react";
import { imageUrl } from "@/lib/format";
import { cn } from "@/lib/cn";

interface ProductImageProps {
  image: string | null;
  alt: string;
  className?: string;
  iconSize?: number;
}

/** Renders a product image, or a themed placeholder when there is none or it fails to load. */
export function ProductImage({
  image,
  alt,
  className,
  iconSize = 56,
}: ProductImageProps) {
  const src = imageUrl(image);
  // A saved link can point at a file that is gone from the server. Show the
  // placeholder then, not the browser's broken-image icon and alt text.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = !!src && src !== failedSrc;
  return (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden bg-gradient-to-br from-deep/40 to-ocean/30",
        className
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <Droplet size={iconSize} className="text-wave/40" />
      )}
    </div>
  );
}
